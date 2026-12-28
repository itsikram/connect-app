// Calls between two people on the real AudioCall and VideoCall overlays: a
// fake socket plays the server, a fake call page (AgoraWebEngine) records what
// the app joins. Covers the ways a call used to get stuck or lost.
import React from 'react';
import { AppState, DeviceEventEmitter, Keyboard, Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockHandlers: Record<string, Set<(data?: any) => void>> = {};
const mockSent: { event: string; data: any }[] = [];
const mockEngine: { audio: any[]; video: any[]; onEvent: Record<string, any> } = { audio: [], video: [], onEvent: {} };
const mockRinging = { channel: null as string | null };
const mockServer = { state: 'ringing', micDelay: 0, stopDelay: 0 };
const mockLink = { up: true, tell: new Set<() => void>() };

jest.mock('../src/contexts/SocketContext', () => {
  const socket = {
    emit: (event: string, data: any) => { mockSent.push({ event, data }); },
    on: (event: string, fn: any) => { (mockHandlers[event] ||= new Set()).add(fn); },
    off: (event: string, fn: any) => { mockHandlers[event]?.delete(fn); },
  };
  const { useEffect, useState } = require('react');
  return {
    useSocket: () => {
      const [isConnected, setIsConnected] = useState(mockLink.up);
      useEffect(() => {
        const tell = () => setIsConnected(mockLink.up);
        mockLink.tell.add(tell);
        return () => { mockLink.tell.delete(tell); };
      }, []);
      return { ...socket, isConnected };
    },
  };
});
jest.mock('../src/contexts/CallMinimizeContext', () => {
  const value = { minimizeCall: () => {}, endMinimizedCall: () => {}, updateMinimizedCall: () => {} };
  return { useCallMinimize: () => value };
});
jest.mock('../src/components/AgoraWebEngine', () => {
  const ReactActual = require('react');
  return {
    __esModule: true,
    default: ReactActual.forwardRef((props: any, ref: any) => {
      const kind = props.isAudio ? 'audio' : 'video';
      mockEngine.onEvent[kind] = props.onEvent;
      ReactActual.useImperativeHandle(ref, () => ({
        join: (options: any) => mockEngine[kind].push({ do: 'join', channel: options.channelName, early: !!options.early }),
        leave: () => mockEngine[kind].push({ do: 'leave' }),
        preview: () => {}, send: () => {}, muteAudio: () => {}, muteVideo: () => {},
        enableAudio: () => {}, resumeAudio: () => {}, renewToken: () => {},
      }));
      return null;
    }),
  };
});
jest.mock('../src/lib/incomingCallAlerts', () => ({
  startIncomingCallAlert: async (call: any) => { mockRinging.channel = call.channelName; },
  stopIncomingCallAlert: async () => {
    mockRinging.channel = null;
    if (mockServer.stopDelay) await new Promise((r) => setTimeout(r, mockServer.stopDelay));
  },
}));
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { post: async (url: string) => (url.includes('/call/state') ? { data: { state: mockServer.state } } : { data: {} }) },
}));
jest.mock('../src/lib/agoraJoin', () => ({
  prefetchAgoraJoin: async (channelName: string, uid: number) => ({ appId: 'a', token: 't', channelName, uid }),
  clearAgoraJoinPrefetch: () => {},
  fetchAgoraToken: async () => ({ token: 't' }),
}));
jest.mock('../src/lib/callMicrophonePermission', () => ({
  ensureCallMicrophonePermission: async () => {
    if (mockServer.micDelay) await new Promise((r) => setTimeout(r, mockServer.micDelay));
    return true;
  },
  showCallMicrophonePermissionAlert: () => {},
}));
jest.mock('../src/lib/avCompat', () => ({
  Audio: {
    requestPermissionsAsync: async () => {
      if (mockServer.micDelay) await new Promise((r) => setTimeout(r, mockServer.micDelay));
      return { granted: true };
    },
    getPermissionsAsync: async () => ({ granted: true }),
  },
}));
jest.mock('expo-camera', () => ({
  Camera: {
    requestCameraPermissionsAsync: async () => ({ granted: true }),
    getCameraPermissionsAsync: async () => ({ granted: true }),
  },
}));
jest.mock('../src/lib/callRingback', () => ({ startRingback: async () => {}, stopRingback: async () => {} }));
jest.mock('../src/lib/callRingtone', () => ({ configureInCallAudio: async () => {}, CALL_RING_DURATION_MS: 60000 }));
jest.mock('../src/lib/ongoingCall', () => ({ startOngoingCallService: () => {}, stopOngoingCallService: () => {} }));
jest.mock('../src/lib/lockScreenCall', () => ({ setLockScreenCallActive: () => {} }));
jest.mock('../src/lib/pendingIncomingCall', () => ({ clearPendingIncomingCall: async () => {} }));
jest.mock('../src/lib/screenShare', () => ({ consumeExpectedScreenShareCall: () => false }));
jest.mock('../src/hooks/useCallScreenShare', () => ({
  __esModule: true,
  default: () => ({ onEngineEvent: () => {}, remoteScreenOn: false, sharing: false, starting: false, supported: false }),
}));
jest.mock('../src/hooks/useCallRecording', () => ({ useCallRecording: () => ({}) }));
jest.mock('../src/components/call/CallRecordingUi', () => ({
  CallRecordButton: () => null, CallRecordingBadge: () => null, CallRecordingNotice: () => null, CallRecordingPrompt: () => null,
}));
jest.mock('../src/components/CallTranscript', () => ({ __esModule: true, default: () => null, useCallCaptions: () => ({}) }));
jest.mock('../src/components/call/ScreenShareUi', () => ({ ScreenShareBanner: () => null, openScreenShareMenu: () => {} }));
jest.mock('../src/components/call/NativeRemoteVideo', () => ({
  __esModule: true, default: () => null, useNativeRemoteVideo: () => ({}),
}));
jest.mock('../src/lib/nativeCallEngine', () => ({
  REMOTE_VIDEO_FAILED: 'failed', canShowRemoteVideoNatively: () => false, discardPreparedNativeRemoteVideo: () => {},
  prepareNativeRemoteVideo: () => {}, resetNativeRemoteVideo: () => {}, startNativeRemoteVideo: () => false, stopNativeRemoteVideo: () => {},
}));
jest.mock('../src/components/SystemBarsModal', () => ({
  __esModule: true, default: ({ visible, children }: any) => (visible ? children : null),
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/call/CallUi', () => {
  const real = jest.requireActual('../src/lib/callEndedLabel');
  return {
    ...real,
    CallAvatar: () => null, CallBackdrop: () => null, CallControl: () => null,
    CallControlBar: () => null, CALL_COLORS: {}, ENDED_SCREEN_MS: 1800, formatCallDuration: () => '0:00',
    CallHeader: 'CallHeader', IncomingCallActions: 'IncomingCallActions',
  };
});

import AudioCall from '../src/components/AudioCall';
import VideoCall from '../src/components/VideoCall';
import { setActiveCallKind } from '../src/lib/callSession';
import { CALL_EVENTS, emitIncomingCallFromPush } from '../src/lib/callEvents';

const ME = 'me000000000000000000000a';
const PEER = 'peer0000000000000000000b';
let tree: renderer.ReactTestRenderer;
let channels = 0;
const newChannel = () => `${PEER}-${ME}-${(channels += 1)}`;
const deliver = (event: string, data?: any) =>
  act(async () => { [...(mockHandlers[event] || [])].forEach((fn) => fn(data)); });
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const sent = (event: string) => mockSent.filter((m) => m.event === event).map((m) => m.data);
const header = () => tree.root.findAll((n) => (n.type as any) === 'CallHeader')[0]?.props;
const actions = () => tree.root.findAll((n) => (n.type as any) === 'IncomingCallActions')[0]?.props;
const ring = async (kind: string, channelName: string, extra = {}) => {
  await deliver(`incoming-${kind}-call`, { from: PEER, channelName, isAudio: kind === 'audio', callerName: 'Peer', ...extra });
  await wait(20);
};
const place = async (kind: string, channelName: string) => {
  await act(async () => {
    DeviceEventEmitter.emit(kind === 'audio' ? CALL_EVENTS.START_AUDIO : CALL_EVENTS.START_VIDEO, {
      to: PEER, channelName, calleeName: 'Peer',
    });
  });
  await wait(20);
};
const joined = (kind: 'audio' | 'video') =>
  mockEngine[kind].filter((step) => step.do === 'join' && !step.early).map((step) => step.channel);

jest.setTimeout(60000);

beforeEach(async () => {
  jest.useFakeTimers();
  Object.keys(mockHandlers).forEach((key) => mockHandlers[key].clear());
  mockSent.length = 0;
  mockEngine.audio.length = 0;
  mockEngine.video.length = 0;
  mockRinging.channel = null;
  Object.assign(mockServer, { state: 'ringing', micDelay: 0, stopDelay: 0 });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  await act(async () => { tree = renderer.create(<><AudioCall myId={ME} /><VideoCall myId={ME} /></>); });
});
afterEach(async () => {
  await wait(5000);
  await act(async () => { tree.unmount(); setActiveCallKind(null); });
  jest.useRealTimers();
});

describe.each(['audio', 'video'] as const)('%s call', (kind) => {
  const isAudio = kind === 'audio';
  const other = isAudio ? 'video' : 'audio';
  const accept = async (channelName: string) => {
    await act(async () => { actions().onAccept(); });
    await deliver('call-accepted', { channelName, isAudio });
    await wait(400);
  };

  test('rings, is answered and joins the media channel', async () => {
    const channel = newChannel();
    await ring(kind, channel);
    expect(mockRinging.channel).toBe(channel);
    await accept(channel);
    expect(joined(kind)).toEqual([channel]);
    expect(mockRinging.channel).toBe(null);
  });

  test('an outgoing call nobody ends closes with "No answer"', async () => {
    const channel = newChannel();
    await place(kind, channel);
    await wait(61 * 1000);
    expect(header()?.status).toBe('Calling...');
    await wait(8 * 1000);
    expect(header()?.status).toBe('No answer');
    expect(sent(`${kind}-call-cancel`)).toEqual([{ to: PEER, channelName: channel }]);
    await wait(3000);
    expect(header()).toBeUndefined();
  });

  test('an incoming call nobody ends closes by itself', async () => {
    await ring(kind, newChannel());
    await wait(69 * 1000);
    expect(header()).toBeUndefined();
    expect(mockRinging.channel).toBe(null);
  });

  test('answered, but the other person never arrives: it closes for both', async () => {
    const channel = newChannel();
    await ring(kind, channel);
    await accept(channel);
    expect(header()?.status).toBe('Connecting…');
    await wait(46 * 1000);
    expect(sent(`${kind}-call-end`)).toEqual([{ to: PEER, channelName: channel }]);
    await wait(3000);
    expect(header()).toBeUndefined();
  });

  test('a connected call is not closed by the time limits', async () => {
    const channel = newChannel();
    await ring(kind, channel);
    await accept(channel);
    await act(async () => { mockEngine.onEvent[kind]({ type: 'joined' }); mockEngine.onEvent[kind]({ type: 'user-joined' }); });
    await wait(180 * 1000);
    expect(header()?.status).toBe('0:00');
    expect(sent(`${kind}-call-end`)).toEqual([]);
  });

  test('the caller hung up while this phone was offline', async () => {
    await ring(kind, newChannel());
    mockServer.state = 'finished';
    await deliver('connect');
    await wait(50);
    expect(header()).toBeUndefined();
    expect(mockRinging.channel).toBe(null);
  });

  test('answered elsewhere while the app that this call started is still connecting', async () => {
    const setLink = (up: boolean) => act(async () => { mockLink.up = up; mockLink.tell.forEach((tell) => tell()); });
    await setLink(false);
    try {
      await act(async () => { emitIncomingCallFromPush({ from: PEER, channelName: newChannel(), isAudio }); });
      await wait(100);
      expect(mockRinging.channel).not.toBe(null);
      mockServer.state = 'accepted';
      await setLink(true);
      await wait(100);
      expect(header()).toBeUndefined();
      expect(mockRinging.channel).toBe(null);
    } finally {
      await setLink(true);
    }
  });

  test('they answered while this phone was offline: the call connects', async () => {
    const channel = newChannel();
    await place(kind, channel);
    mockServer.state = 'accepted';
    await deliver('connect');
    await wait(500);
    expect(joined(kind)).toEqual([channel]);
  });

  test('a push for a call that is already over does not keep ringing', async () => {
    mockServer.state = 'finished';
    await act(async () => { emitIncomingCallFromPush({ from: PEER, channelName: newChannel(), isAudio }); });
    await wait(100);
    expect(header()).toBeUndefined();
    expect(mockRinging.channel).toBe(null);
  });

  test('two people calling each other: not busy, and answered when the server rings it', async () => {
    const mine = newChannel();
    const theirs = newChannel();
    await place(kind, mine);
    await ring(kind, theirs);
    expect(sent(`${kind}-call-reject`)).toEqual([]);
    await deliver(`${kind}-call-cancelled`, { channelName: mine, reason: 'crossed' });
    await wait(700);
    await ring(kind, theirs, { crossed: true });
    await wait(500);
    expect(sent('answer-call')).toEqual([{ to: PEER, channelName: theirs, isAudio }]);
  });

  test('the same with one voice and one video call: theirs rings', async () => {
    const mine = newChannel();
    const theirs = newChannel();
    await place(kind, mine);
    await ring(other, theirs);
    expect(sent(`${other}-call-reject`)).toEqual([]);
    await deliver(`${kind}-call-cancelled`, { channelName: mine, reason: 'crossed' });
    await wait(700);
    await ring(other, theirs);
    await wait(100);
    expect(mockRinging.channel).toBe(theirs);
    expect(sent('answer-call')).toEqual([]);
  });

  test('somebody else calling meanwhile still hears busy', async () => {
    await place(kind, newChannel());
    await ring(kind, 'third-channel', { from: 'third0000000000000000c' });
    expect(sent(`${kind}-call-reject`)).toEqual([{ to: 'third0000000000000000c', channelName: 'third-channel', reason: 'busy' }]);
  });

  test('a call that comes in while the last one closes slowly still rings', async () => {
    const first = newChannel();
    await ring(kind, first);
    mockServer.stopDelay = 2500;
    await deliver(`${kind}-call-cancelled`, { channelName: first });
    const second = newChannel();
    await ring(kind, second);
    await wait(6000);
    expect(mockRinging.channel).toBe(second);
  });

  test('hung up while Android asks for the microphone: the old call is not joined', async () => {
    mockServer.micDelay = 1500;
    const channel = newChannel();
    await ring(kind, channel);
    await act(async () => { actions().onAccept(); });
    await deliver('call-accepted', { channelName: channel, isAudio });
    await deliver(`${kind}-call-ended`, { channelName: channel });
    await wait(4000);
    expect(joined(kind)).toEqual([]);
    expect(header()).toBeUndefined();
  });

  test('the microphone goes off at once when a call ends, however slow the rest is', async () => {
    const channel = newChannel();
    await ring(kind, channel);
    await accept(channel);
    expect(joined(kind)).toEqual([channel]);
    mockServer.stopDelay = 2500; // a locked phone: the ringing takes its time to stop
    await deliver(`${kind}-call-ended`, { channelName: channel });
    expect(mockEngine[kind][mockEngine[kind].length - 1]).toEqual({ do: 'leave' });
  });

  test('answered on another device after I pressed Accept: it says so', async () => {
    const channel = newChannel();
    await ring(kind, channel);
    await act(async () => { actions().onAccept(); });
    await deliver(`${kind}-call-cancelled`, { channelName: channel, reason: 'answered_elsewhere' });
    await wait(20);
    expect(header()?.status).toBe('Answered on another device');
  });

  test('"Call ignored" only when they really leave, and "Call seen" when they come back', async () => {
    const listeners: any[] = [];
    const real = AppState.addEventListener;
    (AppState as any).addEventListener = (_event: string, fn: any) => { listeners.push(fn); return { remove: () => {} }; };
    const was = AppState.currentState;
    (AppState as any).currentState = 'active';
    try {
      await act(async () => { tree.unmount(); });
      await act(async () => { tree = renderer.create(<><AudioCall myId={ME} /><VideoCall myId={ME} /></>); });
      const go = (state: string) => act(async () => { listeners.forEach((fn) => fn(state)); });
      const statuses = () => sent('update-call-status').map((s) => s.status).filter((s) => s !== 'Ringing...');
      await ring(kind, newChannel());
      expect(statuses()).toEqual(['Call seen']);
      // The app is still starting for this call: it leaves the screen for a moment.
      await go('background');
      await go('active');
      expect(statuses()).toEqual(['Call seen']);
      await wait(3000);
      await go('background');
      expect(statuses()).toEqual(['Call seen', 'Call ignored']);
      await go('active');
      expect(statuses()).toEqual(['Call seen', 'Call ignored', 'Call seen']);
      await deliver(`${kind}-call-cancelled`, { channelName: sent('update-call-status')[0]?.channelName });
    } finally {
      (AppState as any).addEventListener = real;
      (AppState as any).currentState = was;
    }
  });

  test('a status that belongs to an earlier call is not shown', async () => {
    await place(kind, newChannel());
    await deliver('updated-call-status', { from: PEER, status: 'Call ignored', channelName: 'earlier' });
    expect(header()?.status).toBe('Calling...');
    await deliver('updated-call-status', { from: PEER, status: 'Ringing...' });
    expect(header()?.status).toBe('Ringing...');
  });
});

// On Android the video call is drawn over the page, in the same window: an open
// keyboard stayed on top of Accept and Decline.
test('a video call closes the keyboard on Android, when it rings and when I call', async () => {
  const was = Platform.OS;
  (Platform as any).OS = 'android';
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  try {
    const channel = newChannel();
    await ring('video', channel);
    expect(actions()).toBeTruthy();
    expect(dismiss).toHaveBeenCalledTimes(1);
    await deliver('video-call-cancelled', { channelName: channel });
    await wait(3000);
    const before = dismiss.mock.calls.length;
    await place('video', newChannel());
    expect(dismiss.mock.calls.length).toBe(before + 1);
  } finally {
    dismiss.mockRestore();
    (Platform as any).OS = was;
  }
});
