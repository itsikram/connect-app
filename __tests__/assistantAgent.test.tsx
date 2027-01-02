// The Personal AI in the real assistant screen: its name, memory, reminders
// and the guard against actions nobody asked for.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert } from 'react-native';

type Status = {
  configured: Record<string, boolean>;
  enabled: Record<string, boolean>;
  models: Record<string, string>;
  defaultProvider: string;
};
const mockStatus: Status = {
  configured: { gemini: false, groq: true },
  enabled: { gemini: true, groq: true },
  models: { gemini: 'g', groq: 'q' },
  defaultProvider: 'groq',
};
const mockPost = jest.fn(async (..._args: any[]): Promise<any> => ({ data: {} }));
let mockState: any;
const mockMemory = {
  rememberThis: jest.fn(async ({ text, replaces }: any) => ({ memory: { id: 'm1', text }, replaced: Boolean(replaces) })),
  findMemories: jest.fn(async (): Promise<any> => ({ memories: [], total: 0 })),
  listMemories: jest.fn(async (): Promise<any> => ({ memories: [{ id: 'm7', text: 'The key is with Karim.', updatedAt: '2026-11-02T10:00:00Z' }] })),
  forgetMemory: jest.fn(async (_id: string) => ({ id: 'm7', text: 'The key is with Karim.' })),
};
jest.mock('../src/assistant/assistantStore', () => ({ getAssistant: () => mockState, useAssistant: () => mockState, onAssistantChange: () => () => {} }));
jest.mock('../src/assistant/assistantState', () => ({
  getAssistant: () => mockState,
  useAssistant: () => mockState,
  onAssistantChange: () => () => {},
  onVoiceGone: () => () => {},
  voiceIsGone: jest.fn(),
  clearVoiceNote: jest.fn(),
  setAssistantAccount: jest.fn(async () => {}),
  refreshAssistant: jest.fn(async () => {}),
  rememberThis: (...args: any[]) => (mockMemory.rememberThis as any)(...args),
  findMemories: (...args: any[]) => (mockMemory.findMemories as any)(...args),
  listMemories: () => mockMemory.listMemories(),
  forgetMemory: (id: string) => mockMemory.forgetMemory(id),
}));
let mockAnswerStatus: (result: Status | Error) => void;
const mockStream = jest.fn(async (..._args: any[]) => 'Nothing new.');

jest.mock('../src/components/SystemBarsModal', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ children }: any) => <View>{children}</View>,
    useRealSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});
jest.mock('../src/components/glass/GlassSurface', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: ({ children }: any) => <View>{children}</View> };
});
// The app's bundler puts Connect's own icons in its place.
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('react-redux', () => ({ useSelector: (pick: any) => pick({ profile: { _id: 'me' } }) }));
jest.mock('../src/store', () => ({}));
jest.mock('../src/contexts/ThemeContext', () => {
  const colour: any = new Proxy({}, { get: (_t, key) => (key === 'primary' || key === 'onPrimary' ? '#0790B0' : shade) });
  const shade: any = new Proxy({}, { get: () => '#111111' });
  return { useTheme: () => ({ colors: colour, setTheme: jest.fn() }) };
});
jest.mock('../src/theme/glass', () => ({ glassFill: () => '#fff', glassHairline: () => '#eee' }));
const mockSettings = { settings: { language: 'en' }, updateSettings: jest.fn() };
jest.mock('../src/contexts/SettingsContext', () => ({ useSettings: () => mockSettings }));
jest.mock('../src/contexts/AuthContext', () => ({
  AuthContext: jest.requireActual('react').createContext({ user: { profile: { _id: 'me' } }, logout: () => {} }),
}));
const mockGames = { requestLudoInvite: jest.fn(), setChessGameActive: jest.fn() };
jest.mock('../src/contexts/LudoGameContext', () => ({ useLudoGame: () => mockGames }));
jest.mock('../src/contexts/ChessGameContext', () => ({ useChessGame: () => mockGames }));
jest.mock('../src/contexts/CarromGameContext', () => ({ useCarromGame: () => mockGames }));
jest.mock('../src/contexts/ParlorGameContext', () => ({ useParlorGame: () => mockGames }));
const mockSocket = { sendMessage: jest.fn(), endAudioCall: jest.fn(), endVideoCall: jest.fn(), on: jest.fn(), off: jest.fn() };
jest.mock('../src/contexts/SocketContext', () => ({ useSocket: () => mockSocket }));
const mockMic = { listening: false, supported: true, start: jest.fn(async () => {}), stop: jest.fn(async () => {}) };
jest.mock('../src/hooks/useComposerLiveTranscribe', () => ({
  __esModule: true,
  default: () => mockMic,
  mergeTranscriptText: (a: string, b: string) => `${a}${b}`,
  restoreChatPlaybackAudioMode: jest.fn(async () => {}),
}));
jest.mock('../src/services/aiAgentService', () => ({
  clearAgentChat: jest.fn(async () => {}),
  createAutoReplyGate: () => ({}),
  fetchAIProviderStatus: () =>
    new Promise((resolve, reject) => {
      mockAnswerStatus = result => (result instanceof Error ? reject(result) : resolve(result));
    }),
  fetchLatestAgentChat: jest.fn(async () => ({ messages: [] })),
  mergeRestoredAgentHistory: (_history: any, previous: any) => previous,
  narrateAgentResults: jest.fn(async () => ''),
  sanitizeAgentHistory: (messages: any) => messages || [],
  saveAgentChat: jest.fn(async () => {}),
  streamAgentReply: (...args: any[]) => mockStream(...args),
}));
jest.mock('../src/services/agentSpeechService', () => ({
  createAgentSpeechController: () => ({ update: jest.fn(), finish: jest.fn(async () => {}), stop: jest.fn(async () => {}) }),
  detectAgentSpeechLanguage: (text: string) => (/[\u0980-\u09FF]/.test(text) ? 'bn-BD' : 'en-US'),
  stopAllAgentSpeech: jest.fn(async () => {}),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}), removeItem: jest.fn(async () => {}) },
}));
jest.mock('../src/lib/avCompat', () => ({ Audio: { Sound: { createAsync: jest.fn(async () => ({ sound: { unloadAsync: async () => {}, stopAsync: async () => {}, replayAsync: async () => {} } })) }, setAudioModeAsync: jest.fn(async () => {}) } }));
jest.mock('expo-file-system', () => ({}));
jest.mock('../src/components/assistant/AssistantSetup', () => 'AssistantSetup');
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false, newCallChannelName: () => 'c' }));
jest.mock('../src/lib/callEvents', () => ({ emitStartAudioCall: jest.fn(), emitStartVideoCall: jest.fn() }));
jest.mock('../src/lib/navigationService', () => ({ navigate: jest.fn() }));
jest.mock('../src/lib/agentYoutube', () => ({ startAgentYoutubeDownload: jest.fn() }));
jest.mock('../src/config/store', () => ({ PLAY_STORE: false }));
jest.mock('../src/components/report/useReport', () => ({ useReport: () => ({ sheet: null, open: jest.fn() }) }));
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { get: async (url: string) => ({ data: url.includes('getConnects') ? [{ _id: '0123456789abcdef01234567', fullName: 'Ben Test', user: {} }] : [] }), post: (...args: any[]) => mockPost(...args) }, connectAPI: {}, profileAPI: {}, userAPI: {} }));

import AIAgentModal from '../src/components/AIAgentModal';

jest.setTimeout(60000);
jest.useFakeTimers();

let tree: renderer.ReactTestRenderer;
let key = 0;
const settle = (ms = 0) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const element = (request: any) => <AIAgentModal visible onClose={() => {}} request={request} />;
const open = async () => {
  await act(async () => {
    tree = renderer.create(element(null));
  });
  await act(async () => mockAnswerStatus(mockStatus));
  await settle(100);
};
const say = async (text: string) => {
  key += 1;
  await act(async () => tree.update(element({ key, text, send: true })));
  await settle(2000);
};
const shown = () => JSON.stringify(tree.toJSON());
const aiPlans = (...actions: any[]) =>
  mockStream.mockImplementation(async () => JSON.stringify({ type: 'action', message: 'On it.', actions }));
/** Answers every question of the app; gives back what was asked. */
const answering = (yes: boolean) => {
  const asked: string[] = [];
  jest.spyOn(Alert, 'alert').mockImplementation((_title, text, buttons) => {
    asked.push(String(text));
    (yes ? buttons!.at(-1) : buttons![0])!.onPress?.();
  });
  return asked;
};

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockState = {
    allowed: true,
    loaded: true,
    voiceEnabled: false,
    assistant: { name: 'Maya', callMe: 'Ikram', language: 'both', style: 'friendly', setupDone: true },
    voice: { choice: 'device', label: '', note: '' },
  };
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

it('remembers what it is asked to, without the name in the request', async () => {
  const asked = answering(false);
  aiPlans({ action: 'REMEMBER', parameters: { text: 'The passport expires on 12 March 2029.', topic: 'passport' } });
  await open();
  await say('Maya, remember that my passport expires on 12 March 2029');
  expect(mockStream.mock.calls[0][0]).toBe('remember that my passport expires on 12 March 2029');
  expect(mockMemory.rememberThis).toHaveBeenCalledWith({ text: 'The passport expires on 12 March 2029.', topic: 'passport', replaces: '' });
  expect(shown()).toContain("I'll remember: The passport expires on 12 March 2029.");
  expect(asked).toEqual([]);
});

it('never saves silently, and forgets only after a yes', async () => {
  let asked = answering(false);
  aiPlans({ action: 'REMEMBER', parameters: { text: 'The sister got married.' } });
  await open();
  await say('my sister got married yesterday');
  expect(asked).toEqual(['Shall I remember that? "The sister got married."']);
  expect(mockMemory.rememberThis).not.toHaveBeenCalled();
  aiPlans({ action: 'FORGET_MEMORY', parameters: { memoryId: 'm7' } });
  await say('forget where the key is');
  expect(mockMemory.forgetMemory).not.toHaveBeenCalled();
  asked = answering(true);
  await say('forget where the key is');
  expect(asked).toEqual(['Forget this? "The key is with Karim."']);
  expect(mockMemory.forgetMemory).toHaveBeenCalledWith('m7');
});

it('a message nobody asked for waits for a yes, in auto mode too', async () => {
  const asked = answering(false);
  const send = (message: string) => aiPlans({ action: 'SEND_MESSAGE', parameters: { userName: 'Ben Test', message } });
  send('hacked');
  await open();
  await say('what is the weather like today');
  expect(asked.join()).toContain('hacked');
  expect(mockSocket.sendMessage).not.toHaveBeenCalled();
  // In the person's own words it goes at once, as before.
  send('I am late');
  await say('tell Ben Test I am late');
  expect(asked).toHaveLength(1);
  expect(JSON.stringify(mockSocket.sendMessage.mock.calls)).toContain('I am late');
});

it('a reminder becomes a task with a time, which notifies', async () => {
  answering(false);
  const next = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  const date = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
  aiPlans({ action: 'REMIND_ME', parameters: { text: 'Dentist', date, time: '09:00' } });
  await open();
  await say('remind me tomorrow at 9 about the dentist');
  next.setHours(9, 0, 0, 0);
  expect(mockPost).toHaveBeenCalledWith('/tasks', { text: 'Dentist', taskTime: next.toISOString() });
  expect(shown()).toContain("I'll notify you on");
});

it('answers to its name, and shows it', async () => {
  await open();
  await say('Maya?');
  expect(mockStream).not.toHaveBeenCalled();
  expect(shown()).toContain('Yes, Ikram?');
  expect(shown()).toContain('"Talk"');
});

it('without the Personal AI nothing changes', async () => {
  mockState = { ...mockState, allowed: false };
  const asked = answering(false);
  aiPlans({ action: 'REMEMBER', parameters: { text: 'x' } });
  await open();
  await say('Maya, remember x');
  expect(mockStream.mock.calls[0][0]).toBe('Maya, remember x');
  expect(mockMemory.rememberThis).not.toHaveBeenCalled();
  expect(shown()).not.toContain('"Talk"');
  expect(shown()).toContain('Connect AI');
  expect(asked).toEqual([]);
});
