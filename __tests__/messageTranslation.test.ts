import {
  buildTranslationPrompt,
  cleanTranslation,
  MAX_TRANSLATION_INPUT,
  pickTranslationProvider,
  translateMessageText,
} from '../src/services/messageTranslation';
import api from '../src/lib/api';
import { fetchAIProviderStatus } from '../src/services/aiAgentService';

jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: jest.fn() },
}));
jest.mock('../src/services/aiAgentService', () => ({
  fetchAIProviderStatus: jest.fn(),
}));

const post = api.post as jest.Mock;
const fetchStatus = fetchAIProviderStatus as jest.Mock;

const status = (overrides: Record<string, any> = {}) => ({
  defaultProvider: 'gemini',
  enabled: { gemini: true, openai: true },
  configured: { gemini: true, openai: true },
  models: { gemini: 'gemini-model', openai: 'gpt-model' },
  ...overrides,
});

beforeEach(() => {
  post.mockReset();
  fetchStatus.mockReset();
});

describe('pickTranslationProvider', () => {
  it('uses the default provider when it can run', () => {
    expect(pickTranslationProvider(status() as any)).toEqual({
      provider: 'gemini',
      model: 'gemini-model',
    });
  });

  it('falls back to another configured, enabled provider', () => {
    const result = pickTranslationProvider(
      status({
        enabled: { gemini: false, openai: true },
      }) as any,
    );
    expect(result).toEqual({ provider: 'openai', model: 'gpt-model' });
  });

  it('returns null when nothing can run', () => {
    const result = pickTranslationProvider(
      status({
        enabled: { gemini: false, openai: false },
        configured: { gemini: false, openai: false },
      }) as any,
    );
    expect(result).toBeNull();
  });
});

describe('buildTranslationPrompt', () => {
  it('targets the app language and falls back to the other one', () => {
    const bn = buildTranslationPrompt('bn');
    expect(bn).toContain('into Bangla');
    expect(bn).toContain('translate it into English instead');
    const en = buildTranslationPrompt('eng');
    expect(en).toContain('into English');
    expect(en).toContain('translate it into Bangla');
  });
});

describe('cleanTranslation', () => {
  it('strips quotes, fences and a preamble', () => {
    expect(cleanTranslation('"Hello"')).toBe('Hello');
    expect(cleanTranslation('```\nHello\n```')).toBe('Hello');
    expect(cleanTranslation('Translation: হ্যালো')).toBe('হ্যালো');
    expect(cleanTranslation(undefined)).toBe('');
  });
});

describe('translateMessageText', () => {
  it('calls /ai-chat/complete with plain-text options', async () => {
    fetchStatus.mockResolvedValue(status());
    post.mockResolvedValue({ data: { text: ' "কেমন আছো?" ' } });

    const result = await translateMessageText('How are you?', 'bn');

    expect(result).toBe('কেমন আছো?');
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body] = post.mock.calls[0];
    expect(url).toBe('/ai-chat/complete');
    expect(body).toMatchObject({
      provider: 'gemini',
      model: 'gemini-model',
      json: false,
      useTools: false,
      messages: [{ role: 'user', content: 'How are you?' }],
    });
  });

  it('trims very long input', async () => {
    fetchStatus.mockResolvedValue(status());
    post.mockResolvedValue({ data: { text: 'ok' } });
    await translateMessageText('a'.repeat(MAX_TRANSLATION_INPUT + 500), 'eng');
    expect(post.mock.calls[0][1].messages[0].content).toHaveLength(
      MAX_TRANSLATION_INPUT,
    );
  });

  it('rejects empty text without calling the server', async () => {
    await expect(translateMessageText('   ', 'eng')).rejects.toThrow();
    expect(fetchStatus).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('rejects when no provider is set up', async () => {
    fetchStatus.mockResolvedValue(
      status({
        defaultProvider: 'gemini',
        enabled: { gemini: false },
        configured: {},
      }),
    );
    await expect(translateMessageText('hi', 'eng')).rejects.toThrow(
      'AI translation is not set up yet.',
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('rejects an empty reply', async () => {
    fetchStatus.mockResolvedValue(status());
    post.mockResolvedValue({ data: { text: '' } });
    await expect(translateMessageText('hi', 'eng')).rejects.toThrow(
      'The translation came back empty.',
    );
  });
});
