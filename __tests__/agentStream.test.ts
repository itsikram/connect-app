/// <reference types="jest" />

const mockApiGet = jest.fn();
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: {
    get: (...args: unknown[]) => mockApiGet(...args),
    post: jest.fn(),
    delete: jest.fn(),
  },
  getAuthToken: jest.fn(async () => 'Bearer test-token'),
}));
jest.mock('../src/lib/config', () => ({
  __esModule: true,
  default: { API_BASE_URL: 'https://api.example.test/api' },
}));

import {
  AGENT_STREAM_IDLE_TIMEOUT_MS,
  createAutoReplyGate,
  describeAgentHttpError,
  mergeRestoredAgentHistory,
  sanitizeAgentHistory,
  streamAgentReply,
} from '../src/services/aiAgentService';
import { executeAgentActions } from '../src/services/agentActionCatalog';
import { AgentMessage } from '../src/types/aiAgent';

/** Minimal XMLHttpRequest the test drives by hand. */
class FakeXhr {
  static last: FakeXhr | null = null;
  status = 0;
  responseText = '';
  body = '';
  aborted = false;
  onprogress: (() => void) | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  constructor() {
    FakeXhr.last = this;
  }
  open() {}
  setRequestHeader() {}
  send(body: string) {
    this.body = body;
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
  progress(status: number, text: string) {
    this.status = status;
    this.responseText += text;
    this.onprogress?.();
  }
  finish(status: number, text = '') {
    this.status = status;
    this.responseText += text;
    this.onload?.();
  }
}

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

describe('agent request', () => {
  const realXhr = globalThis.XMLHttpRequest;
  beforeEach(() => {
    FakeXhr.last = null;
    mockApiGet.mockReset();
    (globalThis as any).XMLHttpRequest = FakeXhr;
  });
  afterEach(() => {
    (globalThis as any).XMLHttpRequest = realXhr;
    jest.useRealTimers();
  });

  it('streams the reply text', async () => {
    const deltas: string[] = [];
    const reply = streamAgentReply('hi', [], text => deltas.push(text), undefined, undefined, {
      provider: 'gemini',
      model: 'm',
    });
    await flush();
    FakeXhr.last!.progress(200, 'data: {"text":"Hel"}\n\n');
    FakeXhr.last!.finish(200, 'data: {"text":"Hello"}\n\ndata: {"done":true}\n\n');
    await expect(reply).resolves.toBe('Hello');
    expect(deltas).toEqual(['Hel', 'Hello']);
  });

  it('reports the server reason (missing API key) instead of a bare status, and never shows the error body as a reply', async () => {
    const deltas: string[] = [];
    const reply = streamAgentReply('hi', [], text => deltas.push(text), undefined, undefined, {
      provider: 'gemini',
      model: 'm',
    });
    await flush();
    const body =
      '{"message":"No API key configured for gemini. Add it in Connect Admin → Settings → AI."}';
    FakeXhr.last!.progress(400, body);
    FakeXhr.last!.finish(400);
    await expect(reply).rejects.toThrow('No API key configured for gemini');
    expect(deltas).toEqual([]);
  });

  it('gives up on a stalled stream instead of thinking forever', async () => {
    jest.useFakeTimers();
    const reply = streamAgentReply('hi', [], () => {}, undefined, undefined, {
      provider: 'gemini',
      model: 'm',
    });
    const outcome = reply.catch(error => error);
    await flush();
    expect(FakeXhr.last).not.toBeNull();
    jest.advanceTimersByTime(AGENT_STREAM_IDLE_TIMEOUT_MS + 10);
    const error = await outcome;
    expect(error).toMatchObject({ name: 'TimeoutError' });
    expect(FakeXhr.last!.aborted).toBe(true);
  });

  it('does not send a request that was cancelled before it started', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      streamAgentReply('hi', [], () => {}, controller.signal, undefined, {
        provider: 'gemini',
        model: 'm',
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeXhr.last).toBeNull();
  });

  it('uses the server model when the provider list had not loaded yet', async () => {
    mockApiGet.mockResolvedValue({
      data: { defaultProvider: 'gemini', models: { gemini: 'gemini-server-model' } },
    });
    const reply = streamAgentReply('hi', [], () => {}, undefined, undefined, {
      provider: 'gemini',
    });
    await flush();
    expect(JSON.parse(FakeXhr.last!.body).model).toBe('gemini-server-model');
    FakeXhr.last!.finish(200, 'data: {"text":"ok"}\n\n');
    await expect(reply).resolves.toBe('ok');
  });

  it('describes failed requests for people, not developers', () => {
    expect(describeAgentHttpError(401, '')).toMatch(/session has expired/);
    expect(describeAgentHttpError(502, '<html>Bad gateway</html>')).toMatch(/unavailable/);
    expect(describeAgentHttpError(400, '{"message":"Model is required"}')).toBe(
      'Model is required',
    );
  });
});

describe('agent chat history', () => {
  const message = (id: string, extra: Partial<AgentMessage> = {}): AgentMessage => ({
    id,
    type: 'agent',
    content: `message ${id}`,
    timestamp: '2026-12-01T10:00:00.000Z',
    ...extra,
  });

  it('drops half-streamed placeholders and repairs duplicate ids', () => {
    const restored = sanitizeAgentHistory([
      message('a'),
      message('b', { content: '', streaming: true }),
      message('a', { content: 'again' }),
      message('c', { streaming: true }),
      { nonsense: true },
    ]);
    expect(restored.map(item => item.content)).toEqual([
      'message a',
      'again',
      'message c',
    ]);
    expect(new Set(restored.map(item => item.id)).size).toBe(3);
    expect(restored.every(item => item.streaming === false)).toBe(true);
  });

  it('keeps what was said before the saved chat finished loading', () => {
    const merged = mergeRestoredAgentHistory(
      [message('old-1'), message('old-2')],
      [message('welcome'), message('new-user', { type: 'user' })],
      'welcome',
    );
    expect(merged.map(item => item.id)).toEqual(['old-1', 'old-2', 'new-user']);
  });
});

describe('automatic replies', () => {
  it('answers one message once even though it arrives on two socket events', () => {
    const gate = createAutoReplyGate();
    expect(gate('msg-1', 'rahim', 1_000)).toBe(true);
    expect(gate('msg-1', 'rahim', 1_010)).toBe(false);
  });

  it('cannot reply to the same person in a loop', () => {
    const gate = createAutoReplyGate(30_000);
    expect(gate('msg-1', 'rahim', 0)).toBe(true);
    expect(gate('msg-2', 'rahim', 5_000)).toBe(false);
    expect(gate('msg-3', 'karim', 5_000)).toBe(true);
    expect(gate('msg-4', 'rahim', 40_000)).toBe(true);
  });
});

describe('interrupted action plans', () => {
  it('skips the rest of a plan once the agent was closed or stopped', async () => {
    const navigate = jest.fn();
    let current = true;
    const results = await executeAgentActions(
      [{ action: 'navigate_home' }, { action: 'navigate_videos' }],
      {
        navigate: async (...args) => {
          navigate(...args);
          current = false;
        },
      },
      { shouldContinue: () => current },
    );
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(results[0].ok).toBe(true);
    expect(results[1]).toMatchObject({ ok: false, cancelled: true });
  });
});
