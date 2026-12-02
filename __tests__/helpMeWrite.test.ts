/// <reference types="jest" />

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { get: (...args: unknown[]) => mockGet(...args), post: (...args: unknown[]) => mockPost(...args) },
  getAuthToken: async () => 'token',
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { API_BASE_URL: 'http://x/api' } }));
jest.mock('../src/services/agentActionCatalog', () => ({ describeAgentActionsForPrompt: () => '' }));
jest.mock('../src/services/agentSettings', () => ({ describeAgentSettingsForPrompt: () => '' }));
jest.mock('../src/services/agentRelations', () => ({ RELATIONSHIP_OPTIONS: [] }));

import {
  POST_CAPTION_MAX,
  WRITE_MODES,
  buildRewriteRequest,
  cleanRewrite,
  protectMentions,
  restoreMentions,
  truncateCaption,
} from '../src/services/postWriter';
import { helpMeWritePost } from '../src/services/aiAgentService';

const tag = '@[Rahim Uddin](64f0c0ffee0000000000abcd)';

const providers = (overrides: Record<string, unknown> = {}) => ({
  data: {
    defaultProvider: 'gemini',
    enabled: { gemini: true },
    configured: { gemini: true },
    models: { gemini: 'gemini-test' },
    ...overrides,
  },
});

describe('postWriter', () => {
  it('defines every mode completely', () => {
    WRITE_MODES.forEach(mode => {
      expect(mode.id && mode.label && mode.icon && mode.instruction).toBeTruthy();
    });
  });

  it('protects and restores mentions', () => {
    const draft = `Coffee with ${tag} and ${tag}`;
    const { text, mentions } = protectMentions(draft);
    expect(text).toBe('Coffee with [[M1]] and [[M1]]');
    expect(restoreMentions(text, mentions)).toBe(draft);
    expect(restoreMentions('Coffee time [[M3]]', mentions)).toBe(`Coffee time ${tag}`);
  });

  it('keeps profile ids out of the prompt', () => {
    const request = buildRewriteRequest({ draft: `Hi ${tag}`, mode: 'fix' });
    expect(JSON.stringify(request.messages)).not.toContain('64f0c0ffee');
    expect(request.temperature).toBeLessThan(0.5);
  });

  it('cleans model chatter and truncates safely', () => {
    expect(cleanRewrite("Here's your post: Hello!")).toBe('Hello!');
    expect(cleanRewrite('“Hello!”')).toBe('Hello!');
    const cut = truncateCaption(`${'a'.repeat(POST_CAPTION_MAX - 5)} ${tag}`);
    expect(cut.length).toBeLessThanOrEqual(POST_CAPTION_MAX);
    expect(cut).not.toContain('@[');
  });
});

describe('helpMeWritePost', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockPost.mockReset();
  });

  it('calls /ai-chat/complete with the admin provider and restores tags', async () => {
    mockGet.mockResolvedValue(providers());
    mockPost.mockResolvedValue({ data: { text: 'Lovely coffee with [[M1]] ☕' } });

    const result = await helpMeWritePost(`coffee with ${tag}`, 'emoji', 'eng');

    expect(result).toBe(`Lovely coffee with ${tag} ☕`);
    const [url, body] = mockPost.mock.calls[0];
    expect(url).toBe('/ai-chat/complete');
    expect(body).toMatchObject({ provider: 'gemini', model: 'gemini-test', json: false, useTools: false });
  });

  it('surfaces the server message instead of inventing text', async () => {
    mockGet.mockResolvedValue(providers());
    mockPost.mockRejectedValue({ response: { data: { message: 'No API key configured for gemini.' } } });
    await expect(helpMeWritePost('draft', 'improve')).rejects.toThrow('No API key configured for gemini.');
  });

  it('does not call the model when the provider is turned off or the draft is empty', async () => {
    mockGet.mockResolvedValue(providers({ enabled: { gemini: false } }));
    await expect(helpMeWritePost('draft', 'improve')).rejects.toThrow(/turned off/);
    await expect(helpMeWritePost('   ', 'improve')).rejects.toThrow(/few words/);
    expect(mockPost).not.toHaveBeenCalled();
  });
});
