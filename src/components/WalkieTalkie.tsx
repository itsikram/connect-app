import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  DeviceEventEmitter,
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSocket } from '../contexts/SocketContext';
import { WALKIE_HTML } from '../lib/walkieHtml';
import {
  ensureCallMicrophonePermission,
  showCallMicrophonePermissionAlert,
} from '../lib/callMicrophonePermission';
import { WALKIE_EVENTS, WALKIE_OPEN_EVENT, WalkieOpenDetail, linkLabel } from '../lib/walkie';
import { setWalkieActive } from '../lib/walkieSession';
import { isCallBusy } from '../lib/callSession';

type Session = { peerId: string; peerName: string; peerPic: string };
type WalkieState = {
  status: 'idle' | 'joining' | 'waiting' | 'ready' | 'error';
  talking: null | 'me' | 'them';
  error?: string | null;
  peers: { socketId: string; profileId: string; link: string }[];
};
type Invite = { channel: string; from: string; fromName?: string; fromProfilePic?: string };

const avatar = (pic?: string) => (pic ? { uri: pic } : require('../assets/images/default-profile-pic.png'));

/**
 * Walkie-talkie for the whole app (mounted next to AudioCall / VideoCall):
 * a full-screen push-to-talk sheet that can shrink to a pill while you use
 * the app, and the "X wants to talk" invite. The voice runs in a WebView
 * (WebRTC, so it works in Expo Go too): same Wi-Fi -> local network, else
 * internet, else relayed through the server.
 */
export default function WalkieTalkie({ myId }: { myId: string }) {
  const { emit, on, off, isConnected } = useSocket();
  const insets = useSafeAreaInsets();
  const [session, setSession] = useState<Session | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [state, setState] = useState<WalkieState | null>(null);
  const webRef = useRef<WebView<{}>>(null);
  const readyRef = useRef(false);
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;
  const queueRef = useRef<string[]>([]);
  const invitesShown = useRef(new Set<string>());

  const run = useCallback((js: string) => {
    if (!readyRef.current) {
      queueRef.current.push(js);
      return;
    }
    webRef.current?.injectJavaScript(`try{${js}}catch(e){};true;`);
  }, []);

  const call = useCallback(
    (fn: string, ...args: unknown[]) =>
      run(`window.__walkie && window.__walkie.${fn}(${args.map((a) => JSON.stringify(a ?? null)).join(',')});`),
    [run],
  );

  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishStop = useCallback(() => {
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = null;
    emit('walkie:leave', {});
    readyRef.current = false;
    queueRef.current = [];
    setSession(null);
    setState(null);
    setMinimized(false);
  }, [emit]);

  const stop = useCallback(() => {
    if (stopTimer.current) return;
    // The page frees the microphone and leaves at once. Give it a moment to
    // send walkie:leave before it is unmounted; the server also cleans up
    // when the socket disconnects.
    if (sessionRef.current) call('leave');
    stopTimer.current = setTimeout(finishStop, 150);
  }, [call, finishStop]);
  useEffect(
    () => () => {
      if (stopTimer.current) clearTimeout(stopTimer.current);
    },
    [],
  );

  const start = useCallback(
    async (detail: WalkieOpenDetail) => {
      const peerId = String(detail?.peerId || '');
      if (!peerId || peerId === String(myId)) return;
      if (Platform.OS === 'web') {
        Alert.alert('Walkie-talkie', 'Open Connect in your browser to use walkie-talkie on the web.');
        return;
      }
      // A call owns the microphone and speaker: no walkie-talkie during one.
      if (isCallBusy()) {
        Alert.alert('Walkie-talkie', 'Finish your call before using the walkie-talkie.');
        return;
      }
      // A close that is still finishing must end first: it would otherwise
      // close the session that is about to open.
      if (stopTimer.current) finishStop();
      if (sessionRef.current?.peerId === peerId) {
        setMinimized(false);
        return;
      }
      const ok = await ensureCallMicrophonePermission().catch(() => false);
      if (!ok) {
        showCallMicrophonePermissionAlert();
        return;
      }
      if (isCallBusy()) return; // a call started while Android asked
      if (stopTimer.current) finishStop();
      if (sessionRef.current) {
        call('leave');
        readyRef.current = false;
        queueRef.current = [];
      }
      invitesShown.current.delete(peerId);
      setSession({ peerId, peerName: detail.peerName || '', peerPic: detail.peerPic || '' });
      setMinimized(false);
      setState(null);
    },
    [call, finishStop, myId],
  );

  // A call started (placed, ringing or answered): close at once, so the
  // call has the microphone and speaker to itself.
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('communication-session-active', (active: boolean) => {
      if (active && sessionRef.current) stop();
    });
    return () => sub.remove();
  }, [stop]);

  // A new session mounts a fresh WebView (keyed by peer); start it when ready.
  useEffect(() => {
    if (!session) return;
    queueRef.current = [];
    call('start', { peerId: session.peerId, peerName: session.peerName || 'your connect' });
  }, [session, call]);

  // The AI agent neither listens nor talks while the walkie-talkie is open.
  const inSession = Boolean(session);
  useEffect(() => {
    setWalkieActive(inSession);
    return () => setWalkieActive(false);
  }, [inSession]);

  // Socket -> page.
  useEffect(() => {
    const handlers = WALKIE_EVENTS.map((event) => {
      const fn = (payload: unknown) => {
        if (sessionRef.current) call('handle', event, payload);
      };
      on(event, fn);
      return [event, fn] as const;
    });
    const onInvite = (invite: Invite) => {
      if (!invite?.from || sessionRef.current?.peerId === String(invite.from)) return;
      if (isCallBusy()) {
        // In a call: the friend sees "can't talk right now" instead of waiting.
        emit('walkie:decline', { to: invite.from });
        return;
      }
      if (invitesShown.current.has(invite.from)) return;
      invitesShown.current.add(invite.from);
      Alert.alert(
        invite.fromName || 'Walkie-talkie',
        `${invite.fromName || 'Someone'} wants to talk on walkie-talkie.`,
        [
          {
            text: 'Not now',
            style: 'cancel',
            onPress: () => {
              invitesShown.current.delete(invite.from);
              emit('walkie:decline', { to: invite.from });
            },
          },
          {
            text: 'Join',
            onPress: () => {
              invitesShown.current.delete(invite.from);
              start({ peerId: invite.from, peerName: invite.fromName, peerPic: invite.fromProfilePic });
            },
          },
        ],
        { cancelable: false },
      );
    };
    const onInviteCancel = ({ from }: { from?: string } = {}) => {
      // An open Alert can't be closed from code; Join then simply opens an
      // empty channel, which still knocks on them.
      if (from) invitesShown.current.delete(String(from));
    };
    on('walkie:invite', onInvite);
    on('walkie:invite-cancel', onInviteCancel);
    return () => {
      handlers.forEach(([event, fn]) => off(event, fn));
      off('walkie:invite', onInvite);
      off('walkie:invite-cancel', onInviteCancel);
    };
  }, [on, off, emit, call, start]);

  // The server forgets a channel's devices when their socket drops: rejoin.
  const wasConnected = useRef(isConnected);
  useEffect(() => {
    if (isConnected && !wasConnected.current && sessionRef.current) call('rejoin');
    wasConnected.current = isConnected;
  }, [isConnected, call]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(WALKIE_OPEN_EVENT, (detail: WalkieOpenDetail) => {
      start(detail);
    });
    return () => sub.remove();
  }, [start]);

  const onMessage = useCallback(
    (event: WebViewMessageEvent) => {
      let msg: any;
      try {
        msg = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (msg.kind === 'ready') {
        readyRef.current = true;
        const queued = queueRef.current;
        queueRef.current = [];
        queued.forEach((js) => webRef.current?.injectJavaScript(`try{${js}}catch(e){};true;`));
      } else if (msg.kind === 'send' && typeof msg.event === 'string' && msg.event.startsWith('walkie:')) {
        emit(msg.event, msg.payload);
      } else if (msg.kind === 'state') {
        setState(msg.state);
      } else if (msg.kind === 'log' && __DEV__) {
        console.log('[walkie]', ...(msg.args || []));
      }
    },
    [emit],
  );

  const onPageGone = useCallback(() => {
    // The WebView process died (memory): reload it and rejoin.
    readyRef.current = false;
    webRef.current?.reload();
    if (sessionRef.current) {
      const s = sessionRef.current;
      queueRef.current = [];
      run(`window.__walkie && window.__walkie.start(${JSON.stringify({ peerId: s.peerId, peerName: s.peerName })});`);
    }
  }, [run]);

  if (!session) return null;

  const name = session.peerName || 'your connect';
  const first = name.split(' ')[0];
  const talking = state?.talking;
  let status = 'Connecting…';
  if (state?.status === 'ready') status = `Connected · ${linkLabel(state.peers?.[0]?.link)}`;
  else if (state?.status === 'waiting') status = `Waiting for ${first}…`;
  else if (state?.status === 'error') status = state.error || 'Not available';

  return (
    <>
      <View
        style={
          minimized
            ? styles.hiddenWeb
            : [styles.sheet, { paddingTop: insets.top, paddingBottom: insets.bottom }]
        }
        pointerEvents={minimized ? 'none' : 'auto'}
      >
        {!minimized ? (
          <View style={styles.header}>
            <Image source={avatar(session.peerPic)} style={styles.avatar} />
            <View style={styles.headerText}>
              <Text style={styles.name} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.sub} numberOfLines={1}>
                Walkie-talkie · {status}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                call('release');
                setMinimized(true);
              }}
              style={styles.iconBtn}
              accessibilityLabel="Minimize walkie-talkie"
            >
              <Icon name="expand-more" size={26} color="#e7eef1" />
            </TouchableOpacity>
            <TouchableOpacity onPress={stop} style={[styles.iconBtn, styles.leave]} accessibilityLabel="Leave walkie-talkie">
              <Icon name="close" size={24} color="#fff" />
            </TouchableOpacity>
          </View>
        ) : null}
        <WebView
          key={session.peerId}
          ref={webRef}
          source={{ html: WALKIE_HTML, baseUrl: 'https://localhost/' }}
          originWhitelist={['*']}
          javaScriptEnabled
          scrollEnabled={false}
          bounces={false}
          overScrollMode="never"
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          mediaCapturePermissionGrantType="grant"
          style={styles.web}
          onMessage={onMessage}
          onContentProcessDidTerminate={onPageGone}
          onRenderProcessGone={onPageGone}
        />
      </View>
      {minimized ? (
        <TouchableOpacity
          style={[styles.pill, talking === 'them' && styles.pillLive, { bottom: insets.bottom + 80 }]}
          onPress={() => setMinimized(false)}
          accessibilityLabel={`Open walkie-talkie with ${name}`}
        >
          <Icon name={talking === 'them' ? 'volume-up' : 'settings-voice'} size={20} color="#fff" />
          <Text style={styles.pillText} numberOfLines={1}>
            {talking === 'them' ? `${first} is talking` : name}
          </Text>
        </TouchableOpacity>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9000,
    elevation: 30,
    backgroundColor: '#111b21',
  },
  // Kept mounted (audio keeps playing) but out of sight while minimized.
  hiddenWeb: {
    position: 'absolute',
    left: -10,
    top: -10,
    width: 2,
    height: 2,
    opacity: 0.01,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#2a3942' },
  headerText: { flex: 1, minWidth: 0 },
  name: { color: '#e7eef1', fontSize: 16, fontWeight: '600' },
  sub: { color: 'rgba(231,238,241,0.7)', fontSize: 12, marginTop: 2 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  leave: { backgroundColor: '#e11d48' },
  web: { flex: 1, backgroundColor: '#111b21' },
  pill: {
    position: 'absolute',
    right: 14,
    zIndex: 9001,
    elevation: 31,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    maxWidth: '70%',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: '#1f2c34',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  pillLive: { backgroundColor: '#0b6e4f' },
  pillText: { color: '#fff', fontSize: 14, fontWeight: '600', flexShrink: 1 },
});
