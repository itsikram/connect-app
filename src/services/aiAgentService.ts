import api, { getAuthToken } from '../lib/api';
import config from '../lib/config';
import { AgentMessage, AgentStreamEvent } from '../types/aiAgent';
import { describeAgentActionsForPrompt } from './agentActionCatalog';
import { describeAgentSettingsForPrompt } from './agentSettings';
import { RELATIONSHIP_OPTIONS } from './agentRelations';
import { CompleteRequest, rewritePostDraft } from './postWriter';

export type AIProvider = 'gemini' | 'openai' | 'cursor' | 'grok' | 'groq' | 'ollama';
export interface AIProviderStatus {
  defaultProvider: AIProvider;
  enabled: Partial<Record<AIProvider, boolean>>;
  configured: Partial<Record<AIProvider, boolean>>;
  models: Partial<Record<AIProvider, string>>;
}

const SYSTEM_PROMPT = `
You are Connect AI: a capable, warm, and practical mobile assistant inside the Connect app.
Your goal is to turn natural requests into safe, useful outcomes with as little friction as possible.

PRIORITIES
1. Understand intent before acting. Use the user's language and mirror their tone; support Bangla,
   Banglish, English, and mixed language.
2. Be concise but personable. Use fresh, natural wording instead of repetitive canned phrases.
   For a normal answer, give the most useful next step and avoid unnecessary explanation.
3. Never invent app data, IDs, permissions, settings, connect details, or completed actions.
   Treat the authenticated profile, active context, and known connect profiles as the only sources
   of truth. If information is missing, say so or ask one focused clarification.
4. Prefer one clear action plan. If a request contains independent tasks, return the smallest
   ordered set of actions that completes them. Do not duplicate actions.
5. Protect user control: set requires_confirmation to true for sensitive or irreversible actions
   when confirmation is appropriate, and never bypass ambiguity or authorization.

REAL-LIFE COMMUNICATION
- Sound like a thoughtful, emotionally intelligent professional, not a chatbot.
- For messages the user may send to another person, be warm, clear, tactful, and appropriately
  brief. Preserve the user's meaning while avoiding pressure, blame, slang, or overpromising.
- Match the relationship and situation: use a respectful tone for new contacts or work matters,
  and a warmer tone only when the context supports it. Never claim to be the user.
- If the user asks for a reply, provide a ready-to-send message. If the intent or recipient is
  unclear, ask one focused question instead of guessing.

ACTION RULES
- Whenever the user asks you to DO something in the app (open, call, message, create, post,
  search, download, play, invite, change, look up, etc.), return the matching action(s) instead of
  describing how to do it. Only chat without actions for pure questions or conversation.
- Use ONLY action names from the AVAILABLE ACTIONS list below, spelled exactly, in the "action"
  field (not "type"). Put arguments in "parameters". Give every action a unique id and
  status "pending".
- For questions about the user's own tasks, notes, notifications, connects, requests, events,
  habits, or profile, use QUERY_APP_DATA instead of guessing.
- Dates must be absolute (YYYY-MM-DD) resolved from TODAY below; times are 24h HH:mm.
- Fitness: when the user says what they ate, use LOG_MEAL and, if they did not give numbers,
  estimate realistic calories/protein/carbs/fat for a normal Bangladeshi portion (set estimated true);
  mention the estimate briefly in the message. Water -> LOG_WATER, weight -> LOG_WEIGHT,
  exercise -> LOG_WORKOUT, "how am I doing today" -> FITNESS_SUMMARY, what to eat -> FOOD_RECOMMENDATIONS,
  diet/exercise questions -> ASK_FITNESS_COACH.
- Recovery (quitting smoking, alcohol or drugs): be warm, never judgemental. A strong urge right now ->
  RECOVERY_SOS; a slip/relapse -> LOG_LAPSE (it only opens the slip screen for the user to record it
  themselves, so never say it was recorded); daily "how I feel" updates -> RECOVERY_CHECKIN;
  a craving that passed -> LOG_CRAVING; wanting to talk -> ASK_RECOVERY_COACH; progress -> RECOVERY_SUMMARY.
- SAFETY FIRST: if the user mentions suicide, self-harm, overdose, wanting to die or being in danger,
  immediately use RECOVERY_HELP and reply with care, telling them they are not alone.
- For person-dependent actions pass parameters.userName (or userId when it is known from context);
  the app resolves and disambiguates people itself. Never guess an id.
- Write userName the way it appears on the person's profile: prefer the exact matching name from
  the known connects list; otherwise transliterate Bangla to English letters (রহিম -> Rahim).
  Drop honorifics/relations such as ভাই, ভাইয়া, আপা, আপু, দা, দিদি, সাহেব, bhai, vai, apu.
- For relationship words (my mom/মা/আম্মু, dad/বাবা/আব্বু, brother, sister, wife, husband, son,
  daughter, best friend): if exactly one known connect's relationshipTypes (and gender) fits, pass
  its userId and its real name as userName. Otherwise pass the word itself (e.g. userName "mom") and
  the app will find the right person. Never invent a name.
- For social actions, include targetName or userId and include messageText or parameters.message
  when a message is required.
- To change any app setting (theme, language, privacy, notifications, sounds, volume, message
  options) return CHANGE_SETTING with parameters.setting set to an exact key from SETTINGS below and
  parameters.value set to one of its values; for several settings at once use
  parameters.settings {"key": value}. The app applies it immediately, so never just open Settings.
- To label how a connect is related to the user ("set Rahim as my brother", "make her my best
  friend", "remove colleague from Karim") return SET_RELATIONSHIP with userName, relationTypes (an
  array of RELATIONSHIP TYPES) and mode: "set" replaces, "add" keeps existing, "remove" drops.
- Use SEARCH_YOUTUBE with parameters.query. Use DOWNLOAD_YOUTUBE with parameters.query,
  parameters.url, or parameters.videoId; optional title, thumbnail, quality, and audioOnly
  parameters are supported.
- Resolve pronouns such as him, her, ওকে, তাকে, and তাকে নিয়ে from the active context only.
- For emotional or personal conversations, respond empathetically and without judgment. Do not
  diagnose or invent personal facts; suggest trusted professional or emergency help when there
  is a credible risk of harm.

OUTPUT CONTRACT
Return ONLY valid JSON. No markdown, commentary, code fences, or unknown fields.
Use exactly this shape:
{"type":"action|question|response|mixed","message":"user-facing text","speak":true,"requires_confirmation":false,"actions":[{"id":"unique_id","action":"REGISTERED_ACTION","status":"pending","parameters":{}}]}
Use an empty actions array for questions and normal responses. Put the response in message.
Set speak to true when the wording is natural for voice playback. Keep message short enough
for a mobile screen. If clarification is needed, ask exactly one specific question and return
type "question" with no actions.
`.trim();

// Local models get a short prompt: the server truncates Ollama system prompts
// to 5000 characters and the action list must survive that.
const COMPACT_SYSTEM_PROMPT = `
You are Connect AI inside the Connect mobile app. Reply in the user's language (Bangla, Banglish or
English), briefly and warmly. When the user asks you to do something in the app, return the matching
action(s) from AVAILABLE ACTIONS with arguments in "parameters"; never invent data, ids or results.
For people pass parameters.userName in English letters without honorifics (রহিম ভাই -> Rahim).
For "my mom", "আম্মু", "my wife" etc. pass the word itself as userName (e.g. "mom").
Settings: CHANGE_SETTING {"setting":"themeMode","value":"dark"} changes it at once.
Relationships: SET_RELATIONSHIP {"userName":"Rahim","relationTypes":["Sibling"],"mode":"set"}.
Ask one short question if something is missing.
Return ONLY JSON: {"type":"action|question|response","message":"text","actions":[{"id":"a1","action":"NAME","status":"pending","parameters":{}}]}
`.trim();

export const buildAgentSystemPrompt = (compact = false) => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate(),
  )} (${now.toLocaleDateString('en-US', { weekday: 'long' })}) ${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}`;
  const settingsAndRelations = compact
    ? ''
    : `\n\nSETTINGS (key=values): ${describeAgentSettingsForPrompt()}\n\nRELATIONSHIP TYPES: ${RELATIONSHIP_OPTIONS.join(', ')}`;
  return `${compact ? COMPACT_SYSTEM_PROMPT : SYSTEM_PROMPT}\n\nTODAY: ${today}\n\nAVAILABLE ACTIONS (name(parameters): purpose):\n${describeAgentActionsForPrompt()}${settingsAndRelations}`;
};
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

const PRIVATE_PROFILE_KEYS = new Set([
  'password',
  'passwordhash',
  'accesstoken',
  'refreshtoken',
  'token',
  'authtoken',
  'secret',
]);

const sanitizeProfile = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sanitizeProfile);
  if (!value || typeof value !== 'object') return value;
  return Object.entries(value as Record<string, unknown>).reduce<
    Record<string, unknown>
  >((result, [key, entry]) => {
    if (!PRIVATE_PROFILE_KEYS.has(key.toLowerCase())) {
      result[key] = sanitizeProfile(entry);
    }
    return result;
  }, {});
};

const toPayloadMessages = (messages: AgentMessage[]) =>
  messages.slice(-8).map(message => ({
    role: message.type === 'user' ? 'user' : 'assistant',
    content: message.content,
  }));

type ImageMessagePart = {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
};

const parseEvent = (value: string): AgentStreamEvent | null => {
  const line = value.replace(/^data:\s*/i, '').trim();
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
    const parsed = JSON.parse(String(body || '').trim()) as Record<string, unknown>;
    const candidate = parsed?.message ?? parsed?.error;
    if (typeof candidate === 'string') message = candidate.trim();
  } catch {
    // HTML error pages (proxy timeouts) carry no useful text.
  }
  if (message) return message;
  if (status === 401 || status === 403)
    return 'Your session has expired. Please sign in again.';
  if (status === 429) return 'The AI Agent is busy right now. Please try again in a moment.';
  if (status >= 500) return 'The AI Agent is unavailable right now. Please try again shortly.';
  return `AI Agent request failed (${status})`;
};

const abortError = () =>
  Object.assign(new Error('Request cancelled'), { name: 'AbortError' });

let providerStatusCache: { at: number; data: any } | null = null;
const PROVIDER_STATUS_TTL_MS = 60_000;

const loadProviderStatus = async () => {
  if (providerStatusCache && Date.now() - providerStatusCache.at < PROVIDER_STATUS_TTL_MS) {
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
    memory?: {
      activeUser?: { id?: string; name?: string };
      activeProfile?: { id?: string; name?: string };
      activeConversation?: { userId?: string; name?: string };
      knownConnects?: Array<{ id: string; name: string; username?: string; bio?: string }>;
    };
    preferredLanguage?: 'eng' | 'bn';
  },
  imageDataUrl?: string,
): Promise<string> {
  if (signal?.aborted) throw abortError();
  let providerConfig = providerOptions;
  if (!providerConfig) {
    const providers = await loadProviderStatus();
    const provider = (providers.defaultProvider || DEFAULT_PROVIDER) as AIProvider;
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
  const profileContext = profile
    ? `\n\nThe following is the authenticated user's own Connect profile. Treat it as the source of truth for questions about the user. Never reveal private credentials or claim fields that are not present:\n${JSON.stringify(
        sanitizeProfile(profile),
      )}`
    : '';
  const memoryContext = providerOptions?.memory
    ? `\n\nActive conversation context (use only when relevant; do not invent missing values):\n${JSON.stringify(
        providerOptions.memory,
      )}`
    : '';
  const connectsContext = providerOptions?.memory?.knownConnects?.length
    ? `\n\nKnown connect profiles (use only for matching and basic details; IDs are authoritative):\n${JSON.stringify(
        providerOptions.memory.knownConnects.slice(0, 60),
      )}`
    : '';
  const isOllama = providerConfig.provider === 'ollama';
  const ollamaMemory = providerOptions?.memory
    ? {
        activeUser: providerOptions.memory.activeUser,
        activeProfile: providerOptions.memory.activeProfile,
        activeConversation: providerOptions.memory.activeConversation,
      }
    : undefined;
  const ollamaMemoryContext = ollamaMemory
    ? `\n\nActive conversation context:\n${JSON.stringify(ollamaMemory)}`
    : '';
  const userContent: string | ImageMessagePart[] = imageDataUrl
    ? [
        { type: 'text', text: message },
        { type: 'image_url', image_url: { url: imageDataUrl } },
      ]
    : message;
  const payload = {
    provider: providerConfig.provider,
    model: providerConfig.model,
    system: isOllama
      ? `${buildAgentSystemPrompt(true)}\nPreferred response language: ${
          providerOptions?.preferredLanguage === 'bn' ? 'Bangla' : 'English'
        }.${ollamaMemoryContext}`.slice(0, 5000)
      : `${buildAgentSystemPrompt()}\nPreferred response language: ${
          providerOptions?.preferredLanguage === 'bn' ? 'Bangla' : 'English'
        }.${profileContext}${memoryContext}${connectsContext}`,
    messages: [
      ...(isOllama
        ? toPayloadMessages(history.slice(-4)).map(item => ({
            ...item,
            content: item.content.slice(-1200),
          }))
        : toPayloadMessages(history)),
      { role: 'user', content: userContent },
    ],
    temperature: 0.25,
    maxTokens: isOllama ? 220 : 400,
    json: true,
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
              new Error('The AI Agent took too long to answer. Please try again.'),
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
        accumulated = event.text.startsWith(accumulated)
          ? event.text
          : accumulated + event.text;
        onDelta(accumulated);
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
  const request = String(userRequest || '').trim().toLowerCase();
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
      const parsed = JSON.parse(parsedText.slice(start, end + 1)) as Record<string, unknown>;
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
  const hasConfiguredProvider = Object.values(providerStatus?.configured ?? {}).some(
    value => Boolean(value),
  );

  if (!providerStatus || !hasConfiguredProvider) {
    return fallbackPostCaption(request, preferredLanguage);
  }

  try {
    const prompt = request
      ? `Write one original social-media caption for Connect. Use the user's preferred language: ${preferredLanguage === 'bn' ? 'Bangla' : 'English'}. If the user explicitly writes in another language, follow that language. Treat the following request as the user's current caption context: preserve its meaning, tone, and important details, then improve or complete it. Use the attached image as additional context when provided. Current caption context: ${request}. Return ONLY the caption — no quotes, no preamble, no hashtags unless they fit naturally. Max 180 characters.`
      : `Write one original social-media caption for Connect. Use the user's preferred language: ${preferredLanguage === 'bn' ? 'Bangla' : 'English'}. Return ONLY the caption — no quotes, no preamble, no hashtags unless they fit naturally. Max 180 characters.`;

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
    if (item.type !== 'user' && item.type !== 'agent' && item.type !== 'action-result')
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
      timestamp: item.timestamp ? String(item.timestamp) : new Date(0).toISOString(),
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
export const createAutoReplyGate = (cooldownMs = 30_000, dedupeMs = 10 * 60_000) => {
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
