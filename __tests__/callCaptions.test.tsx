import React, { createRef } from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockStorage.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockStorage.delete(key);
    }),
  },
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'https://server.test' } }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });

const mockSocketListeners: Record<string, Set<(payload: any) => void>> = {};
jest.mock('../src/contexts/SocketContext', () => ({
  useSocket: () => ({
    on: (name: string, fn: (payload: any) => void) => {
      (mockSocketListeners[name] = mockSocketListeners[name] || new Set()).add(fn);
    },
    off: (name: string, fn: (payload: any) => void) => mockSocketListeners[name]?.delete(fn),
    emit: () => {},
  }),
}));
jest.mock('../src/contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: { language: 'bn' } }),
}));

import { createCallCaptions, emitCaptionAudio } from '../src/lib/callCaptions';
import { speechServer } from '../src/lib/speechSocket';
import CallTranscript, { CallCaptionsState, useCallCaptions } from '../src/components/CallTranscript';

class MockSocket {
  static OPEN = 1;
  static all: MockSocket[] = [];
  url: string;
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  options: any;
  constructor(url: string, _protocols?: string[], options?: any) {
    this.url = url;
    this.options = options;
    MockSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
    this.closed = true;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
  messages() {
    return this.sent.map(item => JSON.parse(item));
  }
}

const flush = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

beforeAll(() => {
  (global as any).WebSocket = MockSocket;
});

beforeEach(() => {
  jest.useFakeTimers();
  MockSocket.all = [];
  mockStorage.clear();
  Object.keys(mockSocketListeners).forEach(key => delete mockSocketListeners[key]);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('speechServer', () => {
  it('keeps the sign-in token out of the address', () => {
    expect(speechServer('Bearer abc')).toEqual({
      url: 'wss://server.test/ws/speech',
      headers: { Authorization: 'abc' },
    });
  });
});

describe('createCallCaptions', () => {
  it('sends the call page audio of the other person and reports their words', async () => {
    mockStorage.set('authToken', 'tok');
    const events = { partial: [] as string[], final: [] as string[], status: [] as string[] };
    const captions = createCallCaptions({
      hint: 'bn',
      onPartial: text => events.partial.push(text),
      onFinal: text => events.final.push(text),
      onStatus: status => events.status.push(status),
    });
    captions.start();
    // Audio that arrives while connecting is kept.
    emitCaptionAudio('AAAA');
    await flush();
    const ws = MockSocket.all[0];
    expect(ws.url).toBe('wss://server.test/ws/speech');
    expect(ws.options).toEqual({ headers: { Authorization: 'tok' } });
    ws.open();
    await flush();
    expect(ws.messages()).toEqual([
      { type: 'start', language: 'auto', hint: 'bn', mimeType: 'audio/l16', encoding: 'linear16', sampleRate: 16000 },
      { type: 'audio', data: 'AAAA' },
    ]);
    expect(events.status).toEqual(['connecting', 'on']);

    emitCaptionAudio('BBBB');
    expect(ws.messages().pop()).toEqual({ type: 'audio', data: 'BBBB' });

    ws.receive({ type: 'partial', text: 'ami ekhon' });
    ws.receive({ type: 'final', text: 'ami ekhon ashchi' });
    expect(events.partial).toEqual(['ami ekhon']);
    expect(events.final).toEqual(['ami ekhon ashchi']);

    captions.stop();
    expect(ws.messages().pop()).toEqual({ type: 'stop' });
    expect(ws.closed).toBe(true);
    const count = ws.sent.length;
    emitCaptionAudio('CCCC');
    expect(ws.sent.length).toBe(count);
  });

  it('sends silence while the other person is quiet, so the service keeps listening', async () => {
    const captions = createCallCaptions({ getToken: async () => 't' });
    captions.start();
    await flush();
    MockSocket.all[0].open();
    await flush();
    jest.advanceTimersByTime(1000);
    const silence = MockSocket.all[0].messages().filter(m => m.type === 'audio');
    expect(silence.length).toBeGreaterThanOrEqual(3);
    // 3996 zero samples.
    expect(silence[0].data).toMatch(/^A+$/);
    expect((silence[0].data.length / 4) * 3).toBe(7992);
    captions.stop();
  });

  it('starts a new recording when the connection drops or the server gives up', async () => {
    const status: string[] = [];
    const captions = createCallCaptions({ getToken: async () => 't', onStatus: s => status.push(s) });
    captions.start();
    await flush();
    MockSocket.all[0].open();
    await flush();
    MockSocket.all[0].receive({ type: 'error', message: 'Speech recognition is not available right now.' });
    expect(MockSocket.all[0].closed).toBe(true);
    expect(status).toContain('reconnecting');
    jest.advanceTimersByTime(1000);
    await flush();
    expect(MockSocket.all).toHaveLength(2);
    MockSocket.all[1].open();
    await flush();
    expect(MockSocket.all[1].messages()[0].type).toBe('start');
    expect(status.pop()).toBe('on');
    captions.stop();
  });
});

describe('useCallCaptions and CallTranscript', () => {
  // The first render loads React Native's components: slow on a busy PC.
  jest.setTimeout(120000);
  let latest: CallCaptionsState | null = null;
  const engine = { send: jest.fn() };
  const engineRef = createRef<any>() as React.MutableRefObject<any>;

  const Harness = ({ active }: { active: boolean }) => {
    const captions = useCallCaptions({ active, channelName: 'ch-1', myId: 'me', peerName: 'Rahim Uddin', engineRef });
    latest = captions;
    return <CallTranscript captions={captions} />;
  };

  const textOf = (tree: ReactTestRenderer) =>
    tree.root.findAll(node => typeof node.type === 'string' && node.type === 'Text')
      .map(node => node.children.map(child => (typeof child === 'string' ? child : '')).join(''));

  beforeEach(() => {
    engine.send = jest.fn();
    engineRef.current = engine;
    latest = null;
  });

  it('turns the call page tap on, shows their words and remembers the choice', async () => {
    mockStorage.set('authToken', 'tok');
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<Harness active />);
      await flush();
    });
    expect(latest?.on).toBe(false);
    expect(engine.send).not.toHaveBeenCalled();

    await act(async () => {
      latest?.toggle();
      await flush();
    });
    expect(mockStorage.get('@connect/call-captions')).toBe('1');
    expect(engine.send).toHaveBeenCalledWith({ type: 'captions', on: true });
    const ws = MockSocket.all[0];
    await act(async () => {
      ws.open();
      await flush();
    });
    expect(textOf(tree)).toContain('Captions will appear when Rahim speaks');

    await act(async () => {
      ws.receive({ type: 'final', text: 'Hello there.' });
    });
    expect(textOf(tree).join(' ')).toContain('Hello there.');

    // The page hears "on" again in case it reloaded.
    engine.send.mockClear();
    await act(async () => {
      jest.advanceTimersByTime(4000);
    });
    expect(engine.send).toHaveBeenCalledWith({ type: 'captions', on: true });

    await act(async () => {
      latest?.toggle();
      await flush();
    });
    expect(engine.send).toHaveBeenLastCalledWith({ type: 'captions', on: false });
    expect(mockStorage.has('@connect/call-captions')).toBe(false);
    expect(ws.closed).toBe(true);
    await act(async () => tree.unmount());
  });

  it('starts by itself in the next call when captions were left on, and stops when the call ends', async () => {
    mockStorage.set('@connect/call-captions', '1');
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<Harness active />);
      await flush();
    });
    expect(latest?.on).toBe(true);
    expect(engine.send).toHaveBeenCalledWith({ type: 'captions', on: true });
    await act(async () => {
      tree.update(<Harness active={false} />);
      await flush();
    });
    expect(engine.send).toHaveBeenLastCalledWith({ type: 'captions', on: false });
    expect(MockSocket.all[0].closed).toBe(true);
    await act(async () => tree.unmount());
  });

  it('shows words an older Connect version sends while captions are off here', async () => {
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<Harness active />);
      await flush();
    });
    await act(async () => {
      mockSocketListeners['call-transcript'].forEach(fn => fn({ channelName: 'ch-1', senderId: 'friend', text: 'From the old app', isFinal: true }));
      mockSocketListeners['call-transcript'].forEach(fn => fn({ channelName: 'ch-2', senderId: 'friend', text: 'Other call', isFinal: true }));
    });
    const words = textOf(tree).join(' ');
    expect(words).toContain('From the old app');
    expect(words).not.toContain('Other call');
    await act(async () => {
      latest?.toggle();
      await flush();
    });
    expect(mockSocketListeners['call-transcript'].size).toBe(0);
    await act(async () => tree.unmount());
  });
});
