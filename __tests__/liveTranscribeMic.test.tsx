/// <reference types="jest" />
/**
 * The microphone of live transcription (AI agent, voice typing), against a
 * stand-in for the iPhone's audio: there, switching the audio session to
 * "playback" stops every running recording without telling anyone. Each test
 * is a way the screen used to say "Listening…" over a dead microphone.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

type FakeRecorder = { uri: string; startedAt: number; stoppedAt: number | null };

const audio = {
  allowsRecording: false,
  modeCalls: [] as boolean[],
  recorders: [] as FakeRecorder[],
  failStarts: false,
  /** What iOS does when recording is switched off. */
  killRecorders() {
    const now = Date.now();
    audio.recorders.forEach(recorder => {
      if (recorder.stoppedAt === null) recorder.stoppedAt = now;
    });
  },
  alive: () => audio.recorders.filter(recorder => recorder.stoppedAt === null),
  reset() {
    audio.allowsRecording = false;
    audio.modeCalls = [];
    audio.recorders = [];
    audio.failStarts = false;
  },
};
const BYTES_PER_MS = 32; // 16 kHz, 16 bit, mono
const sizeOf = (recorder: FakeRecorder) =>
  44 +
  Math.floor(
    ((recorder.stoppedAt ?? Date.now()) - recorder.startedAt) * BYTES_PER_MS,
  );

jest.mock('../src/lib/avCompat', () => {
  let serial = 0;
  class Recording {
    private record: FakeRecorder | null = null;
    private uri = `file:///rec-${(serial += 1)}.wav`;
    async prepareToRecordAsync() {}
    async startAsync() {
      if (audio.failStarts || !audio.allowsRecording)
        throw new Error('RecordingDisabledException');
      this.record = { uri: this.uri, startedAt: Date.now(), stoppedAt: null };
      audio.recorders.push(this.record);
    }
    async stopAndUnloadAsync() {
      if (this.record && this.record.stoppedAt === null)
        this.record.stoppedAt = Date.now();
    }
    getURI() {
      return this.uri;
    }
  }
  return {
    Audio: {
      Recording,
      setAudioModeAsync: async (mode: { allowsRecordingIOS: boolean }) => {
        audio.modeCalls.push(mode.allowsRecordingIOS);
        audio.allowsRecording = mode.allowsRecordingIOS;
        if (!mode.allowsRecordingIOS) audio.killRecorders();
      },
      getPermissionsAsync: async () => ({ granted: true }),
      requestPermissionsAsync: async () => ({ granted: true }),
      IOSAudioQuality: { HIGH: 1 },
      AndroidOutputFormat: { AAC_ADTS: 'aac_adts' },
      AndroidAudioEncoder: { AAC: 'aac' },
      IOSOutputFormat: { LINEARPCM: 'lpcm' },
    },
    InterruptionModeAndroid: { DoNotMix: 1, DuckOthers: 2 },
    InterruptionModeIOS: { DoNotMix: 1, DuckOthers: 2 },
  };
});

jest.mock('expo-file-system/legacy', () => ({
  EncodingType: { Base64: 'base64' },
  getInfoAsync: async (uri: string) => {
    const recorder = audio.recorders.find(item => item.uri === uri);
    return recorder
      ? { exists: true, size: sizeOf(recorder) }
      : { exists: false };
  },
  readAsStringAsync: async (
    _uri: string,
    options: { position?: number; length?: number },
  ) => globalThis.btoa('a'.repeat(Math.min(options.length || 64, 4096))),
  deleteAsync: async () => {},
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async () => 'token',
}));
jest.mock('../src/lib/config', () => ({
  __esModule: true,
  default: { SOCKET_BASE_URL: 'https://speech.test' },
}));
jest.mock('../src/contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: { language: 'en' } }),
}));
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false }));
jest.mock('../src/lib/walkieSession', () => ({ isWalkieActive: () => false }));
jest.mock('../src/lib/micSession', () => ({ useMicBusy: () => {} }));

const sockets: FakeSocket[] = [];
let socketDelay = 30;
class FakeSocket {
  static OPEN = 1;
  static CLOSED = 3;
  readyState = 0;
  audioFrames = 0;
  binaryType = '';
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  constructor(public url: string) {
    sockets.push(this);
    const timer = setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.onopen?.();
    }, socketDelay);
    // A connection still pending at the end must not keep Jest running.
    (timer as { unref?: () => void }).unref?.();
  }
  send(data: unknown) {
    if (typeof data !== 'string') this.audioFrames += 1;
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }
}
(globalThis as any).WebSocket = FakeSocket;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const hookModule = require('../src/hooks/useComposerLiveTranscribe');
const useLive = hookModule.default as () => {
  listening: boolean;
  start: (language?: string, options?: { skipStop?: boolean }) => Promise<boolean>;
  stop: (options?: { discard?: boolean }) => Promise<void>;
};
const restorePlayback = hookModule.restoreChatPlaybackAudioMode as () => Promise<void>;

const wait = (ms: number) =>
  act(() => new Promise<void>(resolve => setTimeout(resolve, ms)));

const mount = () => {
  const api: { current: ReturnType<typeof useLive> | null } = { current: null };
  const Probe = () => {
    api.current = useLive();
    return null;
  };
  let renderer: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<Probe />);
  });
  return {
    get: () => api.current!,
    unmount: () => act(() => renderer.unmount()),
  };
};

/** The microphone really works: a recording is running and reaching the server. */
const hears = async () => {
  if (audio.alive().length !== 1) return false;
  const open = sockets.filter(socket => socket.readyState === 1);
  if (open.length !== 1) return false;
  const before = open[0].audioFrames;
  await wait(400);
  return audio.alive().length === 1 && open[0].audioFrames > before;
};

jest.setTimeout(40000);
const mounted: Array<ReturnType<typeof mount>> = [];
const live = () => {
  const item = mount();
  mounted.push(item);
  return item;
};

beforeEach(() => {
  audio.reset();
  sockets.length = 0;
  socketDelay = 30;
});
afterEach(async () => {
  for (const item of mounted.splice(0)) {
    await act(async () => {
      await item.get().stop({ discard: true });
    });
    item.unmount();
  }
});

describe('live transcription microphone (iPhone audio rules)', () => {
  it('listens after a plain start', async () => {
    const a = live();
    await act(async () => {
      expect(await a.get().start('auto', { skipStop: true })).toBe(true);
    });
    await wait(300);
    expect(a.get().listening).toBe(true);
    expect(await hears()).toBe(true);
  });

  it('a late "back to playback" cannot stop a live microphone', async () => {
    const a = live();
    await act(async () => {
      await a.get().start('auto', { skipStop: true });
    });
    await wait(300);
    await act(async () => {
      await restorePlayback();
    });
    expect(a.get().listening).toBe(true);
    expect(await hears()).toBe(true);
    // Once it has stopped, the session does go back to playback.
    await act(async () => {
      await a.get().stop({ discard: true });
    });
    expect(audio.allowsRecording).toBe(false);
  });

  it('a second transcriber takes the microphone, and the first cannot cut it', async () => {
    const minimized = live();
    const fullScreen = live();
    await act(async () => {
      await minimized.get().start('auto', { skipStop: true });
    });
    await wait(300);
    await act(async () => {
      expect(await fullScreen.get().start('auto', { skipStop: true })).toBe(true);
    });
    // What the replaced agent did next: let go of a microphone it had lost.
    await act(async () => {
      await minimized.get().stop({ discard: true });
    });
    await wait(300);
    expect(minimized.get().listening).toBe(false);
    expect(fullScreen.get().listening).toBe(true);
    expect(await hears()).toBe(true);
  });

  it('starting again while already listening keeps listening', async () => {
    const a = live();
    await act(async () => {
      await a.get().start('auto', { skipStop: true });
    });
    await wait(300);
    await act(async () => {
      expect(await a.get().start('bn-BD', { skipStop: true })).toBe(true);
    });
    await wait(300);
    expect(a.get().listening).toBe(true);
    expect(await hears()).toBe(true);
  });

  it('a start right behind an unfinished stop keeps its microphone', async () => {
    const a = live();
    await act(async () => {
      await a.get().start('auto', { skipStop: true });
    });
    await wait(300);
    let started = false;
    await act(async () => {
      void a.get().stop({ discard: true });
      started = await a.get().start('auto', { skipStop: true });
    });
    await wait(800);
    expect(started).toBe(true);
    expect(a.get().listening).toBe(true);
    expect(await hears()).toBe(true);
  });

  it('two starts at once end with one working microphone', async () => {
    const a = live();
    await act(async () => {
      const first = a.get().start('auto', { skipStop: true });
      const second = a.get().start('auto');
      await Promise.all([first, second]);
    });
    await wait(800);
    expect(a.get().listening).toBe(true);
    expect(await hears()).toBe(true);
  });

  it('never says "listening" over a dead microphone: it takes it back', async () => {
    const a = live();
    await act(async () => {
      await a.get().start('auto', { skipStop: true });
    });
    await wait(300);
    // Something outside (a sound, a system interruption) stopped the recorder.
    audio.allowsRecording = false;
    audio.killRecorders();
    await wait(3200);
    expect(a.get().listening).toBe(true);
    expect(await hears()).toBe(true);
  });

  it('stops listening when the microphone cannot be taken back', async () => {
    const a = live();
    await act(async () => {
      await a.get().start('auto', { skipStop: true });
    });
    await wait(300);
    audio.failStarts = true;
    audio.killRecorders();
    await wait(3500);
    expect(a.get().listening).toBe(false);
  });

  it('stop() during a slow connection is not held back by it', async () => {
    socketDelay = 3000;
    const a = live();
    let started: boolean | null = null;
    await act(async () => {
      void a.get().start('auto', { skipStop: true }).then(value => {
        started = value;
      });
      await new Promise(resolve => setTimeout(resolve, 200));
      const began = Date.now();
      await a.get().stop({ discard: true });
      expect(Date.now() - began).toBeLessThan(1500);
    });
    await wait(100);
    expect(started).toBe(false);
    expect(a.get().listening).toBe(false);
    expect(audio.alive()).toHaveLength(0);
    expect(audio.allowsRecording).toBe(false);
  });
});
