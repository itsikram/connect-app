/// <reference types="jest" />

jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: jest.fn(), get: jest.fn() },
}));
jest.mock('../src/services/aiAgentService', () => ({
  fetchAIProviderStatus: jest.fn(),
}));

import api from '../src/lib/api';
import { fetchAIProviderStatus } from '../src/services/aiAgentService';
import {
  buildCatchUpTranscript,
  CatchUpError,
  CATCH_UP_MAX_MESSAGES,
  describeCatchUpMessage,
  pickCatchUpProvider,
  selectUnreadForCatchUp,
  summarizeUnreadChat,
} from '../src/services/chatCatchUpService';

const post = api.post as jest.Mock;
const status = fetchAIProviderStatus as jest.Mock;

beforeEach(() => {
  post.mockReset();
  status.mockReset();
});

describe('selectUnreadForCatchUp', () => {
  it('keeps only unread, confirmed messages from the other person', () => {
    const picked = selectUnreadForCatchUp(
      [
        { _id: '1', senderId: 'them', isSeen: false, message: 'hi' },
        { _id: '2', senderId: 'them', isSeen: true, message: 'old' },
        { _id: '3', senderId: 'me', isSeen: false, message: 'mine' },
        { _id: '4', senderId: 'them', isSeen: false, isOptimistic: true },
        { _id: '5', senderId: 'them', isSeen: false, message: 'there?' },
      ],
      'them',
    );
    expect(picked.map(m => m._id)).toEqual(['1', '5']);
  });

  it('tolerates a missing list', () => {
    expect(selectUnreadForCatchUp(undefined as any, 'them')).toEqual([]);
  });
});

describe('describeCatchUpMessage', () => {
  it('never sends secure message content', () => {
    expect(
      describeCatchUpMessage({ messageType: 'secure', message: 'ciphertext' }),
    ).toBe('[secure message]');
  });

  it('labels calls, voice and attachments', () => {
    expect(
      describeCatchUpMessage({ messageType: 'call', callEvent: 'missed', callType: 'video' }),
    ).toBe('[missed video call]');
    expect(describeCatchUpMessage({ attachment: 'https://x/a.m4a' })).toBe(
      '[voice message]',
    );
    expect(
      describeCatchUpMessage({ attachment: 'https://x/a.jpg', message: 'look' }),
    ).toBe('[attachment] look');
  });

  it('clips very long text', () => {
    const text = describeCatchUpMessage({ message: 'a'.repeat(1000) });
    expect(text.length).toBeLessThanOrEqual(401);
  });
});

describe('buildCatchUpTranscript', () => {
  it('prefixes the sender name and keeps the newest messages', () => {
    const msgs = Array.from({ length: CATCH_UP_MAX_MESSAGES + 5 }, (_, i) => ({
      message: `m${i}`,
    }));
    const lines = buildCatchUpTranscript(msgs, 'Rafi').split('\n');
    expect(lines).toHaveLength(CATCH_UP_MAX_MESSAGES);
    expect(lines[0]).toBe('Rafi: m5');
    expect(lines[lines.length - 1]).toBe(`Rafi: m${CATCH_UP_MAX_MESSAGES + 4}`);
  });

  it('skips empty messages', () => {
    expect(buildCatchUpTranscript([{ message: '  ' }], 'Rafi')).toBe('');
  });
});

describe('pickCatchUpProvider', () => {
  it('uses the default provider when it is usable', () => {
    expect(
      pickCatchUpProvider({
        defaultProvider: 'groq',
        enabled: { groq: true, gemini: true },
        configured: { groq: true, gemini: true },
        models: { groq: 'g-model' },
      }),
    ).toEqual({ provider: 'groq', model: 'g-model' });
  });

  it('falls back when the default is disabled or has no key', () => {
    expect(
      pickCatchUpProvider({
        defaultProvider: 'gemini',
        enabled: { gemini: false, openai: true },
        configured: { gemini: true, openai: true },
        models: { openai: 'gpt' },
      }),
    ).toEqual({ provider: 'openai', model: 'gpt' });
    // Claude is used like any other provider the admin set up
    expect(
      pickCatchUpProvider({
        defaultProvider: 'gemini',
        enabled: {},
        configured: { gemini: false, claude: true, groq: true },
        models: { claude: 'claude-opus-5-6' },
      }),
    ).toEqual({ provider: 'claude', model: 'claude-opus-5-6' });
    expect(pickCatchUpProvider({ configured: {} })).toBeNull();
  });
});

describe('summarizeUnreadChat', () => {
  const messages = [
    { senderId: 'them', message: 'Are you coming at 7?' },
    { senderId: 'them', message: 'Bring the charger' },
  ];

  it('calls /ai-chat/complete as plain text with no tools', async () => {
    status.mockResolvedValue({
      defaultProvider: 'gemini',
      enabled: {},
      configured: { gemini: true },
      models: { gemini: 'gem' },
    });
    post.mockResolvedValue({ data: { text: '  • Rafi asks if you come at 7  ' } });

    await expect(summarizeUnreadChat(messages, 'Rafi')).resolves.toBe(
      '• Rafi asks if you come at 7',
    );
    const [url, body] = post.mock.calls[0];
    expect(url).toBe('/ai-chat/complete');
    expect(body).toMatchObject({
      provider: 'gemini',
      model: 'gem',
      json: false,
      useTools: false,
    });
    expect(body.messages[0].content).toContain('Rafi: Bring the charger');
  });

  it('explains when no AI provider is set up', async () => {
    status.mockResolvedValue({ configured: {}, enabled: {}, models: {} });
    await expect(summarizeUnreadChat(messages, 'Rafi')).rejects.toBeInstanceOf(
      CatchUpError,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it('rejects an empty reply', async () => {
    status.mockResolvedValue({ configured: { openai: true }, enabled: {}, models: {} });
    post.mockResolvedValue({ data: { text: '' } });
    await expect(summarizeUnreadChat(messages, 'Rafi')).rejects.toThrow(
      'empty summary',
    );
  });
});
