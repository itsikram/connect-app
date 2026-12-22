import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  DeviceEventEmitter,
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import GlassSwitch from './glass/GlassSwitch';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
import { isMicBusy } from '../lib/micSession';
import { inviteAction } from '../lib/walkieAutoJoin';
import { useAppLockShown } from '../lib/appLockState';
import { useTheme } from '../contexts/ThemeContext';
import {
  consumeWalkieOpen,
  dismissWalkieInvite,
  getNativeWalkieState,
  hasWalkieService,
  isBatteryUnrestricted,
  onNativeWalkieState,
  onWalkieOpen,
  openBatterySettings,
  walkieAutoJoinBlock,
  walkieHandBack,
  walkieStandby,
  walkieTakeOver,
} from '../lib/walkieNative';

// auto: it joined by itself (Auto join) and the person has not opened it.
type Session = { peerId: string; peerName: string; peerPic: string; auto: boolean };
type WalkieState = {
  status: 'idle' | 'joining' | 'waiting' | 'ready' | 'error';
  talking: null | 'me' | 'them';
  error?: string | null;
  peers: { socketId: string; profileId: string; link: string }[];
  auto?: boolean;
  autoJoin?: boolean | null;
  ended?: string | null;
};
type Invite = { channel: string; from: string; fromName?: string; fromProfilePic?: string; autoJoin?: boolean };
type StartOptions = { auto?: boolean; minimized?: boolean };

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
// Shown once per phone: phones that close background apps need Connect left
// out of battery saving for the walkie-talkie to work with the app closed.
const BATTERY_TIP_KEY = 'walkie_battery_tip_v1';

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
  const { isDarkMode } = useTheme();
  const palette = isDarkMode ? DARK : LIGHT;
  // Nothing of the walkie-talkie opens over the app lock.
  const locked = useAppLockShown();
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const [session, setSession] = useState<Session | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [batteryTip, setBatteryTip] = useState(false);
  // The background service has a session (app was closed or in the background).
  const [nativeActive, setNativeActive] = useState(false);
  // The session is on its way to the background service: not ours to restart.
  const handingOver = useRef(false);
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
  // quiet: it ended by itself or moves to the background service, so the
  // server is not told "the person left" (which would stop auto joining).
  const finishStop = useCallback(
    (quiet = false, keepService = false) => {
      if (stopTimer.current) clearTimeout(stopTimer.current);
      stopTimer.current = null;
      emit('walkie:leave', quiet ? { idle: true } : {});
      readyRef.current = false;
      queueRef.current = [];
      // The service that kept the app alive for this session can go.
      if (!keepService && sessionRef.current) walkieHandBack();
      setSession(null);
      setState(null);
      setMinimized(false);
    },
    [emit],
  );

  const stop = useCallback(
    (quiet = false) => {
      if (stopTimer.current) return;
      // The page frees the microphone and leaves at once. Give it a moment to
      // send walkie:leave before it is unmounted; the server also cleans up
      // when the socket disconnects.
      if (sessionRef.current) call('leave', quiet);
      stopTimer.current = setTimeout(() => finishStop(quiet), 150);
    },
    [call, finishStop],
  );
  useEffect(
    () => () => {
      if (stopTimer.current) clearTimeout(stopTimer.current);
    },
    [],
  );

  // options.auto: it joins by itself on an invite from someone the person
  // joined with before. It only listens, as a small pill: no question, no
  // microphone (that is asked for and opened by the talk button).
  const start = useCallback(
    async (detail: WalkieOpenDetail, options: StartOptions = {}) => {
      const auto = options.auto === true;
      const peerId = String(detail?.peerId || '');
      if (!peerId || peerId === String(myId)) return;
      if (Platform.OS === 'web') {
        if (!auto) Alert.alert('Walkie-talkie', 'Open Connect in your browser to use walkie-talkie on the web.');
        return;
      }
      // A call owns the microphone and speaker: no walkie-talkie during one.
      if (isCallBusy()) {
        if (!auto) Alert.alert('Walkie-talkie', 'Finish your call before using the walkie-talkie.');
        return;
      }
      // A close that is still finishing must end first: it would otherwise
      // close the session that is about to open.
      if (stopTimer.current) finishStop();
      if (sessionRef.current?.peerId === peerId) {
        if (auto) return;
        call('adopt');
        setSession(current => (current ? { ...current, auto: false } : current));
        setMinimized(false);
        return;
      }
      if (auto && sessionRef.current) return; // never swaps a session by itself
      if (!auto) {
        const ok = await ensureCallMicrophonePermission().catch(() => false);
        if (!ok) {
          showCallMicrophonePermissionAlert();
          return;
        }
        if (isCallBusy()) return; // a call started while Android asked
      }
      if (stopTimer.current) finishStop();
      if (sessionRef.current) {
        call('leave');
        readyRef.current = false;
        queueRef.current = [];
      }
      invitesShown.current.delete(peerId);
      dismissWalkieInvite(String(myId), peerId);
      setSession({ peerId, peerName: detail.peerName || '', peerPic: detail.peerPic || '', auto });
      setMinimized(auto || options.minimized === true);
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
  const sessionPeerId = session?.peerId;
  useEffect(() => {
    const current = sessionRef.current;
    if (!current) return;
    queueRef.current = [];
    call('start', {
      peerId: current.peerId,
      peerName: current.peerName || 'your connect',
      auto: current.auto,
      light: !isDarkMode,
    });
    // Android: a service keeps the app alive from now on, and carries the
    // session on when the app leaves the screen.
    walkieStandby({ accountId: String(myId), peerId: current.peerId, peerName: current.peerName, peerPic: current.peerPic });
    // Only a new person starts a new page (not opening a pill, not the theme).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionPeerId, call, myId]);
  useEffect(() => {
    if (sessionRef.current) call('setLight', !isDarkMode);
  }, [isDarkMode, call]);

  // The AI agent neither listens nor talks while the walkie-talkie is open,
  // here or in the background service.
  const inSession = Boolean(session) || nativeActive;
  useEffect(() => {
    setWalkieActive(inSession);
    return () => setWalkieActive(false);
  }, [inSession]);

  // ---- Android: the background service ---------------------------------

  // The app comes (back) on screen while the service has the session (it
  // joined from a push, or took over when the app left): take it back.
  const takeBack = useCallback(async () => {
    if (!hasWalkieService() || handingOver.current) return;
    const native = await getNativeWalkieState();
    setNativeActive(Boolean(native && !native.standby));
    if (!native || native.standby || lockedRef.current) return;
    // Another account's session stays where it is: this app shows one account.
    if (native.accountId && native.accountId !== String(myId)) return;
    if (AppState.currentState !== 'active' || sessionRef.current) return;
    walkieHandBack();
    setNativeActive(false);
    await wait(500); // the service leaves first: one device per person
    if (AppState.currentState !== 'active' || sessionRef.current || isCallBusy()) return;
    start(
      { peerId: native.peerId, peerName: native.peerName, peerPic: native.peerPic },
      { auto: native.auto, minimized: true },
    );
  }, [myId, start]);

  // The app leaves the screen: its page stops with it, so the service
  // carries the session on (listening; Talk and Leave on its notification).
  const handOver = useCallback(async () => {
    const current = sessionRef.current;
    if (!current || !hasWalkieService() || handingOver.current) return;
    handingOver.current = true;
    const target = { accountId: String(myId), peerId: current.peerId, peerName: current.peerName, peerPic: current.peerPic };
    // Android pauses the app's JavaScript timers as soon as it is in the
    // background, so nothing here may wait on setTimeout: a page waiting for
    // a timer would stay in the channel next to the service (two devices, and
    // the friend's voice played twice) until the app came back.
    try {
      if (current.auto) {
        // Joined by itself: the page leaves first, then the service joins the
        // same way (and is turned away if the session is over).
        call('leave', true);
        finishStop(true, true);
        await walkieTakeOver(target, true);
      } else {
        // The person's own session: the service starts, then the page leaves
        // at once; the service joins as their own choice a moment later.
        const ok = await walkieTakeOver(target, false);
        if (sessionRef.current?.peerId === current.peerId) {
          call('leave', true);
          finishStop(true, ok);
        }
      }
    } finally {
      handingOver.current = false;
      if (AppState.currentState === 'active') takeBack();
    }
  }, [call, finishStop, myId, takeBack]);

  useEffect(() => {
    if (!hasWalkieService()) return undefined;
    const sub = AppState.addEventListener('change', next => {
      if (next === 'background') handOver();
      else if (next === 'active') takeBack();
    });
    const offState = onNativeWalkieState(native => setNativeActive(Boolean(native && !native.standby)));
    takeBack();
    return () => {
      sub.remove();
      offState();
    };
  }, [handOver, takeBack]);
  useEffect(() => {
    if (!locked) takeBack();
  }, [locked, takeBack]);

  // A walkie-talkie notification opened the app: open it with that person.
  useEffect(() => {
    if (!hasWalkieService()) return undefined;
    const open = (target: { accountId?: string; peerId?: string; peerName?: string; peerPic?: string } | null) => {
      if (!target?.peerId) return;
      if (target.accountId && target.accountId !== String(myId)) return;
      start({ peerId: target.peerId, peerName: target.peerName, peerPic: target.peerPic });
    };
    consumeWalkieOpen().then(open);
    return onWalkieOpen(open);
  }, [myId, start]);

  // Once, for people who use the walkie-talkie: phones that close background
  // apps need Connect left out of battery saving.
  useEffect(() => {
    if (!session || minimized || !hasWalkieService()) return;
    let cancelled = false;
    (async () => {
      if (await AsyncStorage.getItem(BATTERY_TIP_KEY).catch(() => '1')) return;
      if (await isBatteryUnrestricted()) return;
      if (!cancelled) setBatteryTip(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [session, minimized]);
  const closeBatteryTip = useCallback((open: boolean) => {
    setBatteryTip(false);
    AsyncStorage.setItem(BATTERY_TIP_KEY, '1').catch(() => {});
    if (open) openBatterySettings();
  }, []);

  // Socket -> page.
  useEffect(() => {
    const handlers = WALKIE_EVENTS.map((event) => {
      const fn = (payload: unknown) => {
        if (sessionRef.current) call('handle', event, payload);
      };
      on(event, fn);
      return [event, fn] as const;
    });
    const onInvite = async (invite: Invite) => {
      if (!invite?.from) return;
      // Not on screen: Android's service deals with it from the push (it can
      // play with the app in the background; this page cannot).
      if (hasWalkieService() && AppState.currentState !== 'active') return;
      // Behind the app lock nothing opens; they can ask again.
      if (lockedRef.current) return;
      const decide = (canPlaySound: boolean) =>
        inviteAction({
          from: String(invite.from),
          autoJoin: invite.autoJoin,
          sessionPeerId: sessionRef.current?.peerId,
          callBusy: isCallBusy(),
          micBusy: isMicBusy(),
          canPlaySound,
          locked: lockedRef.current,
        });
      let action = decide(true);
      if (action === 'join') {
        // Silent, Do Not Disturb or a message being read out: ask instead.
        action = decide((await walkieAutoJoinBlock()) === '');
      }
      if (action === 'ignore') return;
      if (action === 'decline') {
        // In a call: the friend sees "can't talk right now" instead of waiting.
        emit('walkie:decline', { to: invite.from });
        return;
      }
      if (action === 'join') {
        start({ peerId: invite.from, peerName: invite.fromName, peerPic: invite.fromProfilePic }, { auto: true });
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
        if (msg.state?.status === 'idle' && msg.state?.ended) {
          // It closed by itself: the other person left, or the server did
          // not let this device join by itself.
          finishStop(true);
          return;
        }
        setState(msg.state);
      } else if (msg.kind === 'log' && __DEV__) {
        console.log('[walkie]', ...(msg.args || []));
      }
    },
    [emit, finishStop],
  );

  const onPageGone = useCallback(() => {
    // The WebView process died (memory): reload it and rejoin.
    readyRef.current = false;
    webRef.current?.reload();
    if (sessionRef.current) {
      const s = sessionRef.current;
      queueRef.current = [];
      run(
        `window.__walkie && window.__walkie.start(${JSON.stringify({ peerId: s.peerId, peerName: s.peerName, auto: s.auto, light: !isDarkMode })});`,
      );
    }
  }, [run, isDarkMode]);

  const openPill = useCallback(() => {
    // Opened by the person: from here on it is theirs and stays open.
    call('adopt');
    setSession(current => (current ? { ...current, auto: false } : current));
    setMinimized(false);
    ensureCallMicrophonePermission().catch(() => false);
  }, [call]);

  // Behind the app lock the session keeps playing, but shows nothing.
  if (!session) return null;
  const hidden = minimized || locked;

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
          hidden
            ? styles.hiddenWeb
            : [styles.sheet, { paddingTop: insets.top, paddingBottom: insets.bottom, backgroundColor: palette.bg }]
        }
        pointerEvents={hidden ? 'none' : 'auto'}
      >
        {!hidden ? (
          <View style={[styles.header, { borderBottomColor: palette.line }]}>
            <Image source={avatar(session.peerPic)} style={styles.avatar} />
            <View style={styles.headerText}>
              <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                {name}
              </Text>
              <Text style={[styles.sub, { color: palette.sub }]} numberOfLines={1}>
                Walkie-talkie · {status}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                call('release');
                setMinimized(true);
              }}
              style={[styles.iconBtn, { backgroundColor: palette.chip }]}
              accessibilityLabel="Minimize walkie-talkie"
            >
              <Icon name="expand-more" size={26} color={palette.text} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => stop()}
              style={[styles.iconBtn, styles.leave]}
              accessibilityLabel="Leave walkie-talkie"
            >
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
          style={[styles.web, { backgroundColor: palette.bg }]}
          onMessage={onMessage}
          onContentProcessDidTerminate={onPageGone}
          onRenderProcessGone={onPageGone}
        />
        {!hidden && typeof state?.autoJoin === 'boolean' ? (
          <View style={[styles.autoRow, { backgroundColor: palette.chip }]}>
            <View style={styles.autoText}>
              <Text style={[styles.autoTitle, { color: palette.text }]}>Auto join</Text>
              <Text style={[styles.autoHelp, { color: palette.sub }]}>
                {state.autoJoin
                  ? `Joins by itself when ${first} starts, also when Connect is closed. You only talk when you press the button.`
                  : `You are asked each time ${first} wants to talk.`}
              </Text>
            </View>
            <GlassSwitch
              value={state.autoJoin}
              onValueChange={value => call('setAutoJoin', value)}
              trackColor={{ false: palette.track, true: '#0790B0' }}
              thumbColor="#ffffff"
              accessibilityLabel={`Auto join with ${name}`}
            />
          </View>
        ) : null}
        {!hidden && batteryTip ? (
          <View style={[styles.tip, { backgroundColor: palette.chip }]}>
            <Text style={[styles.autoHelp, { color: palette.text }]}>
              Some phones close apps in the background to save battery. To hear {first} when Connect is closed, allow
              Connect to run in the background: Battery, then "No restrictions".
            </Text>
            <View style={styles.tipActions}>
              <TouchableOpacity onPress={() => closeBatteryTip(false)} style={styles.tipBtn}>
                <Text style={[styles.tipBtnText, { color: palette.sub }]}>Not now</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => closeBatteryTip(true)} style={styles.tipBtn}>
                <Text style={[styles.tipBtnText, { color: '#0790B0' }]}>Open settings</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </View>
      {minimized && !locked ? (
        <TouchableOpacity
          style={[styles.pill, talking === 'them' && styles.pillLive, { bottom: insets.bottom + 80 }]}
          onPress={openPill}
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

const DARK = { bg: '#111b21', text: '#e7eef1', sub: 'rgba(231,238,241,0.7)', line: 'rgba(255,255,255,0.12)', chip: 'rgba(255,255,255,0.08)', track: 'rgba(255,255,255,0.25)' };
const LIGHT = { bg: '#f4f7f8', text: '#10242c', sub: 'rgba(16,36,44,0.7)', line: 'rgba(16,36,44,0.12)', chip: 'rgba(16,36,44,0.07)', track: 'rgba(16,36,44,0.28)' };

const styles = StyleSheet.create({
  autoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
  },
  autoText: { flex: 1, minWidth: 0 },
  autoTitle: { fontSize: 15, fontWeight: '600' },
  autoHelp: { fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  tip: { marginHorizontal: 16, marginBottom: 12, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4, borderRadius: 14 },
  tipActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  tipBtn: { paddingHorizontal: 10, paddingVertical: 10 },
  tipBtnText: { fontSize: 14, fontWeight: '600' },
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
