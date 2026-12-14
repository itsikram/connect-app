import api, { getAuthToken } from '../lib/api';
import config from '../lib/config';
import { AgentMessage, AgentStreamEvent } from '../types/aiAgent';
import { describeAgentActionsForPrompt } from './agentActionCatalog';
import { AgentMemory, describeAgentContext } from './agentPromptContext';
import { readPlanJson } from './agentPlanJson';
import { buildAgentPrompt } from './agentSystemPrompt';
import { describeAgentSettingsForPrompt } from './agentSettings';
import { RELATIONSHIP_OPTIONS } from './agentRelations';
import { CompleteRequest, rewritePostDraft } from './postWriter';

export type AIProvider =
  | 'gemini'
  | 'openai'
  | 'cursor'
  | 'grok'
  | 'groq'
  | 'ollama';
export interface AIProviderStatus {
  defaultProvider: AIProvider;
  enabled: Partial<Record<AIProvider, boolean>>;
  configured: Partial<Record<AIProvider, boolean>>;
  models: Partial<Record<AIProvider, string>>;
}

/** The agent's instructions, the actions it may use, and the facts it needs. */
export const buildAgentSystemPrompt = (compact = false, context = '') =>
  buildAgentPrompt({
    compact,
    actions: describeAgentActionsForPrompt(),
    settings: describeAgentSettingsForPrompt(),
    relationships: RELATIONSHIP_OPTIONS.join(', '),
    context: context || describeAgentContext(),
  });

// Gemini is the cloud default; the provider selector still allows local or
// other configured providers when needed.
const DEFAULT_PROVIDER: AIProvider = 'gemini';
const DEFAULT_MODELS: Record<AIProvider, string> = {
  gemini: 'gemini-3.8-flash',
  openai: 'gpt-4o-mini',
  cursor: 'composer-2.5',
  grok: 'grok-3-mini',
  groq: 'openai/gpt-oss-20b',
  ollama: 'llama3.1:8b',
};

// Earlier turns only explain words like "him" and "it"; long ones are cut.
const HISTORY_TURNS = 6;
const HISTORY_TURN_LENGTH = 600;

const toPayloadMessages = (messages: AgentMessage[], turns = HISTORY_TURNS) =>
  messages
    .filter(message => message.content?.trim())
    .slice(-turns)
    .map(message => ({
      role: message.type === 'user' ? 'user' : 'assistant',
      content: message.content.slice(0, HISTORY_TURN_LENGTH),
    }));

type ImageMessagePart = {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
};

const parseEvent = (value: string): AgentStreamEvent | null => {
  // Comment lines (": keep-alive") carry nothing to show.
  const line = value
    .split(/\r?\n/)
    .filter(part => !part.startsWith(':'))
    .join('\n')
    .replace(/^data:\s*/i, '')
    .trim();
  if (!line || line === '[DONE]') return { done: true };
  try {
    return JSON.parse(line) as AgentStreamEvent;
  } catch {
    return { text: line };
  }
};

/**
 * No byte from the server for this long ends the request. A stalled stream
 * (server restart, mobile network switching) otherwise left the agent on
 * "Thinking…" forever with the microphone closed.
 */
export const AGENT_STREAM_IDLE_TIMEOUT_MS = 30_000;

/** The user-facing reason for a failed (non-2xx) agent request. */
export const describeAgentHttpError = (status: number, body: string) => {
  let message = '';
  try {
    const parsed = JSON.parse(String(body || '').trim()) as Record<
      string,
      unknown
    >;
    const candidate = parsed?.message ?? parsed?.error;
    if (typeof candidate === 'string') message = candidate.trim();
  } catch {
    // HTML error pages (proxy timeouts) carry no useful text.
  }
  if (message) return message;
  if (status === 401 || status === 403)
    return 'Your session has expired. Please sign in again.';
  if (status === 429)
    return 'The AI Agent is busy right now. Please try again in a moment.';
  if (status >= 500)
    return 'The AI Agent is unavailable right now. Please try again shortly.';
  return `AI Agent request failed (${status})`;
};

const abortError = () =>
  Object.assign(new Error('Request cancelled'), { name: 'AbortError' });

let providerStatusCache: { at: number; data: any } | null = null;
const PROVIDER_STATUS_TTL_MS = 60_000;

const loadProviderStatus = async () => {
  if (
    providerStatusCache &&
    Date.now() - providerStatusCache.at < PROVIDER_STATUS_TTL_MS
  ) {
    return providerStatusCache.data;
  }
  const data = (await api.get('/ai-chat/providers')).data || {};
  providerStatusCache = { at: Date.now(), data };
  return data;
};

export async function streamAgentReply(
  message: string,
  history: AgentMessage[],
  onDelta: (text: string) => void,
  signal?: AbortSignal,
  profile?: unknown,
  providerOptions?: {
    provider: AIProvider;
    model?: string;
    memory?: AgentMemory;
    preferredLanguage?: 'eng' | 'bn';
    /** Plain writing (captions, reports): these instructions, no actions. */
    system?: string;
  },
  imageDataUrl?: string,
): Promise<string> {
  if (signal?.aborted) throw abortError();
  let providerConfig = providerOptions;
  if (!providerConfig) {
    const providers = await loadProviderStatus();
    const provider = (providers.defaultProvider ||
      DEFAULT_PROVIDER) as AIProvider;
    const model = providers.models?.[provider] || DEFAULT_MODELS[provider];
    providerConfig = { provider, model };
  } else if (!providerConfig.model) {
    // The provider list may not have loaded yet (shake-to-talk sends within a
    // second of opening) or failed; the server rejects a request without a
    // model, so use the server's model for that provider, else the default.
    const providers = await loadProviderStatus().catch(() => null);
    providerConfig = {
      ...providerConfig,
      model:
        providers?.models?.[providerConfig.provider] ||
        DEFAULT_MODELS[providerConfig.provider] ||
        DEFAULT_MODELS[DEFAULT_PROVIDER],
    };
  }
  if (signal?.aborted) throw abortError();
  const isOllama = providerConfig.provider === 'ollama';
  const plainSystem = providerOptions?.system;
  const context = plainSystem
    ? ''
    : describeAgentContext({
        preferredLanguage: providerOptions?.preferredLanguage,
        profile: isOllama ? null : profile,
        memory: providerOptions?.memory,
        // Local models have room for the action list, not for everyone.
        connects: isOllama ? [] : undefined,
      });
  const userContent: string | ImageMessagePart[] = imageDataUrl
    ? [
        { type: 'text', text: message },
        { type: 'image_url', image_url: { url: imageDataUrl } },
      ]
    : message;
  const payload = {
    provider: providerConfig.provider,
    model: providerConfig.model,
    system: plainSystem
      ? plainSystem
      : isOllama
      ? buildAgentSystemPrompt(true, context).slice(0, 5000)
      : buildAgentSystemPrompt(false, context),
    messages: [
      ...toPayloadMessages(history, isOllama ? 4 : HISTORY_TURNS),
      { role: 'user', content: userContent },
    ],
    // Low: the same request should always give the same action.
    temperature: plainSystem ? 0.5 : 0.1,
    // Room for a plan with several actions; a cut-off plan cannot run.
    maxTokens: plainSystem ? 300 : isOllama ? 220 : 900,
    json: !plainSystem,
    // The action catalog is in the prompt; the server's own tool list uses
    // other names, so do not attach it.
    useTools: false,
  };
  const token = await getAuthToken();
  if (signal?.aborted) throw abortError();
  const baseUrl = String(config.API_BASE_URL).replace(/\/+$/, '');
  let accumulated = '';
  let processed = 0;
  let buffer = '';
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = null;
      signal?.removeEventListener('abort', abort);
    };
    const succeed = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const fail = (error: Error, abortRequest = false) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (abortRequest) {
        try {
          xhr.abort();
        } catch {
          // Already finished.
        }
      }
      reject(error);
    };
    const abort = () => fail(abortError(), true);
    const armIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(
        () =>
          fail(
            Object.assign(
              new Error(
                'The AI Agent took too long to answer. Please try again.',
              ),
              { name: 'TimeoutError' },
            ),
            true,
          ),
        AGENT_STREAM_IDLE_TIMEOUT_MS,
      );
    };
    signal?.addEventListener('abort', abort, { once: true });
    xhr.open('POST', `${baseUrl}/ai-chat/complete-stream`);
    xhr.setRequestHeader('Content-Type', 'application/json');
    if (token) xhr.setRequestHeader('Authorization', token);
    const applyEvent = (event: AgentStreamEvent | null) => {
      if (event?.error) {
        fail(new Error(event.error), true);
        return false;
      }
      if (typeof event?.text === 'string') {
        // Each event carries the whole text so far. It can also start over
        // (the server switched to another AI), so it always replaces.
        accumulated = event.text;
        if (accumulated) onDelta(accumulated);
      }
      return true;
    };
    const consume = (raw: string) => {
      buffer += raw.slice(processed);
      processed = raw.length;
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop() || '';
      for (const chunk of events) {
        if (settled || !applyEvent(parseEvent(chunk))) return;
      }
    };
    // An error status carries a JSON (or HTML) body, never stream events:
    // it must not be shown as the agent's reply while it arrives.
    const isErrorStatus = () => xhr.status >= 400;
    xhr.onprogress = () => {
      if (settled) return;
      armIdleTimer();
      if (!isErrorStatus()) consume(xhr.responseText);
    };
    xhr.onload = () => {
      if (settled) return;
      if (isErrorStatus()) {
        fail(new Error(describeAgentHttpError(xhr.status, xhr.responseText)));
        return;
      }
      consume(xhr.responseText);
      if (!settled && buffer.trim() && !applyEvent(parseEvent(buffer))) return;
      succeed();
    };
    xhr.onerror = () => fail(new Error('Unable to connect to the AI Agent.'));
    xhr.onabort = () => fail(abortError());
    armIdleTimer();
    xhr.send(JSON.stringify(payload));
  });
  if (!accumulated.trim())
    throw new Error('The AI Agent returned an empty response.');
  return accumulated;
}

export const fetchAIProviderStatus = async (): Promise<AIProviderStatus> => {
  const response = await api.get('/ai-chat/providers');
  const data = response.data || {};
  providerStatusCache = { at: Date.now(), data };
  return {
    defaultProvider: (data.defaultProvider || DEFAULT_PROVIDER) as AIProvider,
    enabled: data.enabled || {},
    configured: data.configured || {},
    models: { ...DEFAULT_MODELS, ...(data.models || {}) },
  };
};

const fallbackPostCaption = (
  userRequest = '',
  preferredLanguage: 'eng' | 'bn' = 'eng',
) => {
  const request = String(userRequest || '')
    .trim()
    .toLowerCase();
  if (preferredLanguage === 'bn') {
    if (request.includes('funny') || request.includes('witty')) {
      return 'ভালো সময়, দারুণ গল্প আর একটু মজার বিশৃঙ্খলা 😄';
    }
    if (request.includes('video')) return 'এই মুহূর্তটি আবার দেখার মতো 🎬';
    if (request.includes('photo') || request.includes('image')) {
      return 'কিছু মুহূর্ত ধরে রাখতেই হয় ✨';
    }
    if (request.includes('improve') || request.includes('finish')) {
      return 'এই মুহূর্তে একটু বাড়তি ঝলক ✨';
    }
    return 'ছোট ছোট মুহূর্ত, বড় বড় স্মৃতি ✨';
  }
  if (request.includes('funny') || request.includes('witty')) {
    return 'Good vibes, great stories, and a little chaos 😄';
  }
  if (request.includes('video')) {
    return 'Moments like this deserve a replay. 🎬';
  }
  if (request.includes('photo') || request.includes('image')) {
    return 'Some moments are just too good not to keep. ✨';
  }
  if (request.includes('improve') || request.includes('finish')) {
    return 'A little extra sparkle for this moment ✨';
  }
  return 'Little moments, big memories. ✨';
};

const extractCaptionText = (value: string) => {
  const raw = String(value ?? '').trim();
  if (!raw) return '';

  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const parsedText = fenced?.[1] || raw;
  const start = parsedText.indexOf('{');
  const end = parsedText.lastIndexOf('}');

  if (start !== -1 && end !== -1 && end > start) {
    try {
      const parsed = JSON.parse(parsedText.slice(start, end + 1)) as Record<
        string,
        unknown
      >;
      const candidate =
        typeof parsed.message === 'string' && parsed.message.trim()
          ? parsed.message
          : typeof parsed.reply === 'string' && parsed.reply.trim()
          ? parsed.reply
          : typeof parsed.caption === 'string' && parsed.caption.trim()
          ? parsed.caption
          : typeof parsed.text === 'string' && parsed.text.trim()
          ? parsed.text
          : typeof parsed.content === 'string' && parsed.content.trim()
          ? parsed.content
          : '';
      if (candidate) return candidate;
    } catch {
      // Ignore invalid JSON content and continue with the raw text.
    }
  }

  return raw
    .replace(/^here(?:'s| is)[^.:\n]*[:\-]\s*/i, '')
    .replace(/^['"‘’“”]+/, '')
    .replace(/['"‘’“”]+$/, '')
    .trim();
};

export const generatePostCaption = async (
  userRequest = '',
  signal?: AbortSignal,
  imageDataUrl?: string,
  preferredLanguage: 'eng' | 'bn' = 'eng',
): Promise<string> => {
  const request = String(userRequest || '').trim();
  const providerStatus = await fetchAIProviderStatus().catch(() => null);
  const hasConfiguredProvider = Object.values(
    providerStatus?.configured ?? {},
  ).some(value => Boolean(value));

  if (!providerStatus || !hasConfiguredProvider) {
    return fallbackPostCaption(request, preferredLanguage);
  }

  try {
    const prompt = request
      ? `Write one original social-media caption for Connect. Use the user's preferred language: ${
          preferredLanguage === 'bn' ? 'Bangla' : 'English'
        }. If the user explicitly writes in another language, follow that language. Treat the following request as the user's current caption context: preserve its meaning, tone, and important details, then improve or complete it. Use the attached image as additional context when provided. Current caption context: ${request}. Return ONLY the caption — no quotes, no preamble, no hashtags unless they fit naturally. Max 180 characters.`
      : `Write one original social-media caption for Connect. Use the user's preferred language: ${
          preferredLanguage === 'bn' ? 'Bangla' : 'English'
        }. Return ONLY the caption — no quotes, no preamble, no hashtags unless they fit naturally. Max 180 characters.`;

    const usable = (provider: AIProvider) =>
      providerStatus.enabled[provider] !== false &&
      Boolean(providerStatus.configured[provider]);
    const provider = usable(providerStatus.defaultProvider)
      ? providerStatus.defaultProvider
      : (Object.keys(DEFAULT_MODELS) as AIProvider[]).find(usable) ||
        providerStatus.defaultProvider;
    // The prompt is the user turn itself (not also history), and the
    // language goes in the provider options, not in place of the profile.
    const response = await streamAgentReply(
      prompt,
      [],
      () => undefined,
      signal,
      undefined,
      {
        provider,
        model: providerStatus.models[provider],
        preferredLanguage,
        system:
          'You write short, original social-media captions for the Connect app. Reply with the caption only: no quotes, no explanation, no JSON.',
      },
      imageDataUrl,
    );

    const caption = extractCaptionText(response);
    return caption
      ? caption.slice(0, 500)
      : fallbackPostCaption(request, preferredLanguage);
  } catch (error) {
    console.warn('Caption generation failed, using fallback caption:', error);
    return fallbackPostCaption(request, preferredLanguage);
  }
};

/**
 * Tells the user in one or two natural sentences what the app just did
 * (data lookups, failures), in their language.
 */
export const narrateAgentResults = async (
  request: string,
  results: Array<{
    action: string;
    label?: string;
    ok: boolean;
    cancelled?: boolean;
    message: string;
  }>,
  options: { provider: AIProvider; model?: string; bangla: boolean },
  signal?: AbortSignal,
): Promise<string> => {
  const lines = results
    .map(
      result =>
        `${result.label || result.action}: ${
          result.ok ? 'done' : result.cancelled ? 'cancelled' : 'failed'
        } — ${result.message}`,
    )
    .join('\n');
  const raw = await streamAgentReply(
    `I asked: "${request.slice(
      0,
      600,
    )}"\nThe app ran these actions:\n${lines.slice(0, 3000)}`,
    [],
    () => undefined,
    signal,
    undefined,
    {
      provider: options.provider,
      model: options.model,
      system: `You are Connect AI, a warm assistant in the Connect app. Report to the user what the app just did, in one or two short, natural spoken sentences in ${
        options.bangla ? 'Bangla (Bengali script)' : 'English'
      }. Mention the important items; say kindly what failed and what they can do. Use only the results given. No markdown, no JSON.`,
    },
  );
  // Some models answer in the agent's JSON shape anyway.
  const { plan } = readPlanJson(raw);
  return String(plan ? plan.message || plan.reply || '' : raw).trim();
};

// Plain text completion through the server's /ai-chat/complete, using the
// provider and model chosen in Connect Admin. Throws a user-facing message.
export const completeText = async (
  request: CompleteRequest,
  signal?: AbortSignal,
): Promise<string> => {
  const status = await fetchAIProviderStatus();
  const provider = status.defaultProvider;
  if (status.enabled[provider] === false) {
    throw new Error('AI writing is turned off right now.');
  }
  try {
    const response = await api.post(
      '/ai-chat/complete',
      {
        provider,
        model: status.models[provider] || DEFAULT_MODELS[provider],
        system: request.system,
        messages: request.messages,
        temperature: request.temperature,
        maxTokens: request.maxTokens,
        json: false,
        useTools: false,
      },
      {
        timeout: provider === 'cursor' ? 90000 : request.timeoutMs,
        signal,
      },
    );
    return String(response.data?.text || '');
  } catch (error: any) {
    if (error?.name === 'CanceledError' || signal?.aborted) throw error;
    throw new Error(
      error?.response?.data?.message ||
        'AI could not rewrite your post right now. Please try again.',
    );
  }
};

// "Help me write": rewrite the user's own draft in the chosen style. There is
// no canned fallback; on failure the draft stays as the user wrote it.
export const helpMeWritePost = (
  draft: string,
  mode: string,
  preferredLanguage: 'eng' | 'bn' = 'eng',
  signal?: AbortSignal,
): Promise<string> =>
  rewritePostDraft({
    draft,
    mode,
    preferredLanguage,
    complete: request => completeText(request, signal),
  });

/** Saved conversations keep (and restore) at most this many messages. */
export const AGENT_HISTORY_LIMIT = 200;

/**
 * Messages safe to restore or save: no half-streamed placeholders (they
 * showed "typing" dots forever after a reload), unique ids for the list keys,
 * and a bounded length so a long-running chat stays fast.
 */
export const sanitizeAgentHistory = (value: unknown): AgentMessage[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: AgentMessage[] = [];
  value.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as AgentMessage;
    if (
      item.type !== 'user' &&
      item.type !== 'agent' &&
      item.type !== 'action-result'
    )
      return;
    const content = typeof item.content === 'string' ? item.content : '';
    if (!content.trim() && !item.actionResults?.length) return;
    let messageId = String(item.id || '') || `restored-${index}`;
    while (seen.has(messageId)) messageId = `${messageId}-${index}`;
    seen.add(messageId);
    result.push({
      ...item,
      id: messageId,
      content,
      timestamp: item.timestamp
        ? String(item.timestamp)
        : new Date(0).toISOString(),
      streaming: false,
    });
  });
  return result.slice(-AGENT_HISTORY_LIMIT);
};

/**
 * Puts the saved conversation before anything said since the agent opened
 * (shake-to-talk can send before the history has loaded), dropping the
 * placeholder welcome message.
 */
export const mergeRestoredAgentHistory = (
  history: AgentMessage[],
  current: AgentMessage[],
  welcomeId: string,
): AgentMessage[] => {
  if (!history.length) return current;
  const restored = new Set(history.map(item => item.id));
  const fresh = current.filter(
    item => item.id !== welcomeId && !restored.has(item.id),
  );
  return [...history, ...fresh].slice(-AGENT_HISTORY_LIMIT);
};

/**
 * Decides whether an incoming chat message gets the automatic reply. The
 * server delivers one message as both "newMessage" (chat room) and
 * "newMessageToUser", so each message is answered once; and one sender gets
 * at most one automatic reply per cooldown, so two accounts with rules for
 * each other cannot reply to each other forever.
 */
export const createAutoReplyGate = (
  cooldownMs = 30_000,
  dedupeMs = 10 * 60_000,
) => {
  const handled = new Map<string, number>();
  const lastReplyTo = new Map<string, number>();
  return (messageKey: string, senderId: string, now = Date.now()) => {
    handled.forEach((at, key) => {
      if (now - at > dedupeMs) handled.delete(key);
    });
    if (handled.has(messageKey)) return false;
    handled.set(messageKey, now);
    const last = lastReplyTo.get(senderId);
    if (last != null && now - last < cooldownMs) return false;
    lastReplyTo.set(senderId, now);
    return true;
  };
};

export const fetchLatestAgentChat = async () =>
  (await api.get('/ai-chat/latest')).data;
export const saveAgentChat = async (messages: AgentMessage[]) =>
  (
    await api.post('/ai-chat/save', {
      messages: sanitizeAgentHistory(messages),
      timestamp: new Date().toISOString(),
    })
  ).data;
export const clearAgentChat = async () =>
  (await api.delete('/ai-chat/delete')).data;
