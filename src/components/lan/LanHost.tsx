import React, { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { useSelector } from 'react-redux';
import type { RootState } from '../../store';
import { useSocket } from '../../contexts/SocketContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useAppLockShown } from '../../lib/appLockState';
import { lanAllowed, useLanAllowed } from '../../lib/lan/allowed';
import { useLanStatus } from '../../lib/lan/hooks';
import { lan } from '../../lib/lan/service';
import { resolveApiBaseUrl } from '../../lib/serverUrl';
import socketService from '../../services/socketService';
import GlassButton from '../glass/GlassButton';
import GlassSheet from '../glass/GlassSheet';
import ProfileImage from '../ProfileImage';
import Modal from '../SystemBarsModal';
import { useKnownPeople } from './useKnownPeople';

const PROBE_MS = 6000;

/** Whether the server answers at all; any answer will do. */
const serverAnswers = async () => {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), PROBE_MS);
  try {
    await fetch(await resolveApiBaseUrl(), { method: 'HEAD', signal: stop.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Connect between phones on one Wi-Fi or hotspot without internet (lib/lan):
 * runs it for the signed-in account and shows the question that makes two
 * phones known to each other. Mounted once, in App.tsx.
 */
export default function LanHost() {
  return lan.supported ? <Running /> : null;
}

const Running = () => {
  const me = useSelector((state: RootState) => state.profile) as any;
  const { isConnected } = useSocket();
  const allowed = useLanAllowed();
  const status = useLanStatus();
  const profileId = String(me?._id || '');
  const name = String(me?.fullName || '');
  const pic = String(me?.profilePic || '');
  const blocked = JSON.stringify((Array.isArray(me?.blockedUsers) ? me.blockedUsers : []).map((one: any) => String(one?._id || one)));

  useEffect(() => void lanAllowed.load(), []);
  useEffect(() => lan.setBlocked(JSON.parse(blocked)), [blocked]);
  useEffect(() => {
    if (!profileId || allowed !== true) return undefined;
    void lan.start({ profileId, name, pic });
    return () => lan.stop();
    // A new name or picture does not start it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, allowed]);
  useEffect(() => lan.updateMe({ profileId, name, pic }), [profileId, name, pic]);
  useEffect(() => lan.setServerOnline(isConnected), [isConnected]);

  // The Wi-Fi changed. A connection to the server over the old network looks
  // alive for up to 45 s; ask the server, so messages do not vanish into it.
  useEffect(() => {
    let last = '';
    let asking = false;
    const off = NetInfo.addEventListener((net) => {
      const now = [net.type, net.isConnected, net.isInternetReachable, (net.details as any)?.ipAddress].join('|');
      if (now === last) return;
      const first = !last;
      last = now;
      lan.networkChanged();
      if (first || asking || !socketService.isSocketConnected()) return;
      asking = true;
      void serverAnswers()
        .then(async (there) => there || serverAnswers())
        .then((there) => {
          asking = false;
          if (!there) socketService.dropDeadConnection();
        });
    });
    return off;
  }, []);

  useEffect(() => {
    lan.setShown(AppState.currentState === 'active');
    const sub = AppState.addEventListener('change', (next) => lan.setShown(next === 'active'));
    return () => sub.remove();
  }, []);

  // Android: friends' phones can still ring and write while the app is off
  // screen. Started while it is on screen, because Android allows it only then.
  const linked = status.remotes.filter((one) => one.linked).length > 0;
  const reachable = status.on && status.network && !isConnected && lan.knownPeople().length > 0;
  useEffect(() => {
    if (Platform.OS === 'android') lan.keepReachable(reachable);
  }, [reachable, linked]);

  return <PairingSheet />;
};

/** Both people look at both phones: the same four digits mean nobody is in between. */
const PairingSheet = () => {
  const { colors } = useTheme();
  const locked = useAppLockShown();
  const { remotes } = useLanStatus();
  const asIKnow = useKnownPeople();
  const remote = remotes.find((one) => one.pairing && one.code && !one.linked && one.person);
  const last = useRef(remote);
  if (remote) last.current = remote;
  const shown = remote || last.current;
  const answer = useCallback((same: boolean) => shown && lan.answer(shown.key, same), [shown]);
  if (!shown?.person) return null;
  const { name, pic } = asIKnow(shown.person);
  const waiting = shown.pairing === 'confirmed';
  return (
    <Modal visible={Boolean(remote) && !locked} transparent animationType="fade" onRequestClose={() => answer(false)}>
      <View style={styles.back}>
        <GlassSheet visible placement="center" contentStyle={styles.sheet}>
          <ProfileImage uri={pic} pixelSize={128} style={styles.face} />
          <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
            {shown.pairing === 'asking' ? `Connecting to ${name}` : `${name} wants to connect without internet`}
          </Text>
          <Text style={[styles.body, { color: colors.text.secondary }]}>Look at both phones. Do they show the same number?</Text>
          <Text style={[styles.code, { color: colors.text.primary }]} accessibilityLabel={shown.code.split('').join(' ')} testID="lan-code">
            {shown.code}
          </Text>
          {waiting ? (
            <Text style={[styles.body, { color: colors.text.secondary }]} testID="lan-waiting">
              Waiting for {name} to say yes...
            </Text>
          ) : null}
          <View style={styles.actions}>
            <GlassButton title={waiting ? 'Cancel' : 'No'} onPress={() => answer(false)} style={styles.action} testID="lan-no" />
            {waiting ? null : <GlassButton title="Yes, same" variant="prominent" onPress={() => answer(true)} style={styles.action} testID="lan-yes" />}
          </View>
          <Text style={[styles.small, { color: colors.text.tertiary }]}>You only do this once with each person.</Text>
        </GlassSheet>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  back: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { alignItems: 'center', paddingHorizontal: 20, paddingVertical: 24, gap: 10 },
  face: { width: 64, height: 64, borderRadius: 32 },
  title: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
  body: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  code: { fontSize: 44, fontWeight: '800', letterSpacing: 10, marginVertical: 6, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 6 },
  action: { flex: 1 },
  small: { fontSize: 12, textAlign: 'center' },
});
