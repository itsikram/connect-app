import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  AppState,
  DeviceEventEmitter,
  NativeModules,
  Platform,
} from 'react-native';
import { Audio } from '../lib/avCompat';
import { useSelector } from 'react-redux';
import { useSocket } from '../contexts/SocketContext';
import { RootState } from '../store';
import api from '../lib/api';
import { hashProfileUid } from '../lib/agoraUid';
import { configureLiveVoiceAudio } from '../lib/callRingtone';
import { startOngoingCallService } from '../lib/ongoingCall';
import {
  clearActiveCallKind,
  getActiveCallKind,
  isCallBusy,
  setActiveCallKind,
} from '../lib/callSession';
import {
  LIVE_VOICE_EVENTS,
  LiveVoiceStartDetail,
  LiveVoiceStatusDetail,
  emitLiveVoiceStatus,
} from '../lib/liveVoiceEvents';
import AgoraWebEngine, {
  AgoraEngineEvent,
  AgoraWebEngineHandle,
} from './AgoraWebEngine';
import LiveVoiceModal from './LiveVoiceModal';
import {
  isLiveVoiceAutoMicEnabled,
  setLiveVoiceAutoMicEnabled,
} from '../lib/liveVoiceAutoMic';

const mapAgoraQuality = (uplink = 0, downlink = 0) => {
  const worst = Math.max(uplink || 0, downlink || 0);
  if (!worst || worst <= 1) return 4;
  if (worst === 2) return 3;
  if (worst === 3) return 2;
  return 1;
};

const peerFromChannel = (channelName: string | null, myId?: string | null) => {
  if (!channelName || !myId) return null;
  const parts = String(channelName).split('_');
  if (parts.length < 2) return null;
  return parts.find(id => String(id) !== String(myId)) || null;
};

const normalizeLiveVoicePayload = (payload: any) => {
  const data = Array.isArray(payload) ? payload[0] : payload;
  if (!data || typeof data !== 'object')
    return { from: undefined, channelName: undefined, callerName: undefined };
  return {
    from: data.from || data.senderId || data.callerId,
    channelName: data.channelName || data.channel || data.room,
    callerName: data.callerName || data.connectName || data.name,
  };
};

interface LiveVoiceProps {
  myId: string;
}

const LiveVoice: React.FC<LiveVoiceProps> = ({ myId }) => {
  const { on, off, emit } = useSocket();
  const chats = useSelector((state: RootState) => state.chat.chats);

  const [isOpen, setIsOpen] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [duration, setDuration] = useState(0);
  const [role, setRole] = useState<'sender' | 'receiver'>('sender');
  const [connectName, setConnectName] = useState('Connect');
  const [connectionQuality, setConnectionQuality] = useState(4);
  const [mediaActive, setMediaActive] = useState(false);
  const [microphoneEnabled, setMicrophoneEnabled] = useState(false);
  const [microphonePending, setMicrophonePending] = useState(false);
  // The friend's device is in the channel / their voice is arriving.
  const [peerJoined, setPeerJoined] = useState(false);
  const [remoteAudio, setRemoteAudio] = useState(false);
  // Receiver: turn the mic on automatically for this friend.
  const [autoMicrophone, setAutoMicrophone] = useState(false);
  const autoMicAttemptedRef = useRef(false);
  // Streaming = voice is actually flowing to (or from) the friend's device,
  // not just that this device joined the channel.
  const isStreaming =
    isActive &&
    (role === 'sender'
      ? peerJoined && microphoneEnabled
      : remoteAudio || (peerJoined && microphoneEnabled));
  const streamingRef = useRef(false);
  streamingRef.current = isStreaming;

  const engineRef = useRef<AgoraWebEngineHandle>(null);
  const pendingJoinRef = useRef<{
    appId: string;
    token: string;
    channelName: string;
    uid: number;
    publishAudio?: boolean;
  } | null>(null);
  const channelRef = useRef<string | null>(null);
  const peerIdRef = useRef<string | null>(null);
  const isJoiningRef = useRef(false);
  const isActiveRef = useRef(false);
  const sessionIdRef = useRef(0);
  const durationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const roleRef = useRef<'sender' | 'receiver'>('sender');
  const stopSessionRef = useRef<(notifyPeer?: boolean) => Promise<void>>(
    async () => {},
  );
  const startSessionRef = useRef<
    (args: {
      to: string;
      channelName: string;
      connectName?: string;
      sessionRole?: 'sender' | 'receiver';
      notifyPeer?: boolean;
    }) => Promise<void>
  >(async () => {});
  const recentlyStoppedRef = useRef<Map<string, number>>(new Map());
  const notifyPeerOnJoinRef = useRef(false);
  const userLeftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const numericUid = useMemo(() => hashProfileUid(myId), [myId]);

  const clearDurationTimer = useCallback(() => {
    if (durationTimerRef.current) {
      clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }
  }, []);

  const clearUserLeftTimer = useCallback(() => {
    if (userLeftTimerRef.current) {
      clearTimeout(userLeftTimerRef.current);
      userLeftTimerRef.current = null;
    }
  }, []);

  const broadcastStatus = useCallback(
    (overrides: Partial<LiveVoiceStatusDetail> = {}) => {
      emitLiveVoiceStatus({
        active: isActiveRef.current,
        connecting: isJoiningRef.current,
        duration: 0,
        peerId: peerIdRef.current,
        channelName: channelRef.current,
        role: roleRef.current,
        streaming: streamingRef.current,
        ...overrides,
      });
    },
    [],
  );

  const resolveConnectName = useCallback(
    (connectId?: string | null, fallback?: string) => {
      if (fallback) return fallback;
      if (!connectId) return 'Connect';
      const chat: any = (chats || []).find(
        (c: any) =>
          String(c?.person?._id) === String(connectId) ||
          String(c?.friend?._id) === String(connectId) ||
          String(c?.friend?.user?._id) === String(connectId) ||
          String(c?.user?._id) === String(connectId),
      );
      return (
        chat?.person?.fullName ||
        chat?.friend?.fullName ||
        [chat?.friend?.user?.firstName, chat?.friend?.user?.lastName]
          .filter(Boolean)
          .join(' ')
          .trim() ||
        [chat?.user?.firstName, chat?.user?.lastName]
          .filter(Boolean)
          .join(' ')
          .trim() ||
        'Connect'
      );
    },
    [chats],
  );

  const ensureLeave = useCallback(() => {
    try {
      engineRef.current?.leave();
    } catch (_e) {}
    pendingJoinRef.current = null;
    setMediaActive(false);
  }, []);

  const stopSession = useCallback(
    async (notifyPeer = true) => {
      const channelName = channelRef.current;
      const peerId = peerIdRef.current || peerFromChannel(channelName, myId);
      const hadSession =
        isActiveRef.current || isJoiningRef.current || !!channelName;

      if (channelName) {
        recentlyStoppedRef.current.set(String(channelName), Date.now());
      }

      sessionIdRef.current += 1;
      notifyPeerOnJoinRef.current = false;
      clearUserLeftTimer();

      if (notifyPeer && hadSession && (peerId || channelName)) {
        emit('live-voice-stop', {
          to: peerId ? String(peerId) : undefined,
          channelName,
        });
      }

      clearDurationTimer();
      ensureLeave();
      // A live-voice stop from the peer can arrive during an audio or video
      // call: only end live voice's own busy state, not the call's.
      clearActiveCallKind('liveVoice');

      isJoiningRef.current = false;
      isActiveRef.current = false;
      channelRef.current = null;
      peerIdRef.current = null;

      setIsConnecting(false);
      setIsActive(false);
      setIsOpen(false);
      setDuration(0);
      setConnectionQuality(4);
      setMicrophoneEnabled(false);
      setMicrophonePending(false);
      setPeerJoined(false);
      setRemoteAudio(false);
      setAutoMicrophone(false);
      autoMicAttemptedRef.current = false;

      broadcastStatus({
        active: false,
        connecting: false,
        duration: 0,
        peerId: null,
        channelName: null,
        streaming: false,
      });
    },
    [
      broadcastStatus,
      clearDurationTimer,
      clearUserLeftTimer,
      emit,
      ensureLeave,
      myId,
    ],
  );

  const startSession = useCallback(
    async ({
      to,
      channelName,
      connectName: name,
      sessionRole = 'sender',
      notifyPeer = true,
    }: {
      to: string;
      channelName: string;
      connectName?: string;
      sessionRole?: 'sender' | 'receiver';
      notifyPeer?: boolean;
    }) => {
      if (!to || !channelName || !myId) return;
      const activeKind = getActiveCallKind();
      if (activeKind && activeKind !== 'liveVoice') return;

      if (
        isActiveRef.current &&
        channelRef.current &&
        String(channelRef.current) === String(channelName)
      ) {
        setIsOpen(true);
        return;
      }

      if (
        isJoiningRef.current &&
        channelRef.current &&
        String(channelRef.current) === String(channelName)
      ) {
        setIsOpen(true);
        return;
      }

      if (isJoiningRef.current || isActiveRef.current) {
        console.warn('Live voice: already in a session');
        return;
      }

      if (isCallBusy()) {
        Alert.alert(
          'Busy',
          'Finish your current call before starting live voice.',
        );
        return;
      }

      const sessionId = ++sessionIdRef.current;
      isJoiningRef.current = true;
      notifyPeerOnJoinRef.current = notifyPeer;
      peerIdRef.current = String(to);
      channelRef.current = channelName;
      roleRef.current = sessionRole;
      setRole(sessionRole);
      setConnectName(resolveConnectName(to, name));
      setIsOpen(true);
      setIsConnecting(true);
      setIsActive(false);
      setActiveCallKind('liveVoice');
      setDuration(0);
      setConnectionQuality(4);
      setPeerJoined(false);
      setRemoteAudio(false);
      autoMicAttemptedRef.current = false;
      setAutoMicrophone(false);
      if (sessionRole === 'receiver') {
        void isLiveVoiceAutoMicEnabled(myId, to).then(enabled => {
          if (enabled && sessionId === sessionIdRef.current) {
            setAutoMicrophone(true);
          }
        });
      }
      // Start loading the Agora WebView immediately so incoming (web → app)
      // does not wait on mic permission / token before the engine can join.
      setMediaActive(true);
      broadcastStatus({
        active: false,
        connecting: true,
        duration: 0,
        peerId: String(to),
        channelName,
        role: sessionRole,
      });

      if (notifyPeer) {
        emit('live-voice-start', {
          to: String(to),
          channelName,
        });
      }

      try {
        const permission =
          sessionRole === 'sender'
            ? await Audio.requestPermissionsAsync()
            : { granted: true };
        if (!permission.granted && sessionRole === 'sender') {
          throw new Error('Microphone permission is required for live voice.');
        }
        // Keeps live voice going with the screen off or the app in the
        // background: without this foreground service Android silences the
        // microphone and freezes the app as soon as it leaves the screen.
        // Started after the permission check (a microphone service needs it);
        // it stops with the session (callSession.clearActiveCallKind).
        startOngoingCallService({
          isVideo: false,
          liveVoice: true,
          peerName: resolveConnectName(to, name),
        });
        await configureLiveVoiceAudio();

        const { data } = await api.post('/agora/token', {
          channelName,
          uid: numericUid,
          role: 'publisher',
        });
        if (!data?.appId || !data?.token) {
          throw new Error('Invalid Agora token response');
        }
        if (sessionId !== sessionIdRef.current) return;

        pendingJoinRef.current = {
          appId: data.appId,
          token: data.token,
          channelName,
          uid: numericUid,
          publishAudio: sessionRole === 'sender',
        };
        engineRef.current?.join({
          appId: data.appId,
          token: data.token,
          channelName,
          uid: numericUid,
          isAudio: true,
          publishAudio: sessionRole === 'sender',
        });
      } catch (error: any) {
        console.error('Live voice start failed:', error);
        await stopSession(false);
        Alert.alert(
          'Live Voice Error',
          error?.message || 'Failed to start live voice transfer',
        );
      }
    },
    [broadcastStatus, emit, myId, numericUid, resolveConnectName, stopSession],
  );

  startSessionRef.current = startSession;
  stopSessionRef.current = stopSession;

  const markJoined = useCallback(() => {
    if (!isJoiningRef.current && !channelRef.current) return;
    const to = peerIdRef.current;
    const channelName = channelRef.current;
    const sessionRole = roleRef.current;

    isJoiningRef.current = false;
    isActiveRef.current = true;
    setIsConnecting(false);
    setIsActive(true);
    setIsOpen(true);

    if (notifyPeerOnJoinRef.current && to && channelName) {
      notifyPeerOnJoinRef.current = false;
      emit('live-voice-start', {
        to: String(to),
        channelName,
      });
    }

    clearDurationTimer();
    durationTimerRef.current = setInterval(() => {
      setDuration(prev => {
        const next = prev + 1;
        broadcastStatus({
          active: true,
          connecting: false,
          duration: next,
          peerId: to,
          channelName,
          role: sessionRole,
        });
        return next;
      });
    }, 1000);

    broadcastStatus({
      active: true,
      connecting: false,
      duration: 0,
      peerId: to,
      channelName,
      role: sessionRole,
    });
  }, [broadcastStatus, clearDurationTimer, emit]);

  const onEngineEvent = useCallback(
    (event: AgoraEngineEvent) => {
      if (event.type === 'ready' && pendingJoinRef.current) {
        const pending = pendingJoinRef.current;
        engineRef.current?.join({ ...pending, isAudio: true });
        return;
      }
      if (event.type === 'joined') {
        markJoined();
        return;
      }
      if (event.type === 'audio-enabled') {
        setMicrophoneEnabled(true);
        setMicrophonePending(false);
        return;
      }
      if (event.type === 'user-joined') {
        clearUserLeftTimer();
        setPeerJoined(true);
        return;
      }
      if (event.type === 'user-published') {
        clearUserLeftTimer();
        setPeerJoined(true);
        if (event.mediaType === 'audio') setRemoteAudio(true);
        return;
      }
      if (event.type === 'user-unpublished') {
        if (!event.mediaType || event.mediaType === 'audio') setRemoteAudio(false);
        return;
      }
      if (event.type === 'network-quality') {
        setConnectionQuality(mapAgoraQuality(event.uplink, event.downlink));
        return;
      }
      if (event.type === 'user-left') {
        setPeerJoined(false);
        setRemoteAudio(false);
        // Ignore leaves while we are still joining — the peer WebView can
        // briefly disconnect/reconnect. Only end an already-active session,
        // and debounce so a leave+rejoin from the web client does not hang up.
        if (!isActiveRef.current) return;
        clearUserLeftTimer();
        userLeftTimerRef.current = setTimeout(() => {
          userLeftTimerRef.current = null;
          if (isActiveRef.current) {
            stopSessionRef.current(false);
          }
        }, 2500);
        return;
      }
      if (event.type === 'error') {
        console.warn('Live voice engine error:', event.message);
        if (microphonePending) {
          setMicrophonePending(false);
          Alert.alert(
            'Microphone Error',
            event.message || 'Unable to turn on microphone',
          );
          return;
        }
        if (isJoiningRef.current && !isActiveRef.current) {
          stopSessionRef.current(false);
          Alert.alert(
            'Live Voice Error',
            event.message || 'Failed to join live voice',
          );
        }
      }
    },
    [clearUserLeftTimer, markJoined, microphonePending],
  );

  const enableMicrophone = useCallback(async () => {
    if (
      roleRef.current !== 'receiver' ||
      microphoneEnabled ||
      microphonePending
    )
      return;
    const sessionId = sessionIdRef.current;
    setMicrophonePending(true);
    try {
      const permission = await Audio.requestPermissionsAsync();
      if (!permission.granted)
        throw new Error(
          'Microphone permission is required to share your voice.',
        );
      await configureLiveVoiceAudio();
      // The session ended while waiting on permission: nothing to enable.
      if (sessionId !== sessionIdRef.current) return;
      // Restart the foreground service now that the microphone is allowed, so
      // it covers the microphone too (a receiver's started as playback only
      // when the permission was missing).
      startOngoingCallService({ isVideo: false, liveVoice: true, peerName: connectName });
      engineRef.current?.enableAudio();
    } catch (error: any) {
      if (sessionId !== sessionIdRef.current) return;
      setMicrophonePending(false);
      Alert.alert(
        'Microphone Error',
        error?.message || 'Unable to turn on microphone',
      );
    }
  }, [connectName, microphoneEnabled, microphonePending]);

  const toggleAutoMicrophone = useCallback(
    (enabled: boolean) => {
      void setLiveVoiceAutoMicEnabled(myId, peerIdRef.current, enabled);
      // Checking the box also turns the mic on now (via the effect below).
      autoMicAttemptedRef.current = false;
      setAutoMicrophone(enabled);
    },
    [myId],
  );

  // Receiver with auto-mic on: turn the mic on once the session is live.
  // Attempted once per session so a denied permission does not loop.
  useEffect(() => {
    if (
      role !== 'receiver' ||
      !isActive ||
      !autoMicrophone ||
      microphoneEnabled ||
      microphonePending ||
      autoMicAttemptedRef.current
    ) {
      return;
    }
    autoMicAttemptedRef.current = true;
    void enableMicrophone();
  }, [
    role,
    isActive,
    autoMicrophone,
    microphoneEnabled,
    microphonePending,
    enableMicrophone,
  ]);

  // Let the chat screen know as soon as voice starts or stops flowing.
  useEffect(() => {
    if (!isActiveRef.current) return;
    broadcastStatus({ streaming: isStreaming });
  }, [broadcastStatus, isStreaming]);

  useEffect(() => {
    if (!myId) return;

    const onIncoming = (payload: any) => {
      const { from, channelName, callerName } =
        normalizeLiveVoicePayload(payload);
      if (!from || !channelName) return;
      if (String(from) === String(myId)) return;
      const stoppedAt = recentlyStoppedRef.current.get(String(channelName));
      if (stoppedAt && Date.now() - stoppedAt < 1500) return;
      void startSessionRef.current({
        to: String(from),
        channelName: String(channelName),
        connectName: callerName,
        sessionRole: 'receiver',
        notifyPeer: false,
      });
    };

    const onPeerStop = (payload: any) => {
      const { from, channelName } = normalizeLiveVoicePayload(payload);
      if (from && String(from) === String(myId)) return;
      if (channelName) {
        recentlyStoppedRef.current.set(String(channelName), Date.now());
      }
      if (
        channelName &&
        channelRef.current &&
        String(channelName) !== String(channelRef.current)
      ) {
        return;
      }
      if (
        from &&
        peerIdRef.current &&
        String(from) !== String(peerIdRef.current) &&
        !channelName
      ) {
        return;
      }
      if (
        !isActiveRef.current &&
        !isJoiningRef.current &&
        !channelRef.current
      ) {
        return;
      }
      void stopSessionRef.current(false);
    };

    // Android, app in the background or closed: the same start / stop arrives
    // by push (LiveVoicePush.kt), like a spoken message, because the socket
    // is usually gone by then.
    const onNativeStart = (payload: any) => {
      onIncoming(payload);
      // The push lets the app start the live voice foreground service from
      // the background, which keeps the voice playing; restart it in case
      // the socket event already began this session without it.
      const { callerName } = normalizeLiveVoicePayload(payload);
      startOngoingCallService({
        isVideo: false,
        liveVoice: true,
        peerName: callerName || undefined,
      });
    };
    const consumePendingStart = () => {
      if (Platform.OS !== 'android') return;
      NativeModules.CallNotificationModule?.consumePendingLiveVoice?.()
        ?.then?.((pending: any) => {
          if (pending?.from && pending?.channelName) onIncoming(pending);
        })
        ?.catch?.(() => {});
    };

    on('live-voice-start', onIncoming);
    on('live-voice-stop', onPeerStop);
    const nativeStartSub = DeviceEventEmitter.addListener(
      'nativeLiveVoiceStart',
      onNativeStart,
    );
    const nativeStopSub = DeviceEventEmitter.addListener(
      'nativeLiveVoiceStop',
      onPeerStop,
    );
    // Started while the app was closed: join now that it is open.
    consumePendingStart();
    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') consumePendingStart();
    });

    return () => {
      off('live-voice-start', onIncoming);
      off('live-voice-stop', onPeerStop);
      nativeStartSub.remove();
      nativeStopSub.remove();
      appStateSub.remove();
    };
  }, [myId, on, off]);

  useEffect(() => {
    const onOutgoing = (detail: LiveVoiceStartDetail) => {
      const { to, channelName, connectName: name } = detail || {};
      if (!to || !channelName) return;
      void startSessionRef.current({
        to,
        channelName,
        connectName: name,
        sessionRole: 'sender',
        notifyPeer: true,
      });
    };
    const onStopRequest = () => {
      void stopSessionRef.current(true);
    };

    const startSub = DeviceEventEmitter.addListener(
      LIVE_VOICE_EVENTS.START,
      onOutgoing,
    );
    const stopSub = DeviceEventEmitter.addListener(
      LIVE_VOICE_EVENTS.STOP,
      onStopRequest,
    );
    return () => {
      startSub.remove();
      stopSub.remove();
    };
  }, []);

  useEffect(() => {
    return () => {
      stopSessionRef.current(false);
    };
  }, []);

  return (
    <>
      <AgoraWebEngine
        ref={engineRef}
        visible={mediaActive}
        isAudio
        onEvent={onEngineEvent}
      />
      {isOpen ? (
        <LiveVoiceModal
          isOpen
          onClose={() => {
            void stopSession(true);
          }}
          isActive={isActive}
          duration={duration}
          isConnecting={isConnecting}
          role={role}
          connectName={connectName}
          connectionQuality={connectionQuality}
          onStop={() => {
            void stopSession(true);
          }}
          onEnableMicrophone={() => {
            void enableMicrophone();
          }}
          microphoneEnabled={microphoneEnabled}
          microphonePending={microphonePending}
          isStreaming={isStreaming}
          peerJoined={peerJoined}
          autoMicrophone={autoMicrophone}
          onToggleAutoMicrophone={toggleAutoMicrophone}
        />
      ) : null}
    </>
  );
};

export default LiveVoice;
