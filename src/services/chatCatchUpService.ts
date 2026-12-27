import api from '../lib/api';
import { AIProvider, fetchAIProviderStatus } from './aiAgentService';

// "Catch me up": a short AI summary of the messages that were unread when a
// chat was opened. It uses the existing POST /ai-chat/complete endpoint, so the
// provider, model and API keys stay under Connect Admin's AI settings.

/** Show the button once at least this many incoming messages are unread. */
export const CATCH_UP_MIN_UNREAD = 3;
/** Only the newest unread messages are summarized, to bound cost and latency. */
export const CATCH_UP_MAX_MESSAGES = 40;
const MAX_LINE_CHARS = 400;
const MAX_TRANSCRIPT_CHARS = 6000;

export interface CatchUpMessage {
  _id?: string;
  senderId?: string;
  message?: string;
  messageType?: string;
  attachment?: string | null | false;
  callType?: string;
  callEvent?: string;
  timestamp?: Date | string;
  isSeen?: boolean;
  isOptimistic?: boolean;
}

const CATCH_UP_SYSTEM = [
  'You summarize a chat for someone who has unread messages in Connect.',
  // The server clamps plain-text Gemini replies to about 220 tokens, so keep it short.
  'Write 2 to 4 short bullet points (under 70 words in total), each starting with "• ", covering what was said,',
  'any questions or requests waiting for the reader, plans, times and places.',
  'Mention the sender by name. Use only what is in the messages and never invent details.',
  'Reply in the main language of the messages (Bangla, Banglish or English).',
  'Return only the bullets, with no heading or preamble.',
].join(' ');

const AUDIO_URL = /\.(m4a|mp3|aac|wav|ogg|opus|webm)(\?|#|$)/i;

/**
 * Plain-text stand-in for one message. Secure (vanishing) messages are never
 * sent to the AI: only a placeholder is.
 */
export const describeCatchUpMessage = (msg: CatchUpMessage): string => {
  const type = String(msg?.messageType || '');
  if (type === 'secure') return '[secure message]';
  if (type === 'call') {
    const kind = msg.callType === 'video' ? 'video call' : 'call';
    return msg.callEvent === 'missed' ? `[missed ${kind}]` : `[${kind}]`;
  }
  const attachment = typeof msg?.attachment === 'string' ? msg.attachment : '';
  if (type === 'audio' || (attachment && AUDIO_URL.test(attachment))) {
    return '[voice message]';
  }
  const text = String(msg?.message || '')
    .replace(/\s+/g, ' ')
    .trim();
  const clipped =
    text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}…` : text;
  if (attachment) return clipped ? `[attachment] ${clipped}` : '[attachment]';
  return clipped;
};

/** Unread messages from the other person, oldest first. */
export const selectUnreadForCatchUp = (
  messages: CatchUpMessage[],
  connectId: string,
): CatchUpMessage[] =>
  (Array.isArray(messages) ? messages : []).filter(
    msg =>
      msg &&
      !msg.isSeen &&
      !msg.isOptimistic &&
      String(msg.senderId || '') === String(connectId || ''),
  );

export const buildCatchUpTranscript = (
  messages: CatchUpMessage[],
  connectName: string,
): string => {
  const name = String(connectName || '').trim() || 'Your connect';
  const lines = messages
    .slice(-CATCH_UP_MAX_MESSAGES)
    .map(describeCatchUpMessage)
    .filter(Boolean)
    .map(text => `${name}: ${text}`);
  // Keep the newest lines when the transcript is too long.
  let total = 0;
  const kept: string[] = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    total += lines[i].length + 1;
    if (total > MAX_TRANSCRIPT_CHARS && kept.length) break;
    kept.unshift(lines[i]);
  }
  return kept.join('\n');
};

/** Default provider when it is usable, otherwise the first usable one. */
export const pickCatchUpProvider = (status: {
  defaultProvider?: AIProvider;
  enabled?: Partial<Record<AIProvider, boolean>>;
  configured?: Partial<Record<AIProvider, boolean>>;
  models?: Partial<Record<AIProvider, string>>;
}): { provider: AIProvider; model: string } | null => {
  const usable = (p: AIProvider) =>
    status.enabled?.[p] !== false && Boolean(status.configured?.[p]);
  const order: AIProvider[] = [
    ...(status.defaultProvider ? [status.defaultProvider] : []),
    'gemini',
    'claude',
    'openai',
    'groq',
    'grok',
    'cursor',
    'ollama',
  ];
  const provider = order.find(usable);
  if (!provider) return null;
  return { provider, model: String(status.models?.[provider] || '') };
};

export class CatchUpError extends Error {}

export const summarizeUnreadChat = async (
  messages: CatchUpMessage[],
  connectName: string,
  signal?: AbortSignal,
): Promise<string> => {
  const transcript = buildCatchUpTranscript(messages, connectName);
  if (!transcript) throw new CatchUpError('There is nothing to summarize.');

  const choice = pickCatchUpProvider(await fetchAIProviderStatus());
  if (!choice) throw new CatchUpError('AI is not set up on this server yet.');

  const response = await api.post(
    '/ai-chat/complete',
    {
      provider: choice.provider,
      model: choice.model,
      system: CATCH_UP_SYSTEM,
      messages: [
        {
          role: 'user',
          content: `Unread messages from ${
            connectName || 'my connect'
          }:\n${transcript}`,
        },
      ],
      json: false,
      temperature: 0.3,
      maxTokens: 400,
      // Plain text only: no app actions for a summary.
      useTools: false,
    },
    { signal, timeout: 45000 },
  );
  const text = String(response?.data?.text || '').trim();
  if (!text) throw new CatchUpError('The AI returned an empty summary.');
  return text;
};
