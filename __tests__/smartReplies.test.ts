const mockPost = jest.fn();
const mockGet = jest.fn();
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: (...args: any[]) => mockPost(...args), get: (...args: any[]) => mockGet(...args) },
  getAuthToken: jest.fn(),
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { API_BASE_URL: 'http://x' } }));
jest.mock('../src/services/agentActionCatalog', () => ({ describeAgentActionsForPrompt: () => '' }));
jest.mock('../src/services/agentSettings', () => ({ describeAgentSettingsForPrompt: () => '' }));
jest.mock('../src/services/agentRelations', () => ({ RELATIONSHIP_OPTIONS: [] }));

import {
  SmartReplyUnavailableError,
  buildSmartReplyContext,
  canSuggestReplies,
  fetchSmartReplies,
  parseSmartReplies,
} from '../src/services/smartReplyService';

const ME = 'me';
const THEM = 'them';
const m = (senderId: string, message: string, extra: Record<string, any> = {}) => ({
  _id: `${senderId}-${message}`,
  senderId,
  message,
  messageType: 'text',
  ...extra,
});

describe('canSuggestReplies', () => {
  it('only offers suggestions for a text message from the other person', () => {
    expect(canSuggestReplies(m(THEM, 'hi'), ME)).toBe(true);
    expect(canSuggestReplies(m(ME, 'hi'), ME)).toBe(false);
    expect(canSuggestReplies(m(THEM, '   '), ME)).toBe(false);
    expect(canSuggestReplies(m(THEM, 'x', { messageType: 'secure' }), ME)).toBe(false);
    expect(canSuggestReplies(m(THEM, '', { messageType: 'call' }), ME)).toBe(false);
    expect(canSuggestReplies(null, ME)).toBe(false);
    expect(canSuggestReplies(m(THEM, 'hi'), undefined)).toBe(false);
  });
});

describe('buildSmartReplyContext', () => {
  it('labels speakers, skips non-text and secure messages, keeps the last 8', () => {
    const list = [
      ...Array.from({ length: 10 }, (_, i) => m(i % 2 ? ME : THEM, `msg ${i}`)),
      m(THEM, 'secret', { messageType: 'secure' }),
      m(THEM, '', { messageType: 'audio', attachment: 'a.mp3' }),
    ];
    const lines = buildSmartReplyContext(list, ME).split('\n');
    expect(lines).toHaveLength(8);
    expect(lines[0]).toBe('Them: msg 2');
    expect(lines[7]).toBe('Me: msg 9');
    expect(lines.join(' ')).not.toContain('secret');
  });
});

describe('parseSmartReplies', () => {
  it('reads the JSON object format', () => {
    expect(parseSmartReplies('{"replies":["Sure!","Maybe later","What time?"]}')).toEqual([
      'Sure!',
      'Maybe later',
      'What time?',
    ]);
  });
  it('reads fenced JSON and bare arrays, dedupes and caps at 3', () => {
    expect(parseSmartReplies('```json\n["Yes","yes","No","Ok","Fine"]\n```')).toEqual([
      'Yes',
      'No',
      'Ok',
    ]);
  });
  it('falls back to plain lines and strips numbering and quotes', () => {
    expect(parseSmartReplies('1. "Sounds good"\n2) Not today\n- Call me')).toEqual([
      'Sounds good',
      'Not today',
      'Call me',
    ]);
  });
  it('returns nothing for empty or broken output', () => {
    expect(parseSmartReplies('')).toEqual([]);
    expect(parseSmartReplies('{"replies": [')).toEqual([]);
  });
});

describe('fetchSmartReplies', () => {
  beforeEach(() => {
    mockPost.mockReset();
    mockGet.mockReset();
  });

  it('calls /ai-chat/complete with the configured default provider', async () => {
    mockGet.mockResolvedValue({
      data: {
        defaultProvider: 'groq',
        enabled: { groq: true },
        configured: { groq: true },
        models: { groq: 'llama-x' },
      },
    });
    mockPost.mockResolvedValue({ data: { text: '{"replies":["Yes","No"]}' } });
    const replies = await fetchSmartReplies([m(ME, 'free tonight?'), m(THEM, 'maybe, why?')], ME);
    expect(replies).toEqual(['Yes', 'No']);
    expect(mockGet).toHaveBeenCalledWith('/ai-chat/providers');
    const [url, body] = mockPost.mock.calls[0];
    expect(url).toBe('/ai-chat/complete');
    expect(body).toMatchObject({ provider: 'groq', model: 'llama-x', json: true, useTools: false });
    expect(body.messages[0].content).toContain('Me: free tonight?\nThem: maybe, why?');
  });

  it('falls back to another configured provider when the default is off', async () => {
    mockGet.mockResolvedValue({
      data: {
        defaultProvider: 'gemini',
        enabled: { gemini: false, openai: true },
        configured: { gemini: true, openai: true },
        models: {},
      },
    });
    mockPost.mockResolvedValue({ data: { text: '["Ok"]' } });
    await fetchSmartReplies([m(THEM, 'hello')], ME);
    expect(mockPost.mock.calls[0][1]).toMatchObject({ provider: 'openai', model: 'gpt-4o-mini' });
  });

  it('throws a clear error when no provider is set up, without calling the AI', async () => {
    mockGet.mockResolvedValue({ data: { defaultProvider: 'gemini', enabled: {}, configured: {} } });
    await expect(fetchSmartReplies([m(THEM, 'hello')], ME)).rejects.toBeInstanceOf(
      SmartReplyUnavailableError,
    );
    expect(mockPost).not.toHaveBeenCalled();
  });
});
