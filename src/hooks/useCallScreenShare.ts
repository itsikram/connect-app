import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useSocket } from '../contexts/SocketContext';
import { isLocalCall } from '../lib/lan/line';
import {
  SCREEN_SHARE_UNSUPPORTED_MESSAGE,
  ScreenShareState,
  canShareScreen,
  getScreenShareState,
  onScreenShareState,
  registerScreenShareCall,
  requestScreenShare,
  startScreenShare,
  stopScreenShare,
  takePendingShare,
} from '../lib/screenShare';

type Options = {
  kind: 'audio' | 'video';
  myUid: number;
  peerId?: string | null;
  peerName?: string;
  peerPic?: string;
  channelName?: string | null;
  /** The call's media is connected (the engine reported `joined`). */
  joined: boolean;
};

/**
 * Screen sharing for one call screen (AudioCall / VideoCall): sharing mine
 * (Android, native capture) and showing theirs (the engine page draws it;
 * this only tracks whether it is on screen).
 */
export default function useCallScreenShare({ kind, myUid, peerId, peerName, peerPic, channelName, joined }: Options) {
  const { emit } = useSocket();
  const [localState, setLocalState] = useState<ScreenShareState>(getScreenShareState());
  const [remoteScreenOn, setRemoteScreenOn] = useState(false);
  const live = useRef({ myUid, peerId, channelName, joined });
  live.current = { myUid, peerId, channelName, joined };
  // Share asked for before the call connected.
  const wantShareRef = useRef(false);
  const ownsShareRef = useRef(false);
  const supported = canShareScreen();

  useEffect(() => onScreenShareState((next, info) => {
    if (!ownsShareRef.current) return;
    setLocalState(next);
    const { peerId: to, channelName: ch } = live.current;
    if (next === 'sharing' && to && ch) {
      emit('screen-share-state', { to: String(to), channelName: ch, sharing: true });
    }
    if (next === 'idle') {
      ownsShareRef.current = false;
      if (to && ch) emit('screen-share-state', { to: String(to), channelName: ch, sharing: false });
      if (info?.reason === 'failed') {
        Alert.alert('Screen sharing', "Couldn't share your screen. Please try again.");
      }
    }
  }), [emit]);

  const begin = useCallback(() => {
    const { channelName: ch, myUid: uid } = live.current;
    if (!ch) return;
    ownsShareRef.current = true;
    setLocalState('starting');
    startScreenShare({ channelName: ch, myUid: uid }).then((ok) => {
      if (!ok && getScreenShareState() === 'idle') {
        ownsShareRef.current = false;
        setLocalState('idle');
      }
    });
  }, []);

  /** Share now, or as soon as the call connects. */
  const share = useCallback(() => {
    if (!canShareScreen()) {
      Alert.alert('Screen sharing', SCREEN_SHARE_UNSUPPORTED_MESSAGE);
      return;
    }
    if (isLocalCall(live.current.channelName)) {
      Alert.alert('Screen sharing', 'Screen sharing needs the internet. This call runs over your Wi-Fi without it.');
      return;
    }
    if (getScreenShareState() !== 'idle') return;
    if (!live.current.joined) {
      wantShareRef.current = true;
      setLocalState('starting');
      return;
    }
    begin();
  }, [begin]);

  const stop = useCallback(() => {
    wantShareRef.current = false;
    if (ownsShareRef.current || getScreenShareState() !== 'idle') stopScreenShare('stopped');
    setLocalState('idle');
  }, []);

  const toggle = useCallback(() => {
    if (localState === 'idle') share();
    else stop();
  }, [localState, share, stop]);

  const request = useCallback(() => {
    if (!peerId) return;
    requestScreenShare({ peerId: String(peerId), peerName, peerPic, channelName });
  }, [peerId, peerName, peerPic, channelName]);

  useEffect(() => {
    if (joined && wantShareRef.current) {
      wantShareRef.current = false;
      begin();
    }
  }, [joined, begin]);

  // Offered to the chat menu and the request popup; picks up a share asked
  // for before this call existed.
  useEffect(() => {
    if (!peerId || !channelName) return undefined;
    const unregister = registerScreenShareCall({ kind, peerId: String(peerId), channelName, share });
    if (takePendingShare(peerId)) share();
    return unregister;
  }, [kind, peerId, channelName, share]);

  // The call ended: stop sharing, forget their screen.
  useEffect(() => {
    if (channelName) return;
    wantShareRef.current = false;
    if (ownsShareRef.current) stopScreenShare('call-ended');
    setLocalState('idle');
    setRemoteScreenOn(false);
  }, [channelName]);

  useEffect(() => () => {
    if (ownsShareRef.current) stopScreenShare('call-ended');
  }, []);

  /** Feed the AgoraWebEngine events through here. */
  const onEngineEvent = useCallback((event: any) => {
    if (event?.type === 'screen-share') setRemoteScreenOn(!!event.on);
    if (event?.type === 'engine-reset' || event?.type === 'left') setRemoteScreenOn(false);
  }, []);

  return {
    supported,
    localState,
    sharing: localState === 'sharing',
    starting: localState === 'starting',
    remoteScreenOn,
    share,
    stop,
    toggle,
    request,
    onEngineEvent,
  };
}
