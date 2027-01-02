/// <reference types="jest" />
// The Personal AI's voice from the server, with the phone voice behind it.
const mockPhone: Array<{ text: string; options: any }> = [];
jest.mock('expo-speech', () => ({
  speak: jest.fn((text: string, options: any) => mockPhone.push({ text, options })),
  stop: jest.fn(async () => mockPhone.splice(0).forEach(item => item.options.onStopped?.())),
  getAvailableVoicesAsync: jest.fn(async () => []),
}));
let mockCallBusy = false;
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => mockCallBusy }));
const mockPost = jest.fn();
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { post: (...args: any[]) => mockPost(...args), get: jest.fn(async () => ({ data: {} })) } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }));
const mockFiles = new Set<string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: '/cache' },
  File: class {
    uri: string;
    constructor(folder: string, name: string) { this.uri = `${folder}/${name}`; }
    write() { mockFiles.add(this.uri); }
    delete() { mockFiles.delete(this.uri); }
  },
}));
const mockSounds: Array<{ status: (status: any) => void; unload: jest.Mock }> = [];
const mockQuieten = jest.fn();
const mockRestore = jest.fn();
let mockStartsAtOnce = true;
jest.mock('../src/lib/avCompat', () => ({
  quietenVideos: () => mockQuieten(),
  restoreVideos: () => mockRestore(),
  Audio: {
    Sound: {
      createAsync: async (_source: any, _status: any, onStatus: any) => {
        let listener = onStatus;
        const unload = jest.fn(async () => {});
        mockSounds.push({ status: value => listener?.(value), unload });
        if (mockStartsAtOnce) listener({ isPlaying: true });
        return { sound: { unloadAsync: unload, setOnPlaybackStatusUpdate: (next: any) => { listener = next; } } };
      },
    },
  },
}));
let mockState: any;
const mockGone = new Set<() => void>();
jest.mock('../src/assistant/assistantStore', () => ({ getAssistant: () => mockState }));
jest.mock('../src/assistant/assistantState', () => ({
  getAssistant: () => mockState,
  onAssistantChange: (listener: () => void) => { (globalThis as any).mockChanged = listener; return () => {}; },
  onVoiceGone: (listener: () => void) => { mockGone.add(listener); return () => mockGone.delete(listener); },
  voiceIsGone: jest.fn(() => { mockState = { ...mockState, voice: { choice: 'device', label: '' } }; }),
}));

import { createAgentSpeechController, stopAllAgentSpeech } from '../src/services/agentSpeechService';
import { isAgentSpeaking, resetAgentEcho } from '../src/services/agentEcho';
import { judgeLevels, loudnessOf } from '../src/assistant/voiceRecorder';

jest.mock('../src/hooks/useComposerLiveTranscribe', () => ({}));
jest.mock('expo-audio', () => ({ RecordingPresets: { HIGH_QUALITY: { ios: {}, android: {} } } }));

const flush = async () => { for (let i = 0; i < 60; i += 1) await Promise.resolve(); };
const asked = () => mockPost.mock.calls.map(([, body]) => body.text);
const phoneSaid = () => mockPhone.map(({ text }) => text);
const endSound = async () => { mockSounds.at(-1)!.status({ didJustFinish: true }); await flush(); };
const refuse = (code: string) => Promise.reject({ response: { data: new TextEncoder().encode(JSON.stringify({ code })).buffer } });
const changeVoice = (choice: string) => {
  mockState = { ...mockState, voice: { choice, label: 'My voice' } };
  (globalThis as any).mockChanged();
};

beforeEach(() => {
  jest.useFakeTimers();
  resetAgentEcho();
  mockPhone.splice(0);
  mockSounds.splice(0);
  mockFiles.clear();
  mockCallBusy = false;
  mockStartsAtOnce = true;
  mockQuieten.mockClear();
  mockRestore.mockClear();
  mockPost.mockReset().mockImplementation(async () => ({ data: new ArrayBuffer(8) }));
  mockState = { allowed: true, voiceEnabled: true, voice: { choice: 'x', label: '' } };
  changeVoice('mine'); // also ends a pause after a failure in the test before
});
afterEach(async () => {
  await stopAllAgentSpeech();
  jest.useRealTimers();
});

test('speaks sentence by sentence, with the next one ready, and leaves no file behind', async () => {
  const speaker = createAgentSpeechController('en-US');
  speaker.update('One is done. Two is next. Three is la');
  await flush();
  expect(asked()).toEqual(['One is done.', 'Two is next.']);
  expect(isAgentSpeaking()).toBe(true);
  expect(mockQuieten).toHaveBeenCalled();
  await endSound();
  expect(mockSounds).toHaveLength(2);
  speaker.update('One is done. Two is next. Three is last');
  const finished = speaker.finish();
  await endSound();
  await endSound();
  expect(asked()).toEqual(['One is done.', 'Two is next.', 'Three is last']);
  jest.advanceTimersByTime(100);
  await finished;
  expect([isAgentSpeaking(), mockPhone.length, mockFiles.size]).toEqual([false, 0, 0]);
  expect(mockRestore).toHaveBeenCalled();
});

test('a failure: the phone says that sentence and the rest, each once', async () => {
  mockPost.mockImplementation((_url: string, { text }: any) => (text.startsWith('Two') ? refuse('day_limit') : Promise.resolve({ data: new ArrayBuffer(8) })));
  const speaker = createAgentSpeechController('en-US');
  speaker.update('One is done. Two is next. Three is last.');
  void speaker.finish();
  await flush();
  await endSound();
  expect(mockSounds).toHaveLength(1);
  // The phone voice gets what is left.
  expect(phoneSaid().join(' ')).toBe('Two is next.');
  mockPhone.shift()!.options.onDone();
  await flush();
  expect(phoneSaid()).toEqual(['Three is last.']);
  // The sentence after it was on its way already; it is not played.
  expect(asked()).toEqual(['One is done.', 'Two is next.', 'Three is last.']);
  expect(mockFiles.size).toBe(0);
});

test('no sound within 2.5 seconds: the phone takes over, and nothing is said twice', async () => {
  let arrive: (value: any) => void = () => {};
  mockPost.mockImplementation(() => new Promise(resolve => { arrive = resolve; }));
  const speaker = createAgentSpeechController('en-US');
  speaker.update('Slow today. ');
  await flush();
  jest.advanceTimersByTime(2600);
  await flush();
  expect(phoneSaid()).toEqual(['Slow today.']);
  arrive({ data: new ArrayBuffer(8) });
  await flush();
  expect([mockSounds.length, mockFiles.size]).toEqual([0, 0]);

  // Sound that started and then broke off is not repeated.
  mockPhone.splice(0);
  changeVoice('ready:abc');
  mockPost.mockImplementation(async () => ({ data: new ArrayBuffer(8) }));
  const second = createAgentSpeechController('en-US');
  second.update('Breaks off. ');
  await flush();
  mockSounds.at(-1)!.status({ error: 'gone' });
  await flush();
  expect(phoneSaid()).toEqual([]);
});

test('a voice taken back while it speaks: this sentence ends, the next is the phone', async () => {
  const speaker = createAgentSpeechController('en-US');
  speaker.update('One is done. Two is next. ');
  await flush();
  mockState = { ...mockState, voice: { choice: 'device', label: '' } };
  mockGone.forEach(listener => listener());
  await flush();
  expect(phoneSaid()).toEqual([]);
  await endSound();
  expect(mockSounds).toHaveLength(1);
  expect(phoneSaid()).toEqual(['Two is next.']);
  expect(mockFiles.size).toBe(0);
});

test('Stop and a call end it at once, and nothing follows', async () => {
  const speaker = createAgentSpeechController('en-US');
  speaker.update('One is done. Two is next. ');
  await flush();
  await speaker.stop();
  await flush();
  expect(mockSounds[0].unload).toHaveBeenCalled();
  expect([isAgentSpeaking(), mockPhone.length, mockSounds.length, mockFiles.size]).toEqual([false, 0, 1, 0]);
  mockCallBusy = true;
  const other = createAgentSpeechController('en-US');
  other.update('Not during a call. ');
  await flush();
  expect([mockPhone.length, mockSounds.length]).toEqual([0, 1]);
});

test('with the phone voice, or without the Personal AI, nothing is asked of the server', async () => {
  for (const state of [{ voice: { choice: 'device', label: '' } }, { allowed: false }, { voiceEnabled: false }]) {
    mockState = { allowed: true, voiceEnabled: true, voice: { choice: 'mine', label: '' }, ...state };
    const speaker = createAgentSpeechController('en-US');
    speaker.update('Hello there. ');
    await flush();
    await speaker.stop();
  }
  expect(mockPost).not.toHaveBeenCalled();
});

test('a very long sentence is cut where the server takes it', async () => {
  const speaker = createAgentSpeechController('en-US');
  speaker.update(`${'word '.repeat(100)}end.`);
  void speaker.finish();
  await flush();
  for (let i = 0; i < 4; i += 1) if (mockSounds.length) await endSound();
  expect(asked().every((text: string) => text.length <= 280)).toBe(true);
  expect(asked().join(' ')).toBe(`${'word '.repeat(100)}end.`);
});

test('too quiet and too noisy are noticed', () => {
  const moments = (room: number, voice: number) => Array.from({ length: 60 }, (_, i) => (i % 3 ? voice : room));
  expect([judgeLevels(moments(0.002, 0.08)), judgeLevels(moments(0.001, 0.006)), judgeLevels(moments(0.05, 0.1))]).toEqual(['', 'quiet', 'noisy']);
  expect([loudnessOf(0), Math.round(loudnessOf(-20) * 100), loudnessOf(NaN)]).toEqual([1, 10, 0]);
});
