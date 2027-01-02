// What the real assistant screen does with a tap on a home screen widget.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { TextInput } from 'react-native';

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
let mockAnswerStatus: (result: Status | Error) => void;
const mockStream = jest.fn(async (..._args: any[]) => 'Nothing new.');
const mockRun = jest.fn(async () => {});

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
jest.mock('../src/services/agentActionCatalog', () => ({
  ...jest.requireActual('../src/services/agentActionCatalog'),
  executeAgentActions: jest.fn(async (actions?: any[]) => {
    if (actions?.length) await mockRun();
    return [];
  }),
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
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { get: jest.fn(async () => ({ data: [] })) }, connectAPI: {}, profileAPI: {}, userAPI: {} }));

import AIAgentModal from '../src/components/AIAgentModal';
import { assistantRequestFor, type AssistantRequest } from '../src/lib/assistantWidget';

jest.setTimeout(60000);
jest.useFakeTimers();

let tree: renderer.ReactTestRenderer;
let key = 0;
const settle = (ms = 0) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const element = (visible: boolean, request: AssistantRequest | null) => (
  <AIAgentModal visible={visible} onClose={() => {}} request={request} />
);
const open = async (request: AssistantRequest | null) => {
  await act(async () => {
    tree = renderer.create(element(true, request));
  });
  await settle();
};
const update = async (visible: boolean, request: AssistantRequest | null) => {
  await act(async () => tree.update(element(visible, request)));
  await settle();
};
const answerStatus = async (result: Status | Error = mockStatus) => {
  await act(async () => mockAnswerStatus(result));
  await settle();
};
const tap = (launch: 'ask' | 'message' | 'call' | 'updates' | 'tasks', bangla = false): AssistantRequest => ({
  key: ++key,
  ...assistantRequestFor(launch, bangla),
});
const field = () => tree.root.findByType(TextInput).props.value;
const focus = () => tree.root.findByType(TextInput).instance.focus;

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.clearAllMocks();
});

it('puts the start of the sentence in the field and sends nothing', async () => {
  await open(tap('message'));
  expect(field()).toBe('Send a message to ');
  await answerStatus();
  await settle(1000);
  expect(field()).toBe('Send a message to ');
  expect(mockStream).not.toHaveBeenCalled();
  expect(mockRun).not.toHaveBeenCalled();
});

it('only starts a call sentence, in Bangla too', async () => {
  await open(tap('call', true));
  await answerStatus();
  await settle(1000);
  expect(field()).toBe('কল করো: ');
  expect(mockStream).not.toHaveBeenCalled();
  expect(mockRun).not.toHaveBeenCalled();
});

it('shows the keyboard with an empty field for "Ask"', async () => {
  await open(tap('ask'));
  expect(focus()).not.toHaveBeenCalled();
  await settle(1000);
  expect(field()).toBe('');
  expect(focus()).toHaveBeenCalledTimes(1);
  expect(mockStream).not.toHaveBeenCalled();
});

it.each(['updates', 'tasks'] as const)('asks "%s" once, and only when it knows who can answer', async launch => {
  const request = tap(launch);
  await open(request);
  await settle(1000);
  const asked = () => mockStream.mock.calls.length + mockRun.mock.calls.length;
  expect(asked()).toBe(0);
  await answerStatus();
  await settle(1000);
  expect(asked()).toBe(1);
  // The provider that works, not the guess from before.
  mockStream.mock.calls.forEach(call => expect(call[5].provider).toBe('groq'));
  expect(JSON.stringify(tree.toJSON())).toContain(request.text);
  // Drawn again, closed, opened again: still once.
  await update(true, request);
  await update(false, request);
  await update(true, request);
  await answerStatus();
  await settle(1000);
  expect(asked()).toBe(1);
});

it('still asks when the providers could not be loaded', async () => {
  await open(tap('tasks'));
  await answerStatus(new Error('offline'));
  await settle(1000);
  expect(mockStream.mock.calls.length + mockRun.mock.calls.length).toBe(1);
});

it('drops a question when the assistant is closed before it was asked', async () => {
  const request = tap('updates');
  await open(request);
  await update(false, request);
  await update(true, request);
  await answerStatus();
  await settle(1000);
  expect(mockStream).not.toHaveBeenCalled();
  expect(mockRun).not.toHaveBeenCalled();
});

it('takes a second tap while it is open', async () => {
  await open(tap('message'));
  await update(true, tap('call'));
  expect(field()).toBe('Call ');
});
