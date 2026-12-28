import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  PanResponder,
  Text,
  TouchableOpacity,
  Alert,
  StyleSheet,
  StatusBar,
  AppState,
  AppStateStatus,
  DeviceEventEmitter,
  BackHandler,
  Keyboard,
  Platform,
  ScrollView,
} from 'react-native';
import Modal from './SystemBarsModal';
import { Audio } from '../lib/avCompat';
import { Camera } from 'expo-camera';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSocket } from '../contexts/SocketContext';
import { useCallMinimize } from '../contexts/CallMinimizeContext';
import { prefetchAgoraJoin, clearAgoraJoinPrefetch, fetchAgoraToken } from '../lib/agoraJoin';
import { isLocalCall } from '../lib/lan/line';
import { hashProfileUid } from '../lib/agoraUid';
import {
  CallAvatar,
  CallBackdrop,
  CallControl,
  CallControlBar,
  CallHeader,
  ENDED_SCREEN_MS,
  IncomingCallActions,
  endedLabelFor,
  formatCallDuration,
} from './call/CallUi';
import { startRingback, stopRingback } from '../lib/callRingback';
import { CALL_EVENTS, emitLocalCallEnded, takeLastIncomingCallFromPush, takeLastRejectCallFromPush } from '../lib/callEvents';
import {
  clearActiveCallKind,
  forgetHandledCall,
  isCallBusy,
  isCallClosing,
  isCallingPeer,
  markCallAnswered,
  markCallHandled,
  markCalling,
  setActiveCallKind,
  setCallClosing,
  wasCallHandled,
} from '../lib/callSession';
import useCallGuard from '../hooks/useCallGuard';
import { clearPendingIncomingCall } from '../lib/pendingIncomingCall';
import { startOngoingCallService } from '../lib/ongoingCall';
import { configureInCallAudio } from '../lib/callRingtone';
import { startIncomingCallAlert, stopIncomingCallAlert } from '../lib/incomingCallAlerts';
import { isAppFocused, notifyCallerRinging, sameProfileId } from '../lib/callStatus';
import { PEER_RECONNECT_GRACE_MS, peerLeftOnPurpose } from '../lib/callReconnect';
import AgoraWebEngine, { AgoraWebEngineHandle } from './AgoraWebEngine';
import CallTranscript, { useCallCaptions } from './CallTranscript';
import { useCallRecording } from '../hooks/useCallRecording';
import { CallRecordButton, CallRecordingBadge, CallRecordingNotice, CallRecordingPrompt } from './call/CallRecordingUi';
import useCallScreenShare from '../hooks/useCallScreenShare';
import { ScreenShareBanner, openScreenShareMenu } from './call/ScreenShareUi';
import NativeRemoteVideo, { useNativeRemoteVideo } from './call/NativeRemoteVideo';
import { answerAndWaitForConfirm, type AnswerOutcome } from '../lib/answerGate';
import {
  REMOTE_VIDEO_FAILED,
  canShowRemoteVideoNatively,
  discardPreparedNativeRemoteVideo,
  prepareNativeRemoteVideo,
  resetNativeRemoteVideo,
  startNativeRemoteVideo,
  stopNativeRemoteVideo,
} from '../lib/nativeCallEngine';

interface VideoCallProps {
  myId: string;
}

// How the call page shows the other side's video (lib/agoraWebHtml): on
// Android it draws it on a canvas, because a WebView showing their
// hardware-decoded video in a video element stopped drawing (black call
// screen, my camera gone too). The page picks the same default itself.
const DEFAULT_RENDER_MODE: 'video' | 'canvas' = Platform.OS === 'android' ? 'canvas' : 'video';

/*
 * Who shows the other side's video. On Android every way of showing it in
 * the call page failed on some phones (the whole page stopped drawing once
 * their video played: 2.3.4 to 2.3.8), so Android calls show it with Agora's
 * native engine instead ('native', lib/nativeCallEngine): drawn natively
 * under the see-through page, which keeps drawing my own camera. 'page' is
 * the old way: iPhone, and Android when the native engine cannot.
 */
type RemoteVideoMode = 'native' | 'page';
// Native video in the channel but nothing from them yet: wait this long
// before letting the page show their video instead.
const NATIVE_VIDEO_GRACE_MS = 15000;

const VideoCall: React.FC<VideoCallProps> = ({ myId }) => {
  const { on, off, emit } = useSocket();
  const { minimizeCall, endMinimizedCall, updateMinimizedCall } = useCallMinimize();

  const [isVideoCall, setIsVideoCall] = useState(false);
  const [receivingCall, setReceivingCall] = useState(false);
  const [callAccepted, setCallAccepted] = useState(false);
  const [caller, setCaller] = useState('');
  const [callerName, setCallerName] = useState('');
  const [callerProfilePic, setCallerProfilePic] = useState('');
  const [incomingCall, setIncomingCall] = useState<{ from: string; channelName: string; name: string; profilePic?: string } | null>(null);
  const [currentChannel, setCurrentChannel] = useState<string | null>(null);
  const [outgoingCallStatus, setOutgoingCallStatus] = useState('');
  const [callDuration, setCallDuration] = useState(0);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(true);
  const [mediaActive, setMediaActive] = useState(false);
  const [engineWarm, setEngineWarm] = useState(false);
  // The other person is in the media channel; the timer starts here.
  const [mediaConnected, setMediaConnected] = useState(false);
  const [remoteVideoOn, setRemoteVideoOn] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  // The other side's connection dropped; waiting for them to rejoin.
  const [peerReconnecting, setPeerReconnecting] = useState(false);
  const peerGoneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Where the engine draws my small camera view (for the drag handle).
  const [localRect, setLocalRect] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  // Hidden call diagnostics (press and hold the minimize arrow): the engine
  // page's own report, recent engine events, and live switches to try.
  const [diagOn, setDiagOn] = useState(false);
  const diagOnRef = useRef(false);
  const [diagText, setDiagText] = useState('');
  const diagEventsRef = useRef<string[]>([]);
  const [layerOverride, setLayerOverride] = useState<'none' | 'hardware' | 'software'>('none');
  const [renderMode, setRenderMode] = useState<'video' | 'canvas'>(DEFAULT_RENDER_MODE);
  const renderModeRef = useRef<'video' | 'canvas'>(DEFAULT_RENDER_MODE);
  // Who shows their video in this call (see RemoteVideoMode).
  const [remoteVideoMode, setRemoteVideoMode] = useState<RemoteVideoMode>('page');
  const remoteVideoModeRef = useRef<RemoteVideoMode>('page');
  const nativeRemote = useNativeRemoteVideo();
  const [controlsHidden, setControlsHidden] = useState(false);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Outcome shown briefly after the call closes ("Call ended", "Declined"…).
  const [endedInfo, setEndedInfo] = useState<{ label: string; name: string; pic: string } | null>(null);
  const endedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callerNameRef = useRef('');
  const callerPicRef = useRef('');
  callerNameRef.current = callerName;
  callerPicRef.current = callerProfilePic;

  const engineRef = useRef<AgoraWebEngineHandle>(null);
  // Live captions of the other person (off while the call is minimized).
  const captions = useCallCaptions({
    active: callAccepted && isVideoCall && !isMinimized,
    channelName: currentChannel,
    myId,
    peerName: callerName,
    engineRef,
  });
  const isTerminating = useRef(false);
  const isJoiningOrJoined = useRef(false);
  const receivingCallRef = useRef(false);
  const callAcceptedRef = useRef(false);
  const currentChannelRef = useRef<string | null>(null);
  const callerRef = useRef('');
  const isMinimizedRef = useRef(false);
  const isMutedRef = useRef(false);
  const isCameraOnRef = useRef(true);
  const incomingCallRef = useRef(incomingCall);
  const callStartTime = useRef<number | null>(null);
  const callSeenStatusSentRef = useRef(false);
  const callIgnoredStatusSentRef = useRef(false);
  const callSeenAtRef = useRef(0);
  // Channel of a call accepted from its notification before it was on screen.
  const pendingAutoAcceptRef = useRef<string | null>(null);
  const answerCallRef = useRef<(() => void) | null>(null);
  const pendingJoinRef = useRef<{ appId: string; token: string; channelName: string; uid: number } | null>(null);
  const startCallRef = useRef<(channelName: string, opts?: { answered?: Promise<AnswerOutcome> }) => Promise<void>>(async () => {});
  const applyIncomingRef = useRef<(args: any) => void>(() => {});
  const askWhenShownRef = useRef<(() => void) | null>(null);
  // Counts the calls joined or closed here: work started for an earlier call
  // (a permission question can stay open for long) finds its number is old
  // and stops, instead of joining a call that is over.
  const callAttemptRef = useRef(0);
  // "Microphone unavailable" is said once per call.
  const micAlertShownRef = useRef(false);
  // The channel I (the caller) joined while it rang: my camera is already in
  // it, so the call connects the moment the other person joins.
  const earlyJoinRef = useRef<string | null>(null);
  // My camera preview is running (it rang): answering needs no camera wait.
  const previewReadyRef = useRef(false);
  // Call set-up timing, from the answer to their voice and video: logged
  // once per call and shown in the diagnostics.
  const timingRef = useRef<{ channel: string; role: 'caller' | 'callee'; start: number; marks: Record<string, number>; logged: boolean } | null>(null);

  const numericUid = hashProfileUid(myId);

  // The engine reported "joined" for this call (screen sharing waits for it).
  const [engineJoined, setEngineJoined] = useState(false);
  const screenShare = useCallScreenShare({
    kind: 'video',
    myUid: numericUid,
    peerId: caller || null,
    peerName: callerName,
    peerPic: callerProfilePic,
    channelName: currentChannel,
    joined: engineJoined,
  });
  const screenShareEventRef = useRef(screenShare.onEngineEvent);
  screenShareEventRef.current = screenShare.onEngineEvent;
  // Recording the call (asks the other person first; saved on this phone).
  const recording = useCallRecording({
    active: callAccepted && !!currentChannel,
    ready: engineJoined,
    channelName: currentChannel,
    peerId: caller || null,
    peerName: callerName,
    peerPic: callerProfilePic,
    myId,
    kind: 'video',
    engineRef,
  });

  useEffect(() => { receivingCallRef.current = receivingCall; }, [receivingCall]);
  useEffect(() => { callAcceptedRef.current = callAccepted; }, [callAccepted]);
  useEffect(() => { currentChannelRef.current = currentChannel; }, [currentChannel]);
  useEffect(() => { callerRef.current = caller; }, [caller]);
  useEffect(() => { isMinimizedRef.current = isMinimized; }, [isMinimized]);
  useEffect(() => { isMutedRef.current = isMuted; }, [isMuted]);
  useEffect(() => { isCameraOnRef.current = isCameraOn; }, [isCameraOn]);
  useEffect(() => { incomingCallRef.current = incomingCall; }, [incomingCall]);

  const showEnded = useCallback((label: string) => {
    if (endedTimerRef.current) clearTimeout(endedTimerRef.current);
    setEndedInfo({ label, name: callerNameRef.current, pic: callerPicRef.current });
    endedTimerRef.current = setTimeout(() => {
      endedTimerRef.current = null;
      setEndedInfo(null);
    }, ENDED_SCREEN_MS);
  }, []);

  const clearEnded = useCallback(() => {
    if (endedTimerRef.current) clearTimeout(endedTimerRef.current);
    endedTimerRef.current = null;
    setEndedInfo(null);
  }, []);

  useEffect(() => () => {
    if (endedTimerRef.current) clearTimeout(endedTimerRef.current);
  }, []);

  const clearPeerGone = useCallback(() => {
    if (peerGoneTimerRef.current) clearTimeout(peerGoneTimerRef.current);
    peerGoneTimerRef.current = null;
    setPeerReconnecting(false);
  }, []);

  const logTiming = useCallback((why: string) => {
    const t = timingRef.current;
    if (!t || t.logged) return;
    t.logged = true;
    const parts = Object.keys(t.marks).map((k) => `${k}=${t.marks[k]}ms`).join(' ');
    const line = `${t.role} set-up (${why}): ${parts || 'nothing yet'}`;
    console.log('[call-timing]', line);
    diagEventsRef.current = [...diagEventsRef.current, line].slice(-14);
  }, []);

  /** Time from the answer: mine (callee) or seeing it (caller). */
  const beginTiming = useCallback((role: 'caller' | 'callee', channel: string) => {
    if (timingRef.current?.channel === channel) return;
    timingRef.current = { channel, role, start: Date.now(), marks: {}, logged: false };
  }, []);

  const markTiming = useCallback((name: string) => {
    const t = timingRef.current;
    if (!t || t.channel !== currentChannelRef.current || t.marks[name] !== undefined) return;
    t.marks[name] = Date.now() - t.start;
    if (name === 'theirFirstFrame') logTiming('their video is on screen');
  }, [logTiming]);

  const cleanupVideoCall = useCallback(async () => {
    const channel = currentChannelRef.current;
    // With no call of its own, leave the audio overlay's ringing, ringback
    // and busy state alone.
    const hadCall = !!channel || isJoiningOrJoined.current || receivingCallRef.current || callAcceptedRef.current;
    isTerminating.current = true;
    callAttemptRef.current += 1;
    // First of all: the microphone and camera go off before anything slower.
    try { engineRef.current?.leave(); } catch (_) {}
    if (hadCall) setCallClosing('video', true);
    clearPeerGone();
    if (channel) {
      // Over: a late push or a replayed notification must not ring it again.
      markCallHandled(channel);
      clearPendingIncomingCall(channel).catch(() => {});
    }
    if (hadCall) {
      stopRingback().catch(() => {});
      DeviceEventEmitter.emit('video-call-active', false);
      await stopIncomingCallAlert();
    }
    // The native engine stops showing their video (a screen I share is
    // stopped by the screen-share hook as the call ends).
    stopNativeRemoteVideo(channel);
    resetNativeRemoteVideo();
    discardPreparedNativeRemoteVideo(channel);
    earlyJoinRef.current = null;
    previewReadyRef.current = false;
    if (timingRef.current && !timingRef.current.logged && Object.keys(timingRef.current.marks).length) {
      logTiming('call ended');
    }
    timingRef.current = null;
    remoteVideoModeRef.current = 'page';
    setRemoteVideoMode('page');
    setMediaActive(false);
    setEngineWarm(false);
    pendingJoinRef.current = null;
    clearAgoraJoinPrefetch(channel || undefined);
    isJoiningOrJoined.current = false;
    micAlertShownRef.current = false;
    clearActiveCallKind('video');
    if (channel) {
      try { endMinimizedCall(`video-${channel}`); } catch (_) {}
    }
    if (hadCall) emitLocalCallEnded(channel || undefined);
    setIsVideoCall(false);
    setReceivingCall(false);
    setCallAccepted(false);
    setCaller('');
    setCallerName('');
    setCallerProfilePic('');
    setIncomingCall(null);
    setCurrentChannel(null);
    setOutgoingCallStatus('');
    setCallDuration(0);
    setIsMinimized(false);
    setIsMuted(false);
    setIsCameraOn(true);
    setMediaConnected(false);
    setRemoteVideoOn(false);
    setEngineJoined(false);
    setIsReconnecting(false);
    // Diagnostics are per call.
    if (diagOnRef.current || renderModeRef.current !== DEFAULT_RENDER_MODE) {
      try {
        engineRef.current?.send({ type: 'diag', on: false });
        engineRef.current?.send({ type: 'renderMode', mode: DEFAULT_RENDER_MODE });
      } catch (_) {}
    }
    diagOnRef.current = false;
    renderModeRef.current = DEFAULT_RENDER_MODE;
    setDiagOn(false);
    setRenderMode(DEFAULT_RENDER_MODE);
    setLayerOverride('none');
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    controlsTimerRef.current = null;
    setControlsHidden(false);
    receivingCallRef.current = false;
    callAcceptedRef.current = false;
    currentChannelRef.current = null;
    callStartTime.current = null;
    callSeenStatusSentRef.current = false;
    callIgnoredStatusSentRef.current = false;
    pendingAutoAcceptRef.current = null;
    setTimeout(() => {
      isTerminating.current = false;
      setCallClosing('video', false);
    }, 400);
  }, [clearPeerGone, endMinimizedCall, logTiming]);

  // Join failed or the peer dropped out of the media channel: close the call
  // on the server too, so the other side (web or app) and all their devices
  // stop waiting in an empty call and the call log is written.
  const endCallForPeer = useCallback((channelName?: string | null) => {
    const peer = callerRef.current;
    const channel = channelName || currentChannelRef.current;
    if (peer && channel) {
      emit('video-call-end', { to: String(peer), channelName: channel });
    }
  }, [emit]);

  // `answered`: I am answering; join once the server confirms this device's
  // answer (see lib/answerGate). Permissions and the in-call service are set
  // up meanwhile.
  const startCall = useCallback(async (channelName: string, { answered }: { answered?: Promise<AnswerOutcome> } = {}) => {
    if (isTerminating.current) return;
    // A duplicate "call-accepted" or a second answer must not start a
    // second join.
    if (isJoiningOrJoined.current) return;
    const attempt = ++callAttemptRef.current;
    const isStale = () => attempt !== callAttemptRef.current;
    try {
      isJoiningOrJoined.current = true;
      markCallAnswered('video');
      callAcceptedRef.current = true;
      currentChannelRef.current = channelName;
      setCallAccepted(true);
      setCurrentChannel(channelName);
      setActiveCallKind('video');
      setMediaActive(true);
      setEngineWarm(true);
      stopRingback().catch(() => {});
      // The global emotion camera uses the same front camera as Agora.
      DeviceEventEmitter.emit('video-call-active', true);

      // One permission request at a time, before the engine opens the
      // devices: Android ignores a second request made while one is showing,
      // and the engine's own camera/microphone request was then denied, so
      // the join failed and the call ended for both sides.
      const mic = await Audio.requestPermissionsAsync();
      if (isStale()) return;
      if (!mic?.granted) {
        throw new Error('Connect needs microphone access for video calls. Allow it in Settings and try again.');
      }
      // No camera: the engine joins with the microphone only.
      await Camera.requestCameraPermissionsAsync().catch(() => null);
      if (isStale()) return;
      // Keeps the call audio going if the screen is turned off mid-call.
      startOngoingCallService({ isVideo: true, peerName: callerNameRef.current || undefined });
      configureInCallAudio(true).catch(() => {});
      const early = earlyJoinRef.current === channelName;
      // Let the emotion camera release the front camera first (my preview
      // while it rang already has it).
      if (!early && !previewReadyRef.current) {
        await new Promise(resolve => setTimeout(resolve, 150));
        if (isStale()) return;
      }
      if (answered && (await answered) === 'cancelled') {
        // Answered on another of my devices first (or the call ended): the
        // cancel listener closes this screen; joining would push that
        // device out of the call (same uid).
        console.log('VideoCall: answered on another device; not joining', channelName);
        return;
      }
      if (isStale()) return;
      // Android: their video comes through the native engine, which joins
      // alongside the page (see RemoteVideoMode). The caller's early join
      // started it already.
      if (!early) {
        const mode: RemoteVideoMode =
          !isLocalCall(channelName) && canShowRemoteVideoNatively() && startNativeRemoteVideo({ channelName, myUid: numericUid }) ? 'native' : 'page';
        remoteVideoModeRef.current = mode;
        setRemoteVideoMode(mode);
      }
      const creds = await prefetchAgoraJoin(channelName, numericUid);
      if (isStale()) return;
      pendingJoinRef.current = creds;
      // Early-joined: the page is in the channel and now sends my voice too.
      engineRef.current?.join({ ...creds, isAudio: false, remoteVideo: remoteVideoModeRef.current });
    } catch (error: any) {
      // The call was closed meanwhile; another one may be on screen by now.
      if (isStale()) return;
      console.error('VideoCall: failed to start', error);
      await stopIncomingCallAlert();
      Alert.alert('Call failed', error?.message || 'Could not start the video call.');
      isJoiningOrJoined.current = false;
      clearActiveCallKind('video');
      setIsVideoCall(false);
      setCallAccepted(false);
      endCallForPeer(channelName);
      cleanupVideoCall();
    }
  }, [numericUid, endCallForPeer, cleanupVideoCall]);

  useEffect(() => { startCallRef.current = startCall; }, [startCall]);

  const answerCall = useCallback(async () => {
    const incoming = incomingCallRef.current;
    if (!incoming) return;
    // A second tap, or the notification's Accept on top of the button, must
    // not answer twice: the caller got call-accepted twice and its second
    // join attempt cut short the first, so it never sent audio or video.
    if (callAcceptedRef.current || isJoiningOrJoined.current) return;
    callAcceptedRef.current = true;
    setCallAccepted(true);
    // Answered: a late push or a replayed notification must not ring it again.
    markCallHandled(incoming.channelName);
    clearPendingIncomingCall(incoming.channelName).catch(() => {});
    stopIncomingCallAlert().catch(() => {});
    receivingCallRef.current = false;
    setReceivingCall(false);
    beginTiming('callee', incoming.channelName);
    // Join once the server confirms this answer: the call may also be
    // ringing on my web app or another phone, and only one may join.
    const answered = answerAndWaitForConfirm({ on, off, emit }, {
      to: String(incoming.from),
      channelName: incoming.channelName,
      isAudio: false,
    });
    startCall(incoming.channelName, { answered });
  }, [beginTiming, emit, on, off, startCall]);

  useEffect(() => { answerCallRef.current = answerCall; }, [answerCall]);

  // Hung up on the iPhone's call screen (CallKit): end this call as the red button would.
  const endCallRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(CALL_EVENTS.HANG_UP, (detail?: { channelName?: string }) => {
      const channel = detail?.channelName ? String(detail.channelName) : '';
      if (!currentChannelRef.current || (channel && currentChannelRef.current !== channel)) return;
      endCallRef.current?.().catch(() => {});
    });
    return () => sub.remove();
  }, []);

  const endCall = useCallback(async () => {
    await stopIncomingCallAlert();
    const incoming = incomingCallRef.current;
    let connectIdToNotify: string | undefined;
    if (incoming?.from && incoming.from !== myId) {
      connectIdToNotify = incoming.from;
      if (!callAcceptedRef.current) {
        emit('video-call-reject', { to: String(connectIdToNotify), channelName: currentChannelRef.current });
        await cleanupVideoCall();
        return;
      }
    } else if (callerRef.current && callerRef.current !== myId) {
      connectIdToNotify = callerRef.current;
      if (!callAcceptedRef.current) {
        emit('video-call-cancel', { to: String(connectIdToNotify), channelName: currentChannelRef.current });
        await cleanupVideoCall();
        return;
      }
    }
    if (connectIdToNotify && connectIdToNotify !== myId && currentChannelRef.current) {
      emit('video-call-end', { to: String(connectIdToNotify), channelName: currentChannelRef.current });
      showEnded('Call ended');
    }
    await cleanupVideoCall();
  }, [cleanupVideoCall, emit, myId, showEnded]);

  useEffect(() => { endCallRef.current = endCall; }, [endCall]);

  /**
   * My outgoing call was answered: the server said so, or (early join) the
   * other person joined the channel, which usually comes first.
   */
  const outgoingAnswered = useCallback((channelName: string, name?: string, pic?: string) => {
    if (receivingCallRef.current || incomingCallRef.current?.from !== myId) return;
    if (currentChannelRef.current !== channelName) return;
    stopIncomingCallAlert();
    stopRingback().catch(() => {});
    setOutgoingCallStatus('');
    if (name) setCallerName(String(name));
    if (pic) setCallerProfilePic(String(pic));
    beginTiming('caller', channelName);
    startCallRef.current(channelName);
  }, [beginTiming, myId]);
  const outgoingAnsweredRef = useRef(outgoingAnswered);
  outgoingAnsweredRef.current = outgoingAnswered;

  const markCallSeenIfNeeded = useCallback(() => {
    if (
      // Seen once more after "Call ignored": they came back to the call.
      (callSeenStatusSentRef.current && !callIgnoredStatusSentRef.current) ||
      !receivingCallRef.current ||
      callAcceptedRef.current
    ) {
      return;
    }
    const to = callerRef.current;
    if (!to) return;
    callSeenStatusSentRef.current = true;
    callIgnoredStatusSentRef.current = false;
    callSeenAtRef.current = Date.now();
    emit('update-call-status', { to: String(to), status: 'Call seen', channelName: currentChannelRef.current });
  }, [emit]);

  const markCallIgnoredIfNeeded = useCallback(() => {
    if (
      callIgnoredStatusSentRef.current ||
      !callSeenStatusSentRef.current ||
      // A closed app that opens for a call leaves the screen for a moment while
      // it starts; the caller read "Call ignored" while the phone was ringing.
      Date.now() - callSeenAtRef.current < 2000 ||
      !receivingCallRef.current ||
      callAcceptedRef.current
    ) {
      return;
    }
    const to = callerRef.current;
    if (!to) return;
    callIgnoredStatusSentRef.current = true;
    emit('update-call-status', { to: String(to), status: 'Call ignored', channelName: currentChannelRef.current });
  }, [emit]);

  // My camera behind the incoming-call screen, when the app may already use
  // it. Asking for permissions here put system dialogs over the ringing
  // screen (and Android drops one of two requests made at once); answering
  // asks for them.
  const previewWhileRinging = useCallback((channelName: string) => {
    Promise.all([Audio.getPermissionsAsync(), Camera.getCameraPermissionsAsync()])
      .then(([mic, cam]) => {
        if (mic?.granted && cam?.granted && currentChannelRef.current === channelName && !callAcceptedRef.current) {
          engineRef.current?.preview(false, channelName);
        }
      })
      .catch(() => {});
  }, []);

  // `fromPush`: a push, a notification tap or a replay of one, which can
  // arrive late or twice; otherwise the server's incoming-call event.
  const applyIncomingVideoCall = useCallback((args: any) => {
    const { from, channelName, callerName: name, callerProfilePic: pic, ringtoneId, fromPush, autoAccept, deferred = 0 } = args || {};
    if (!from || !channelName) return;
    // The server rings every call once (older apps reuse one channel per pair).
    if (!fromPush && !deferred) forgetHandledCall(channelName);
    if (isTerminating.current || isCallClosing()) {
      // Still closing the previous call (e.g. the caller redialled at once):
      // ring once that is done instead of dropping this call.
      if (deferred < 20) {
        setTimeout(() => applyIncomingRef.current({ ...args, deferred: deferred + 1 }), 450);
      }
      return;
    }
    // Already on screen (ringing, answering or connected): a second delivery
    // must neither ring again nor be answered "busy".
    if (currentChannelRef.current === channelName) return;
    // Answered, declined or over (a late push, an old notification, or the
    // caller hung up while this call waited above).
    if ((fromPush || deferred) && wasCallHandled(channelName)) return;
    // We are calling each other at this very moment. The server closes my
    // call and rings theirs here next.
    if (isCallingPeer(from)) return;
    const placingOwnCall = !!currentChannelRef.current;
    if (isJoiningOrJoined.current || callAcceptedRef.current || receivingCallRef.current || placingOwnCall || isCallBusy()) {
      emit('video-call-reject', { to: String(from), channelName, reason: 'busy' });
      return;
    }
    clearEnded();
    setActiveCallKind('video');
    const callerId = String(from);
    if (autoAccept) pendingAutoAcceptRef.current = String(channelName);
    emit('update-call-status', { to: callerId, status: 'Ringing...', channelName });
    if (!isAppFocused()) {
      notifyCallerRinging(callerId);
    }
    receivingCallRef.current = true;
    callAcceptedRef.current = false;
    currentChannelRef.current = channelName;
    callSeenStatusSentRef.current = false;
    callIgnoredStatusSentRef.current = false;
    setIsVideoCall(true);
    setReceivingCall(true);
    setCaller(callerId);
    setIncomingCall({ from: callerId, channelName, name: name || 'Unknown Caller', profilePic: pic });
    setCallerName(name || 'Unknown Caller');
    setCallerProfilePic(pic || '');
    setCurrentChannel(channelName);
    setEngineWarm(true);
    // Token, then the channel's gateway (AgoraRTC.preload) while it rings, so
    // "accept" joins in one round trip.
    prefetchAgoraJoin(channelName, numericUid)
      .then((creds) => {
        if (currentChannelRef.current !== channelName || callAcceptedRef.current) return;
        engineRef.current?.send({
          type: 'preload',
          appId: creds.appId,
          token: creds.token,
          channelName,
          uid: numericUid,
        });
      })
      .catch(() => {});
    // Android: their video's engine (token and set-up) while it rings.
    if (!isLocalCall(channelName)) prepareNativeRemoteVideo({ channelName, myUid: numericUid });
    previewWhileRinging(channelName);
    // A push can arrive after its call has ended: ask the server.
    if (fromPush) askWhenShownRef.current?.();
    // About to be answered by itself: nothing to ring.
    if (pendingAutoAcceptRef.current === channelName) return;
    startIncomingCallAlert({
      callerId,
      callerName: name,
      callerProfilePic: pic,
      channelName,
      isAudio: false,
      ringtoneId,
    }).catch(() => {});
    if (isAppFocused()) {
      markCallSeenIfNeeded();
    }
  }, [clearEnded, emit, markCallSeenIfNeeded, numericUid, previewWhileRinging]);

  useEffect(() => { applyIncomingRef.current = applyIncomingVideoCall; }, [applyIncomingVideoCall]);

  useEffect(() => {
    const onIncoming = ({ from, channelName, isAudio, callerName: name, callerProfilePic: pic, crossed }: any) => {
      if (isAudio) return;
      // `crossed`: I was calling them as well, so we both want this call.
      applyIncomingVideoCall({ from, channelName, callerName: name, callerProfilePic: pic, autoAccept: crossed === true });
    };
    // Ignore events that belong to a different call than the one on screen,
    // and all of them while no call is on screen.
    const isForActiveCall = (channelName?: string) =>
      !!currentChannelRef.current &&
      (!channelName || String(channelName) === String(currentChannelRef.current));
    // A call that ended before it reached the screen (it was still waiting
    // for the previous call to close, or only its push is still to come).
    const markOtherCallOver = (channelName?: string) => {
      if (channelName && String(channelName) !== String(currentChannelRef.current || '')) {
        markCallHandled(String(channelName));
      }
    };
    const onCallAccepted = ({ channelName, isAudio, callerName: acceptedName, callerProfilePic: acceptedPic }: any) => {
      if (isAudio) return;
      if (!isForActiveCall(channelName) || !currentChannelRef.current) return;
      if (acceptedName) setCallerName(String(acceptedName));
      if (acceptedPic) setCallerProfilePic(String(acceptedPic));
      // Already answered through the early join: startCall ignores a repeat.
      outgoingAnsweredRef.current(String(currentChannelRef.current));
    };
    const onEnded = ({ channelName }: any = {}) => {
      if (!isForActiveCall(channelName)) {
        markOtherCallOver(channelName);
        return;
      }
      stopIncomingCallAlert();
      if (callAcceptedRef.current) showEnded('Call ended');
      cleanupVideoCall();
    };
    const onCancelled = ({ channelName, reason }: any = {}) => {
      if (!isForActiveCall(channelName)) {
        markOtherCallOver(channelName);
        return;
      }
      stopIncomingCallAlert();
      // I had already pressed Accept: say why there is no call.
      if (callAcceptedRef.current) showEnded(endedLabelFor(reason));
      cleanupVideoCall();
    };
    const onRejected = ({ channelName, reason }: any = {}) => {
      if (!isForActiveCall(channelName)) {
        markOtherCallOver(channelName);
        return;
      }
      // A late duplicate reject must never tear down an answered call.
      if (callAcceptedRef.current || isJoiningOrJoined.current) return;
      stopIncomingCallAlert();
      showEnded(endedLabelFor(reason || 'declined'));
      cleanupVideoCall();
    };
    const onNotAccepted = ({ isAudio, channelName }: any) => {
      if (isAudio) return;
      if (!currentChannelRef.current) return;
      if (channelName && channelName !== currentChannelRef.current) return;
      stopIncomingCallAlert();
      if (!receivingCallRef.current) showEnded('No answer');
      cleanupVideoCall();
    };
    const onStatus = ({ from, status, channelName }: any) => {
      if (
        isForActiveCall(channelName) &&
        !receivingCallRef.current &&
        !callAcceptedRef.current &&
        callerRef.current &&
        sameProfileId(from, callerRef.current)
      ) {
        setOutgoingCallStatus(status || '');
      }
    };
    const onOutgoing = (detail: any) => {
      if (!detail?.to || !detail?.channelName) return;
      if (isJoiningOrJoined.current || callAcceptedRef.current || receivingCallRef.current || isCallBusy()) return;
      callSeenStatusSentRef.current = false;
      callIgnoredStatusSentRef.current = false;
      const to = String(detail.to);
      clearEnded();
      setActiveCallKind('video');
      markCalling('video', to);
      // Place the call from here, so the other side never rings for a call
      // this device refused to start (e.g. already on another call).
      emit('video-call', { to, channelName: detail.channelName, isAudio: false });
      startRingback().catch(() => {});
      currentChannelRef.current = detail.channelName;
      callerRef.current = to;
      receivingCallRef.current = false;
      setIsVideoCall(true);
      setReceivingCall(false);
      setCaller(to);
      setCallerName(detail.calleeName || detail.callerName || 'Connect');
      setCallerProfilePic(detail.calleeProfilePic || detail.callerProfilePic || '');
      setCurrentChannel(detail.channelName);
      setIncomingCall({
        from: myId,
        channelName: detail.channelName,
        name: detail.calleeName || detail.callerName || 'Connect',
        profilePic: detail.calleeProfilePic || detail.callerProfilePic,
      });
      setOutgoingCallStatus('Calling...');
      setEngineWarm(true);
      setMediaActive(true);
      prefetchAgoraJoin(detail.channelName, numericUid).catch(() => {});
      const channel = String(detail.channelName);
      const peerName = detail.calleeName || detail.callerName;
      // One permission request at a time (Android ignores a second request
      // made while one is showing), then my camera shows while it rings.
      (async () => {
        try {
          const mic = await Audio.requestPermissionsAsync();
          if (currentChannelRef.current !== channel) return;
          if (!mic?.granted) {
            emit('video-call-cancel', { to, channelName: channel });
            Alert.alert('Microphone needed', 'Allow microphone access for Connect in Settings to make video calls.');
            cleanupVideoCall();
            return;
          }
          // Started now, while on screen: the caller may lock the phone
          // before the other side answers.
          startOngoingCallService({ isVideo: true, peerName });
          await Camera.requestCameraPermissionsAsync().catch(() => null);
          if (currentChannelRef.current !== channel || callAcceptedRef.current) return;
          engineRef.current?.preview(false, channel);
          // Join now, while it rings: my camera goes into the channel (my
          // voice once they are there), so the call connects the moment they
          // answer, without waiting for the server to pass the answer on.
          const creds = await prefetchAgoraJoin(channel, numericUid);
          if (currentChannelRef.current !== channel || callAcceptedRef.current || isJoiningOrJoined.current) return;
          const mode: RemoteVideoMode =
            !isLocalCall(channel) && canShowRemoteVideoNatively() && startNativeRemoteVideo({ channelName: channel, myUid: numericUid }) ? 'native' : 'page';
          remoteVideoModeRef.current = mode;
          setRemoteVideoMode(mode);
          earlyJoinRef.current = channel;
          pendingJoinRef.current = creds;
          engineRef.current?.join({ ...creds, isAudio: false, early: true, remoteVideo: mode });
        } catch (error) {
          console.warn('VideoCall: camera/microphone warm-up failed', error);
        }
      })();
    };
    const onPushIncoming = (detail: any) => {
      if (detail?.isAudio) return;
      const channel = detail?.channelName ? String(detail.channelName) : '';
      if (detail?.autoAccept && channel) {
        // Accept pressed on the notification of the call already ringing here.
        if (currentChannelRef.current === channel) {
          if (receivingCallRef.current && !callAcceptedRef.current) answerCallRef.current?.();
          return;
        }
      }
      applyIncomingVideoCall({
        from: detail.from,
        channelName: detail.channelName,
        callerName: detail.callerName,
        callerProfilePic: detail.callerProfilePic,
        ringtoneId: detail.ringtoneId,
        autoAccept: detail.autoAccept,
        fromPush: true,
      });
    };
    const onPushReject = (detail: any) => {
      if (detail?.isAudio) return;
      const channel = detail?.channelName ? String(detail.channelName) : '';
      if (channel) markCallHandled(channel);
      // The server ignores a decline for a call that was already answered.
      if (detail.from && channel) {
        emit('video-call-reject', { to: String(detail.from), channelName: channel });
      }
      // Decline pressed on an old notification, or on the notification of a
      // call that was answered meanwhile: never close the call on screen.
      if (!currentChannelRef.current) return;
      if (channel && currentChannelRef.current !== channel) return;
      if (callAcceptedRef.current || isJoiningOrJoined.current) return;
      stopIncomingCallAlert();
      cleanupVideoCall();
    };

    on('incoming-video-call', onIncoming);
    on('call-accepted', onCallAccepted);
    on('video-call-ended', onEnded);
    on('video-call-cancelled', onCancelled);
    on('video-call-rejected', onRejected);
    on('call-not-accepted', onNotAccepted);
    on('updated-call-status', onStatus);
    on('call-status-update', onStatus);
    const subStart = DeviceEventEmitter.addListener(CALL_EVENTS.START_VIDEO, onOutgoing);
    const subPush = DeviceEventEmitter.addListener(CALL_EVENTS.INCOMING_FROM_PUSH, onPushIncoming);
    const subReject = DeviceEventEmitter.addListener(CALL_EVENTS.REJECT_FROM_PUSH, onPushReject);

    return () => {
      off('incoming-video-call', onIncoming);
      off('call-accepted', onCallAccepted);
      off('video-call-ended', onEnded);
      off('video-call-cancelled', onCancelled);
      off('video-call-rejected', onRejected);
      off('call-not-accepted', onNotAccepted);
      off('updated-call-status', onStatus);
      off('call-status-update', onStatus);
      subStart.remove();
      subPush.remove();
      subReject.remove();
    };
  }, [applyIncomingVideoCall, cleanupVideoCall, clearEnded, emit, myId, numericUid, off, on, showEnded]);

  useEffect(() => {
    // Replay a notification tap that arrived before this overlay mounted.
    // A Decline goes first, so the call it declined is not rung below.
    const replayReject = takeLastRejectCallFromPush();
    if (replayReject && replayReject.isAudio === false && replayReject.channelName) {
      markCallHandled(replayReject.channelName);
    }
    const replayIncoming = takeLastIncomingCallFromPush();
    if (replayIncoming && replayIncoming.isAudio === false) {
      applyIncomingVideoCall({
        from: replayIncoming.from,
        channelName: replayIncoming.channelName,
        callerName: replayIncoming.callerName,
        callerProfilePic: replayIncoming.callerProfilePic,
        ringtoneId: replayIncoming.ringtoneId,
        autoAccept: replayIncoming.autoAccept,
        fromPush: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Only the call that was accepted from its notification: a stale accept
    // (its call was already over) must never answer the next call.
    const accepted = pendingAutoAcceptRef.current;
    if (accepted && receivingCall && incomingCall && !callAccepted) {
      pendingAutoAcceptRef.current = null;
      if (incomingCall.channelName !== accepted) return;
      const t = setTimeout(() => answerCallRef.current?.(), 0);
      return () => clearTimeout(t);
    }
  }, [receivingCall, incomingCall, callAccepted]);

  useEffect(() => {
    if (!callAccepted || !mediaConnected) return;
    if (!callStartTime.current) callStartTime.current = Date.now();
    const tick = () => {
      const elapsed = Math.floor((Date.now() - (callStartTime.current || Date.now())) / 1000);
      setCallDuration(elapsed);
      if (isMinimizedRef.current && currentChannelRef.current) {
        updateMinimizedCall(`video-${currentChannelRef.current}`, {
          duration: elapsed,
          status: 'connected',
        });
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [callAccepted, mediaConnected, updateMinimizedCall]);

  useEffect(() => {
    if (receivingCall && !callAccepted && isAppFocused()) {
      markCallSeenIfNeeded();
    }
  }, [receivingCall, callAccepted, markCallSeenIfNeeded]);

  useEffect(() => {
    const onAppState = (state: AppStateStatus) => {
      if (state === 'active') {
        markCallSeenIfNeeded();
      } else {
        markCallIgnoredIfNeeded();
      }
    };
    const sub = AppState.addEventListener('change', onAppState);
    return () => sub.remove();
  }, [markCallIgnoredIfNeeded, markCallSeenIfNeeded]);

  const toggleMute = useCallback(() => {
    const next = !isMutedRef.current;
    setIsMuted(next);
    // Only the microphone: the engine mutes it without touching the camera.
    // (Re-running the camera preview here could close and replace the
    // published tracks mid-call.)
    engineRef.current?.muteAudio(next);

    if (isMinimizedRef.current && currentChannelRef.current) {
      updateMinimizedCall(`video-${currentChannelRef.current}`, { isMuted: next });
    }
  }, [updateMinimizedCall]);

  // Mute on the iPhone's call screen (CallKit): the same as the mute button here.
  const toggleMuteRef = useRef(toggleMute);
  useEffect(() => { toggleMuteRef.current = toggleMute; }, [toggleMute]);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(CALL_EVENTS.SET_MUTED, (detail?: { channelName?: string; muted?: boolean }) => {
      if (!currentChannelRef.current || detail?.channelName !== currentChannelRef.current) return;
      if (!!detail.muted !== isMutedRef.current) toggleMuteRef.current();
    });
    return () => sub.remove();
  }, []);

  const toggleCamera = useCallback(() => {
    const next = !isCameraOnRef.current;
    setIsCameraOn(next);
    engineRef.current?.muteVideo(!next);
    if (isMinimizedRef.current && currentChannelRef.current) {
      updateMinimizedCall(`video-${currentChannelRef.current}`, { isCameraOn: next });
    }
  }, [updateMinimizedCall]);

  const switchCamera = useCallback(() => {
    engineRef.current?.switchCamera();
  }, []);

  const minimizeVideoCall = useCallback(() => {
    if (!callAccepted || !currentChannel) return;
    const callId = `video-${currentChannel}`;
    minimizeCall({
      id: callId,
      type: 'video',
      callerName: callerName || 'Unknown Caller',
      callerProfilePic: callerProfilePic,
      callerId: caller,
      status: 'connected',
      duration: callDuration,
      isMuted,
      isCameraOn,
      onRestore: () => { setIsMinimized(false); setIsVideoCall(true); },
      onEnd: () => { endCall(); },
      onToggleMute: () => toggleMute(),
      onToggleCamera: () => toggleCamera(),
    });
    setIsMinimized(true);
    setIsVideoCall(false);
  }, [callAccepted, currentChannel, callerName, callerProfilePic, caller, callDuration, isMuted, isCameraOn, minimizeCall, endCall, toggleMute, toggleCamera]);

  const handleEngineEvent = useCallback((event: any) => {
    if (event.type === 'diag') {
      if (diagOnRef.current) setDiagText(String(event.text || ''));
      return;
    }
    // Recent engine events for the diagnostics panel (always kept, cheap).
    if (event.type !== 'local-rect' && event.type !== 'network-quality') {
      const t = new Date();
      const stamp = `${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}`;
      const detail = [event.uid, event.mediaType, event.state, event.reason, event.message]
        .filter((v) => v !== undefined && v !== null && v !== '')
        .join(' ');
      diagEventsRef.current = [...diagEventsRef.current, `${stamp} ${event.type}${detail ? ` ${detail}` : ''}`].slice(-14);
    }
    if (event.type === 'ready' && diagOnRef.current) {
      // The page was reloaded: turn its diagnostics back on.
      engineRef.current?.send({ type: 'diag', on: true });
      if (renderModeRef.current !== DEFAULT_RENDER_MODE) engineRef.current?.send({ type: 'renderMode', mode: renderModeRef.current });
    }
    screenShareEventRef.current(event);
    if (event.type === 'preview-ready') previewReadyRef.current = true;
    if (event.type === 'joined') markTiming('joined');
    if (event.type === 'user-joined') markTiming('theyJoined');
    if (event.type === 'user-published') markTiming(event.mediaType === 'audio' ? 'theirAudio' : 'theirVideo');
    if (event.type === 'first-frame') markTiming('theirFirstFrame');
    if (
      event.type === 'user-joined' &&
      earlyJoinRef.current &&
      earlyJoinRef.current === currentChannelRef.current &&
      !callAcceptedRef.current &&
      !receivingCallRef.current
    ) {
      // They answered and joined (the server's "accepted" may still be on
      // its way): connect now.
      outgoingAnsweredRef.current(earlyJoinRef.current);
      markTiming('theyJoined');
    }
    if (event.type === 'joined') setEngineJoined(true);
    if (event.type === 'engine-reset') setEngineJoined(false);
    if (event.type === 'ready') {
      if (receivingCallRef.current && !callAcceptedRef.current && currentChannelRef.current) {
        previewWhileRinging(currentChannelRef.current);
      }
      if (pendingJoinRef.current) {
        const stillRinging = earlyJoinRef.current === currentChannelRef.current && !callAcceptedRef.current;
        engineRef.current?.join({ ...pendingJoinRef.current, isAudio: false, early: stillRinging, remoteVideo: remoteVideoModeRef.current });
      }
    }
    if (event.type === 'joined') {
      // Re-assert the recording-capable session in case another sound switched
      // it to playback-only just before the call was marked active.
      configureInCallAudio(true).catch(() => {});
    }
    if (event.type === 'user-joined' || event.type === 'user-published') {
      setMediaConnected(true);
    }
    if (event.type === 'user-joined') {
      // The other side came back after a dropped connection.
      clearPeerGone();
    }
    if (event.type === 'local-rect') {
      setLocalRect(event.shown ? { x: event.x, y: event.y, width: event.width, height: event.height } : null);
    }
    if (event.type === 'engine-reset') {
      setLocalRect(null);
      // The engine page was reloaded mid-call; it rejoins on "ready".
      if (isJoiningOrJoined.current) setIsReconnecting(true);
    }
    if (event.type === 'joined') {
      setIsReconnecting(false);
    }
    if (event.type === 'user-published' && event.mediaType === 'video') {
      setRemoteVideoOn(true);
    }
    if (event.type === 'user-unpublished' && event.mediaType === 'video') {
      setRemoteVideoOn(false);
    }
    if (event.type === 'connection-state') {
      setIsReconnecting(event.state === 'RECONNECTING');
    }
    if (event.type === 'token-will-expire' && currentChannelRef.current) {
      fetchAgoraToken(currentChannelRef.current, numericUid)
        .then((creds) => engineRef.current?.renewToken(creds.token))
        .catch(() => {});
    }
    if (event.type === 'user-left' && callAcceptedRef.current) {
      // The peer is gone for good: close the call everywhere.
      const endForPeer = () => {
        peerGoneTimerRef.current = null;
        if (!callAcceptedRef.current) return;
        endCallForPeer();
        showEnded('Call ended');
        cleanupVideoCall();
      };
      if (peerLeftOnPurpose(event.reason)) {
        endForPeer();
      } else {
        // Their connection dropped: give them time to rejoin.
        setPeerReconnecting(true);
        setRemoteVideoOn(false);
        if (peerGoneTimerRef.current) clearTimeout(peerGoneTimerRef.current);
        peerGoneTimerRef.current = setTimeout(endForPeer, PEER_RECONNECT_GRACE_MS);
      }
    }
    // A failed join used to only log a warning, leaving both sides stuck on
    // "connecting". End the call cleanly instead.
    if (
      event.type === 'error' &&
      /^join failed/i.test(String(event.message || '')) &&
      isJoiningOrJoined.current
    ) {
      Alert.alert('Call failed', 'Could not connect the call. Please try again.');
      endCallForPeer();
      cleanupVideoCall();
    }
    if (event.type === 'mic-unavailable' && isJoiningOrJoined.current && !micAlertShownRef.current) {
      // The call stays up and the engine keeps trying the microphone.
      micAlertShownRef.current = true;
      Alert.alert(
        'Microphone unavailable',
        'Connect could not start your microphone, so the other person may not hear you. Close other apps using the microphone; the call keeps trying.',
      );
    }
    if (event.type === 'error') {
      console.warn('VideoCall media error', event.message);
    }
    if (__DEV__ && event.type === 'log') {
      console.log('[VideoCall]', event.message);
    }
  }, [cleanupVideoCall, clearPeerGone, endCallForPeer, markTiming, numericUid, previewWhileRinging, showEnded]);

  const toggleDiag = useCallback(() => {
    const next = !diagOnRef.current;
    diagOnRef.current = next;
    setDiagOn(next);
    if (!next) setDiagText('');
    engineRef.current?.send({ type: 'diag', on: next });
  }, []);

  const cycleLayer = useCallback(() => {
    setLayerOverride((cur) => (cur === 'none' ? 'hardware' : cur === 'hardware' ? 'software' : 'none'));
  }, []);

  const toggleRenderMode = useCallback(() => {
    const next = renderModeRef.current === 'video' ? 'canvas' : 'video';
    renderModeRef.current = next;
    setRenderMode(next);
    engineRef.current?.send({ type: 'renderMode', mode: next });
  }, []);

  const noteDiagEvent = useCallback((text: string) => {
    const t = new Date();
    const stamp = `${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')}`;
    diagEventsRef.current = [...diagEventsRef.current, `${stamp} ${text}`].slice(-14);
  }, []);

  // The native engine cannot show their video in this call: the page does.
  const fallBackToPageVideo = useCallback((why: string) => {
    if (remoteVideoModeRef.current !== 'native') return;
    remoteVideoModeRef.current = 'page';
    setRemoteVideoMode('page');
    stopNativeRemoteVideo(currentChannelRef.current);
    engineRef.current?.send({ type: 'remoteVideo', mode: 'page' });
    noteDiagEvent(`their video moved to the page: ${why}`);
    console.warn('VideoCall: native remote video off:', why);
  }, [noteDiagEvent]);

  // Diagnostics: switch who shows their video, to compare on a phone.
  const toggleRemoteVideoMode = useCallback(() => {
    const channel = currentChannelRef.current;
    if (!channel || !callAcceptedRef.current) return;
    if (remoteVideoModeRef.current === 'native') {
      fallBackToPageVideo('switched in diagnostics');
      return;
    }
    resetNativeRemoteVideo();
    if (!canShowRemoteVideoNatively() || !startNativeRemoteVideo({ channelName: channel, myUid: numericUid })) return;
    remoteVideoModeRef.current = 'native';
    setRemoteVideoMode('native');
    engineRef.current?.send({ type: 'remoteVideo', mode: 'native' });
    noteDiagEvent('their video moved to the native view');
  }, [fallBackToPageVideo, noteDiagEvent, numericUid]);

  // The native engine gave up (could not join, lost the connection).
  useEffect(() => {
    if (remoteVideoMode !== 'native' || !currentChannel) return;
    if (nativeRemote.failed && nativeRemote.failedChannel === currentChannel) {
      fallBackToPageVideo(nativeRemote.failed);
    }
  }, [currentChannel, fallBackToPageVideo, nativeRemote.failed, nativeRemote.failedChannel, remoteVideoMode]);

  // Their camera is on (the page says so) but the native engine never got
  // into the channel or never saw them there; or their video failed to
  // decode. Once it is in the channel and sees them, it waits for the video
  // however long it takes (the page would not get it sooner).
  useEffect(() => {
    if (remoteVideoMode !== 'native' || !remoteVideoOn || nativeRemote.cameraFrames) return undefined;
    if (nativeRemote.cameraState === REMOTE_VIDEO_FAILED) {
      fallBackToPageVideo('their video failed to decode');
      return undefined;
    }
    if (nativeRemote.joined && nativeRemote.cameraUid !== null) return undefined;
    const why = nativeRemote.joined ? 'the native engine never saw them' : 'the native engine never joined';
    const timer = setTimeout(() => fallBackToPageVideo(why), NATIVE_VIDEO_GRACE_MS);
    return () => clearTimeout(timer);
  }, [
    fallBackToPageVideo,
    nativeRemote.cameraFrames,
    nativeRemote.cameraState,
    nativeRemote.cameraUid,
    nativeRemote.joined,
    remoteVideoMode,
    remoteVideoOn,
  ]);

  // Their video drawn by the native engine (Android): the set-up is done.
  useEffect(() => {
    if (remoteVideoMode === 'native' && nativeRemote.cameraFrames) markTiming('theirFirstFrame');
  }, [markTiming, nativeRemote.cameraFrames, remoteVideoMode]);

  // Removes the whole call screen for a few seconds, leaving only the engine.
  const hideControlsBriefly = useCallback(() => {
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    setControlsHidden(true);
    controlsTimerRef.current = setTimeout(() => {
      controlsTimerRef.current = null;
      setControlsHidden(false);
    }, 6000);
  }, []);

  useEffect(() => () => {
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
  }, []);

  // The engine sits under the call screen, so the screen carries a drag
  // handle over my small camera view and moves it in the engine.
  const localDrag = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => engineRef.current?.dragLocal('start'),
    onPanResponderMove: (_e, g) => engineRef.current?.dragLocal('move', g.dx, g.dy),
    onPanResponderRelease: () => engineRef.current?.dragLocal('end'),
    onPanResponderTerminate: () => engineRef.current?.dragLocal('end'),
  }), []);

  let phase: 'incoming' | 'outgoing' | 'connecting' | 'connected' = 'outgoing';
  if (callAccepted) phase = mediaConnected ? 'connected' : 'connecting';
  else if (receivingCall) phase = 'incoming';

  let statusText = outgoingCallStatus || 'Calling…';
  if (phase === 'incoming') statusText = 'Incoming video call';
  else if (phase === 'connecting') statusText = 'Connecting…';
  else if (phase === 'connected') statusText = formatCallDuration(callDuration);

  // Closes this call if the message that should close it never arrives.
  askWhenShownRef.current = useCallGuard({
    channelName: currentChannel,
    peerId: caller,
    phase: currentChannel ? phase : null,
    onAnswered: () => {
      if (currentChannelRef.current) outgoingAnsweredRef.current(currentChannelRef.current);
    },
    onOver: (reason) => {
      if (!currentChannelRef.current || isTerminating.current) return;
      if (reason === 'not_connected') {
        endCallForPeer();
      } else if (reason === 'no_answer' && !receivingCallRef.current) {
        emit('video-call-cancel', { to: String(callerRef.current), channelName: currentChannelRef.current });
      }
      if (callAcceptedRef.current || !receivingCallRef.current) showEnded(endedLabelFor(reason));
      cleanupVideoCall();
    },
  });

  const showEndedScreen = !!endedInfo && !isVideoCall;

  const showUi = isVideoCall && !isMinimized;
  // Before the other side's picture arrives my own camera fills the screen
  // (rendered by the engine); once connected their video is full screen.
  const remoteVisible = phase === 'connected' && remoteVideoOn;
  // Their shared screen is on stage (drawn by the engine, camera as a tile).
  const remoteScreenVisible = callAccepted && screenShare.remoteScreenOn;
  const compactHeader = remoteVisible || remoteScreenVisible;

  // Android places a native Modal in a separate window. Its transparent
  // background does not reliably composite the hardware WebView underneath,
  // leaving the call screen transparent with no remote video. Keep both in
  // one native view hierarchy, while the engine remains mounted on minimize.
  const androidCallVisible = Platform.OS === 'android' && (showUi || showEndedScreen);
  // This screen is drawn over the page, not in a window of its own, so a keyboard
  // that is open in a chat would stay on top of Accept and Decline.
  useEffect(() => {
    if (androidCallVisible) Keyboard.dismiss();
  }, [androidCallVisible]);
  useEffect(() => {
    if (!androidCallVisible) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showEndedScreen) clearEnded();
      else endCall();
      return true;
    });
    return () => sub.remove();
  }, [androidCallVisible, showEndedScreen, clearEnded, endCall]);

  // The recording question is drawn inside the call screen while it shows
  // (iOS shows one modal at a time), on its own when the call is minimized.
  const recordingPromptInline = showUi && (Platform.OS !== 'android' || !controlsHidden);

  const callScreen = (
    <View style={styles.videoScreen}>
      {showEndedScreen ? (
        <View style={styles.endedScreen}>
          <CallBackdrop uri={endedInfo?.pic} />
          <View style={styles.endedContent}>
            <CallHeader isVideo name={endedInfo?.name || ''} status={endedInfo?.label || ''} />
            <View style={styles.center}>
              <CallAvatar uri={endedInfo?.pic} />
            </View>
          </View>
        </View>
      ) : null}
      {showUi ? (
        <View style={styles.overlay} pointerEvents="box-none">
          <StatusBar barStyle="light-content" />
          {localRect ? (
            <View
              accessibilityLabel="Move your camera view"
              style={[styles.localDragHandle, {
                left: localRect.x,
                top: localRect.y,
                width: localRect.width,
                height: localRect.height,
              }]}
              {...localDrag.panHandlers}
            />
          ) : null}
          <View style={[styles.topShade, compactHeader && styles.topShadeCompact]} pointerEvents="none" />
          <View style={styles.bottomShade} pointerEvents="none" />
          <View style={styles.topRow} pointerEvents="box-none">
            {callAccepted ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Minimize call"
                style={styles.iconButton}
                onPress={minimizeVideoCall}
                onLongPress={toggleDiag}
                delayLongPress={700}
              >
                <Icon name="expand-more" size={26} color="#fff" />
              </TouchableOpacity>
            ) : null}
          </View>
          <CallHeader
            isVideo
            compact={compactHeader}
            name={callerName}
            status={remoteScreenVisible ? `${statusText} · Sharing screen` : statusText}
            reconnecting={isReconnecting || peerReconnecting}
          />
          {callAccepted ? <CallRecordingBadge recording={recording} /> : null}
          <ScreenShareBanner
            sharing={screenShare.sharing}
            starting={screenShare.starting}
            connected={callAccepted}
            onStop={screenShare.stop}
          />
          {remoteScreenVisible ? (
            <View style={styles.center} pointerEvents="none" />
          ) : !remoteVisible && phase !== 'outgoing' && phase !== 'incoming' ? (
            <View style={styles.center} pointerEvents="none">
              <CallAvatar uri={callerProfilePic} />
            </View>
          ) : (
            <View style={styles.center} pointerEvents="none">
              {phase === 'incoming' || phase === 'outgoing' ? (
                <View style={styles.smallAvatar}>
                  <CallAvatar uri={callerProfilePic} ringing />
                </View>
              ) : null}
            </View>
          )}
          {callAccepted ? (
            <View style={styles.recordRow} pointerEvents="box-none">
              <CallRecordingNotice recording={recording} />
              <CallRecordButton recording={recording} disabled={!engineJoined} />
            </View>
          ) : null}
          {callAccepted ? <CallTranscript captions={captions} avoidRect={localRect} /> : null}
          <View style={styles.bottom} pointerEvents="box-none">
            {phase === 'incoming' ? (
              <IncomingCallActions isVideo onAccept={answerCall} onDecline={endCall} />
            ) : (
              <CallControlBar>
                <CallControl icon="flip-camera-ios" label="Switch camera" disabled={!isCameraOn} onPress={switchCamera} />
                <CallControl
                  icon={isCameraOn ? 'videocam' : 'videocam-off'}
                  label={isCameraOn ? 'Turn camera off' : 'Turn camera on'}
                  active={!isCameraOn}
                  onPress={toggleCamera}
                />
                <CallControl
                  icon="screen-share"
                  label="Screen sharing"
                  active={screenShare.sharing || screenShare.starting}
                  onPress={() => openScreenShareMenu({
                    name: callerName,
                    supported: screenShare.supported,
                    active: screenShare.sharing || screenShare.starting,
                    canRequest: callAccepted && !!caller,
                    onToggle: screenShare.toggle,
                    onRequest: screenShare.request,
                  })}
                />
                <CallControl
                  icon={isMuted ? 'mic-off' : 'mic'}
                  label={isMuted ? 'Unmute' : 'Mute'}
                  active={isMuted}
                  disabled={!callAccepted}
                  onPress={toggleMute}
                />
                <CallControl icon="call-end" label="End call" danger onPress={endCall} />
              </CallControlBar>
            )}
          </View>
          {diagOn ? (
            <View style={styles.diagPanel}>
              <View style={styles.diagButtons}>
                <TouchableOpacity style={styles.diagButton} onPress={cycleLayer}>
                  <Text style={styles.diagButtonText}>Layer: {layerOverride}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.diagButton} onPress={toggleRemoteVideoMode}>
                  <Text style={styles.diagButtonText}>Their video: {remoteVideoMode}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.diagButton} onPress={toggleRenderMode}>
                  <Text style={styles.diagButtonText}>Draw: {renderMode}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.diagButton} onPress={hideControlsBriefly}>
                  <Text style={styles.diagButtonText}>Hide 6s</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.diagButton} onPress={toggleDiag}>
                  <Text style={styles.diagButtonText}>Close</Text>
                </TouchableOpacity>
              </View>
              <ScrollView style={styles.diagScroll}>
                <Text style={styles.diagText} selectable>
                  {`phase ${phase} remoteVideoOn ${remoteVideoOn ? 1 : 0} layer ${layerOverride} draw ${renderMode}\n`}
                  {`their video ${remoteVideoMode}: native joined ${nativeRemote.joined ? 1 : 0}` +
                    ` cam ${nativeRemote.cameraUid ?? '-'} st ${nativeRemote.cameraState} frames ${nativeRemote.cameraFrames ? 1 : 0}` +
                    ` screen ${nativeRemote.screenUid ?? '-'} st ${nativeRemote.screenState}` +
                    `${nativeRemote.failed ? ` FAILED ${nativeRemote.failed}` : ''}\n`}
                  {nativeRemote.log.length ? `${nativeRemote.log.join('\n')}\n` : ''}
                  {diagText || 'waiting for the call page…'}
                  {`\n--- events ---\n${diagEventsRef.current.join('\n')}`}
                </Text>
              </ScrollView>
            </View>
          ) : null}
        </View>
      ) : null}
      {callAccepted && recordingPromptInline ? <CallRecordingPrompt recording={recording} callKind="video" inline /> : null}
    </View>
  );

  // Their video drawn natively, under the see-through call page.
  const nativeRemoteOn = Platform.OS === 'android' && remoteVideoMode === 'native' && showUi;

  return (
    <View style={[styles.videoLayer, (showUi || showEndedScreen) && styles.videoLayerActive]} pointerEvents="box-none">
      {nativeRemoteOn ? <NativeRemoteVideo state={nativeRemote} screenOn={screenShare.remoteScreenOn} /> : null}
      <AgoraWebEngine
        ref={engineRef}
        visible={Boolean(isVideoCall || mediaActive || engineWarm)}
        isAudio={false}
        prewarm
        foreground={showUi}
        layerOverride={layerOverride === 'none' ? undefined : layerOverride}
        onEvent={handleEngineEvent}
        style={showUi ? (nativeRemoteOn ? styles.engineSeeThrough : styles.engineOnTop) : styles.engineFill}
      />
      {Platform.OS === 'android' ? (androidCallVisible && !controlsHidden ? callScreen : null) : <Modal
        visible={showUi || showEndedScreen}
        animationType="fade"
        transparent
        presentationStyle="overFullScreen"
        statusBarTranslucent
        onRequestClose={showEndedScreen ? clearEnded : endCall}
      >
        {callScreen}
      </Modal>}
      {/* Asked even while the call is minimized: it must be answered. */}
      {callAccepted && !recordingPromptInline ? <CallRecordingPrompt recording={recording} callKind="video" /> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  videoLayer: { ...StyleSheet.absoluteFill },
  videoLayerActive: { zIndex: 1000, elevation: 1000, backgroundColor: '#0b141a' },
  // Transparent controls let the engine's video show through in the same view.
  videoScreen: { flex: 1, backgroundColor: 'transparent', zIndex: 1, elevation: 1 },
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
    elevation: 9999,
    backgroundColor: 'transparent',
    paddingTop: 44,
  },
  engineFill: { ...StyleSheet.absoluteFill, backgroundColor: '#0b141a' },
  // On screen: behind the transparent controls in the video layer.
  engineOnTop: { ...StyleSheet.absoluteFill, backgroundColor: '#0b141a' },
  // Their video is drawn natively underneath: let it show through.
  engineSeeThrough: { ...StyleSheet.absoluteFill, backgroundColor: 'transparent' },
  localDragHandle: { position: 'absolute', backgroundColor: 'transparent' },
  topShade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 200,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  topShadeCompact: { height: 130, backgroundColor: 'rgba(0,0,0,0.25)' },
  bottomShade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 160,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  topRow: { flexDirection: 'row', paddingHorizontal: 12, minHeight: 40 },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  recordRow: { alignItems: 'center', gap: 8, marginBottom: 8 },
  smallAvatar: { transform: [{ scale: 0.6 }], marginTop: -120 },
  bottom: { paddingHorizontal: 16, paddingBottom: 40, paddingTop: 12 },
  endedScreen: { ...StyleSheet.absoluteFill, zIndex: 10000, elevation: 10000, backgroundColor: '#0b141a' },
  endedContent: { flex: 1, paddingTop: 72 },
  diagPanel: {
    position: 'absolute',
    top: 96,
    left: 6,
    right: 6,
    maxHeight: '55%',
    padding: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.62)',
    zIndex: 10001,
    elevation: 10001,
  },
  diagButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  diagButton: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: '#057a97' },
  diagButtonText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  diagScroll: { flexGrow: 0 },
  diagText: { color: '#b6ffb0', fontSize: 10, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
});

export default VideoCall;
