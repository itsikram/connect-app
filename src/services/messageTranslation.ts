import api from '../lib/api';
import { AIProvider, AIProviderStatus, fetchAIProviderStatus } from './aiAgentService';

export type TranslationLanguage = 'eng' | 'bn';

// Long pastes are trimmed so one translation stays a single, quick request.
export const MAX_TRANSLATION_INPUT = 4000;

const LANGUAGE_NAMES: Record<TranslationLanguage, string> = {
  eng: 'English',
  bn: 'Bangla (Bengali script)',
};

export const buildTranslationPrompt = (target: TranslationLanguage) => {
  const other: TranslationLanguage = target === 'bn' ? 'eng' : 'bn';
  return [
    'You are a translator inside a chat app.',
    `Translate the message the user sends into ${LANGUAGE_NAMES[target]}.`,
    `If the message is already written in ${LANGUAGE_NAMES[target]}, translate it into ${LANGUAGE_NAMES[other]} instead.`,
    'Banglish (Bangla written in English letters) counts as Bangla.',
    'Keep the meaning, tone, emoji, names, numbers and links. Do not answer, explain or add anything.',
    'Reply with the translated text only, without quotes or a preamble.',
  ].join('\n');
};

// Picks the provider the admin marked as default when it can run, otherwise the
// first configured and enabled one. Returns null when no provider can run.
export const pickTranslationProvider = (
  status: AIProviderStatus,
): { provider: AIProvider; model: string } | null => {
  const usable = (provider: AIProvider) =>
    status.enabled[provider] !== false &&
    (provider === 'cursor' || status.configured[provider] !== false);
  const candidates = [
    status.defaultProvider,
    ...(Object.keys(status.configured) as AIProvider[]).filter(
      provider => status.configured[provider],
    ),
  ];
  const provider = candidates.find(usable);
  if (!provider) return null;
  return { provider, model: status.models[provider] || '' };
};

export const cleanTranslation = (value: unknown) =>
  String(value ?? '')
    .trim()
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/\s*```$/, '')
    .replace(/^(?:translation|translated text)\s*:\s*/i, '')
    .replace(/^["“”]+|["“”]+$/g, '')
    .trim();

export const translateMessageText = async (
  text: string,
  target: TranslationLanguage,
  signal?: AbortSignal,
): Promise<string> => {
  const source = String(text || '').trim().slice(0, MAX_TRANSLATION_INPUT);
  if (!source) throw new Error('There is no text to translate.');

  const status = await fetchAIProviderStatus();
  const choice = pickTranslationProvider(status);
  if (!choice) throw new Error('AI translation is not set up yet.');

  const response = await api.post(
    '/ai-chat/complete',
    {
      provider: choice.provider,
      model: choice.model,
      system: buildTranslationPrompt(target),
      messages: [{ role: 'user', content: source }],
      temperature: 0.2,
      maxTokens: Math.min(2048, Math.max(256, source.length * 2)),
      json: false,
      useTools: false,
    },
    { signal },
  );

  const translated = cleanTranslation(response?.data?.text);
  if (!translated) throw new Error('The translation came back empty.');
  return translated;
};
