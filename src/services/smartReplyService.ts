import api from '../lib/api';
import { AIProvider, fetchAIProviderStatus } from './aiAgentService';

/**
 * Smart replies: 2-3 short reply suggestions for the latest incoming chat
 * message. Uses the existing POST /ai-chat/complete endpoint with whatever
 * provider the admin configured; nothing runs until the user asks for it.
 */

export interface SmartReplyMessage {
  _id?: string;
  message?: string;
  senderId?: string;
  messageType?: string;
  attachment?: string;
}

export const MAX_SMART_REPLIES = 3;
const MAX_REPLY_LENGTH = 120;
const CONTEXT_MESSAGES = 8;
const CONTEXT_CHARS_PER_MESSAGE = 300;
const REQUEST_TIMEOUT_MS = 30000;

const PROVIDER_ORDER: AIProvider[] = ['gemini', 'claude', 'openai', 'groq', 'grok', 'ollama', 'cursor'];

const SYSTEM_PROMPT = [
  'You suggest short replies for a person chatting in the Connect messaging app.',
  'Read the conversation and write 3 different replies that the person ("Me") could send next to the last message from "Them".',
  'Rules:',
  '- Reply in the same language and script the conversation uses (Bangla, Banglish, English or mixed).',
  '- Each reply is one short, natural chat message, at most 12 words. Vary the tone (for example: agree, ask, decline politely).',
  '- Never invent facts, plans, times or places that are not in the conversation.',
  '- No quotes, numbering, hashtags or explanations.',
  'Return ONLY JSON: {"replies":["...","...","..."]}',
].join('\n');

const isTextMessage = (msg: SmartReplyMessage) => {
  const type = msg.messageType || 'text';
  return type === 'text' && typeof msg.message === 'string' && msg.message.trim().length > 0;
};

/** True when the latest message is a text from the other person, so suggestions make sense. */
export const canSuggestReplies = (
  latest: SmartReplyMessage | null | undefined,
  myId: string | null | undefined,
) =>
  Boolean(
    latest &&
      myId &&
      latest.senderId &&
      String(latest.senderId) !== String(myId) &&
      isTextMessage(latest),
  );

/** Last few text messages as "Me:" / "Them:" lines, oldest first. */
export const buildSmartReplyContext = (
  messages: SmartReplyMessage[],
  myId: string,
) =>
  messages
    .filter(isTextMessage)
    .slice(-CONTEXT_MESSAGES)
    .map(msg => {
      const who = String(msg.senderId) === String(myId) ? 'Me' : 'Them';
      const text = String(msg.message).replace(/\s+/g, ' ').trim();
      return `${who}: ${text.slice(0, CONTEXT_CHARS_PER_MESSAGE)}`;
    })
    .join('\n');

const cleanReply = (value: unknown) =>
  String(value ?? '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_REPLY_LENGTH);

/** Accepts {"replies":[...]}, a bare JSON array, fenced JSON or plain lines. */
export const parseSmartReplies = (raw: string): string[] => {
  const text = String(raw ?? '').trim();
  if (!text) return [];
  const body = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? text;

  let candidates: unknown[] | null = null;
  const objStart = body.indexOf('{');
  const objEnd = body.lastIndexOf('}');
  if (objStart !== -1 && objEnd > objStart) {
    try {
      const parsed = JSON.parse(body.slice(objStart, objEnd + 1));
      const list = parsed?.replies ?? parsed?.suggestions;
      if (Array.isArray(list)) candidates = list;
    } catch {
      // fall through to the other formats
    }
  }
  if (!candidates) {
    const arrStart = body.indexOf('[');
    const arrEnd = body.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart) {
      try {
        const parsed = JSON.parse(body.slice(arrStart, arrEnd + 1));
        if (Array.isArray(parsed)) candidates = parsed;
      } catch {
        // fall through to plain lines
      }
    }
  }
  if (!candidates && !/[{}[\]]/.test(body)) {
    candidates = body.split(/\r?\n/);
  }

  const seen = new Set<string>();
  const replies: string[] = [];
  for (const item of candidates || []) {
    const reply = cleanReply(typeof item === 'string' ? item : (item as any)?.text);
    const key = reply.toLowerCase();
    if (!reply || seen.has(key)) continue;
    seen.add(key);
    replies.push(reply);
    if (replies.length >= MAX_SMART_REPLIES) break;
  }
  return replies;
};

const pickProvider = async (): Promise<{ provider: AIProvider; model: string } | null> => {
  const status = await fetchAIProviderStatus();
  const usable = (p: AIProvider) =>
    status.enabled?.[p] !== false && Boolean(status.configured?.[p]);
  const provider = usable(status.defaultProvider)
    ? status.defaultProvider
    : PROVIDER_ORDER.find(usable);
  if (!provider) return null;
  return { provider, model: status.models?.[provider] || '' };
};

export class SmartReplyUnavailableError extends Error {
  constructor() {
    super('AI is not set up on the server');
    this.name = 'SmartReplyUnavailableError';
  }
}

export const fetchSmartReplies = async (
  messages: SmartReplyMessage[],
  myId: string,
  signal?: AbortSignal,
): Promise<string[]> => {
  const conversation = buildSmartReplyContext(messages, myId);
  if (!conversation) return [];
  const choice = await pickProvider();
  if (!choice) throw new SmartReplyUnavailableError();
  const response = await api.post(
    '/ai-chat/complete',
    {
      provider: choice.provider,
      model: choice.model,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: `Conversation:\n${conversation}` }],
      json: true,
      temperature: 0.6,
      maxTokens: 200,
      useTools: false,
    },
    { signal, timeout: REQUEST_TIMEOUT_MS },
  );
  return parseSmartReplies(String(response?.data?.text ?? ''));
};
