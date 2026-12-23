import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, DeviceEventEmitter, Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSettings } from '../../contexts/SettingsContext';
import { useSocket } from '../../contexts/SocketContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import { connectAPI } from '../../lib/api';
import { useAppLockShown } from '../../lib/appLockState';
import { isCallBusy } from '../../lib/callSession';
import { navigate } from '../../lib/navigationService';
import {
  INTRO_DELAY_MS,
  NEARBY_EVENT,
  NEARBY_SETTING_LABEL,
  REPORT_EVERY_MS,
  REPORT_MIN_GAP_MS,
  cleanPerson,
  confirmSeen,
  fetchMode,
  hasLocationPermission,
  isIntroSnoozed,
  modeOf,
  readPosition,
  reportHere,
  requestLocationPermission,
  snoozeIntro,
  type NearbyPerson,
} from '../../lib/nearbyPeople';
import GlassButton from '../glass/GlassButton';
import GlassSurface from '../glass/GlassSurface';
import { useReduceMotion } from '../glass/motion';
import { withAlpha } from '../../theme/glass';
import ProfileImage from '../ProfileImage';
import RelationshipPickerModal from '../RelationshipPickerModal';
import VerifiedName from '../VerifiedName';

const isAppActive = () => AppState.currentState === 'active';

/**
 * People nearby, for the whole signed-in app (mounted once in App.tsx, not in
 * the Google Play version):
 *  - never chosen: asks once, after a while, whether to turn it on;
 *  - on: tells the server where this phone is while the app is open and shows
 *    "<name> is near you" when someone new on Connect is close.
 * See src/lib/nearbyPeople.ts for what is sent and what is not.
 */
export default function NearbyPeopleHost({ myId }: { myId: string }) {
  const { settings, updateSettings } = useSettings();
  const { on, off } = useSocket();
  const { colors } = useTheme();
  const { showError, showInfo, showSuccess } = useToast();
  const appLocked = useAppLockShown();
  const mode = modeOf((settings as any)?.nearbyPeople);

  // The person on screen.
  const [person, setPerson] = useState<NearbyPerson | null>(null);
  const personRef = useRef<NearbyPerson | null>(null);
  personRef.current = person;
  const [intro, setIntro] = useState(false);
  const introRef = useRef(false);
  introRef.current = intro;
  const lockedRef = useRef(appLocked);
  lockedRef.current = appLocked;
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  // Shown in this session already; the server confirmation may still be on its way.
  const shownRef = useRef<Set<string>>(new Set());

  // Another account was switched to: nothing of the previous one stays up.
  useEffect(() => {
    setPerson(null);
    setIntro(false);
    setPicking(false);
    shownRef.current = new Set();
  }, [myId]);

  const offer = useCallback((raw: unknown) => {
    const next = cleanPerson(raw);
    if (!next || next._id === String(myId)) return;
    if (shownRef.current.has(next._id)) return;
    // Busy, locked or not in front: left unconfirmed, so the server offers them again.
    if (personRef.current || introRef.current || lockedRef.current || isCallBusy() || !isAppActive()) return;
    shownRef.current.add(next._id);
    setPerson(next);
    void confirmSeen(next._id);
  }, [myId]);
  const offerRef = useRef(offer);
  offerRef.current = offer;

  // A call started: the popups get out of the way.
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('communication-session-active', (busy: boolean) => {
      if (!busy) return;
      setPerson(null);
      setPicking(false);
      setIntro(false);
    });
    return () => sub.remove();
  }, []);

  // On: report where this phone is while the app is in front.
  useEffect(() => {
    if (mode !== 'on' || !myId) return undefined;
    let stopped = false;
    let running = false;
    let lastReport = 0;

    const report = async () => {
      if (stopped || running || !isAppActive()) return;
      if (Date.now() - lastReport < REPORT_MIN_GAP_MS) return;
      running = true;
      try {
        if (!(await hasLocationPermission())) return;
        const position = await readPosition();
        if (stopped || !position) return;
        lastReport = Date.now();
        const found = await reportHere(position);
        if (!stopped && found) offerRef.current(found);
      } catch {
        /* offline or the server is busy: the next round tries again */
      } finally {
        running = false;
      }
    };

    void report();
    const timer = setInterval(() => void report(), REPORT_EVERY_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void report();
    });
    return () => {
      stopped = true;
      clearInterval(timer);
      sub.remove();
    };
  }, [mode, myId]);

  // On: the other person came near and the server says so at once.
  useEffect(() => {
    if (mode !== 'on' || !myId) return undefined;
    const onPerson = (payload: any = {}) => offerRef.current(payload?.person);
    on(NEARBY_EVENT, onPerson);
    return () => {
      off(NEARBY_EVENT, onPerson);
    };
  }, [mode, myId, on, off]);

  // Turned off (here or on another device): nothing stays on screen.
  useEffect(() => {
    if (mode === 'off') {
      setPerson(null);
      setPicking(false);
    }
    if (mode && mode !== 'ask') setIntro(false);
  }, [mode]);

  // Never chosen: ask once the person has settled in.
  useEffect(() => {
    if (mode !== 'ask' || !myId) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const clear = () => !cancelled && isAppActive() && !isCallBusy() && !lockedRef.current && !personRef.current;
      if (!clear()) return;
      try {
        if (await isIntroSnoozed(myId)) return;
        // The settings kept on the phone can be old.
        if ((await fetchMode()) !== 'ask') return;
      } catch {
        return;
      }
      if (clear()) setIntro(true);
    }, INTRO_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mode, myId]);

  const closeIntro = useCallback(() => {
    void snoozeIntro(myId);
    setIntro(false);
  }, [myId]);

  const answerIntro = useCallback(async (turnOn: boolean) => {
    if (saving) return;
    setSaving(true);
    try {
      // The system's own location question comes first, straight after the tap.
      const allowed = turnOn ? await requestLocationPermission() : false;
      const saved = await updateSettings({ nearbyPeople: turnOn } as any, { undoOnFailure: true });
      if (!saved) {
        showError("That didn't save. Check your connection and try again.");
        return;
      }
      setIntro(false);
      if (!turnOn) return;
      if (allowed) showSuccess('People nearby is on');
      else showInfo('People nearby is on. Allow Location for Connect in your phone settings to use it here.', 6000);
    } finally {
      setSaving(false);
    }
  }, [saving, showError, showInfo, showSuccess, updateSettings]);

  const closePerson = useCallback(() => {
    setPerson(null);
    setPicking(false);
  }, []);

  const viewProfile = useCallback(() => {
    const current = personRef.current;
    if (!current) return;
    closePerson();
    navigate('Home', { screen: 'ConnectProfile', initial: false, params: { connectId: current._id } });
  }, [closePerson]);

  const openSettings = useCallback(() => {
    closePerson();
    navigate('Menu', {
      screen: 'Settings',
      initial: false,
      params: { tab: 'privacy', focus: NEARBY_SETTING_LABEL, focusAt: Date.now() },
    });
  }, [closePerson]);

  const sendRequest = useCallback(async (relationTypes: string[]) => {
    const current = personRef.current;
    if (!current || sending) return;
    setSending(true);
    try {
      const { data } = await connectAPI.sendConnectRequest(current._id, relationTypes);
      showSuccess(
        data?.alreadyConnect
          ? `You and ${current.fullName} are connects`
          : `Connect request sent to ${current.fullName}`,
      );
      closePerson();
    } catch (error: any) {
      showError(error?.response?.data?.message || 'Could not send the connect request');
    } finally {
      setSending(false);
    }
  }, [closePerson, sending, showError, showSuccess]);

  // Behind the app lock nothing shows; it comes back after the unlock.
  if (appLocked || (!person && !intro)) return null;

  if (intro) {
    return (
      <Card colors={colors} onClose={closeIntro} label="People nearby">
        <View style={styles.head}>
          <View style={[styles.iconDisc, { backgroundColor: withAlpha(colors.primary, 0.15) }]}>
            <Icon name="place" size={24} color={colors.primary} />
          </View>
          <View style={styles.text}>
            <Text style={[styles.title, styles.titleBesideClose, { color: colors.text.primary }]}>Meet people near you</Text>
            <Text style={[styles.body, { color: colors.text.secondary }]}>
              Connect can tell you when someone new on Connect is close by, and tell them about you. It uses your
              location while Connect is open. Nobody sees where you are, only that you are nearby.
            </Text>
          </View>
        </View>
        <View style={styles.actions}>
          <GlassButton title="No thanks" disabled={saving} onPress={() => void answerIntro(false)} style={styles.action} />
          <GlassButton
            title="Turn on"
            variant="prominent"
            loading={saving}
            onPress={() => void answerIntro(true)}
            style={styles.action}
          />
        </View>
      </Card>
    );
  }

  if (!person) return null;
  const detail =
    person.mutualConnects > 0
      ? `${person.mutualConnects} ${person.mutualConnects === 1 ? 'connect' : 'connects'} in common`
      : person.username
        ? `@${person.username}`
        : '';

  return (
    <>
      {picking ? null : (
        <Card colors={colors} onClose={closePerson} label={`${person.fullName} is near you`}>
          <View style={styles.eyebrow}>
            <Icon name="place" size={14} color={colors.primary} />
            <Text style={[styles.eyebrowText, { color: colors.primary }]}>New on Connect, near you</Text>
          </View>
          <View style={styles.head}>
            <Pressable
              onPress={viewProfile}
              accessibilityRole="button"
              accessibilityLabel={`View ${person.fullName}'s profile`}
            >
              <ProfileImage uri={person.profilePic} pixelSize={112} style={styles.avatar} />
            </Pressable>
            <View style={styles.text}>
              <VerifiedName
                name={person.fullName}
                verified={person.isVerified}
                numberOfLines={1}
                textStyle={[styles.title, { color: colors.text.primary }]}
              />
              {detail ? (
                <Text style={[styles.body, { color: colors.text.secondary }]} numberOfLines={1}>
                  {detail}
                </Text>
              ) : null}
              {person.bio ? (
                <Text style={[styles.body, { color: colors.text.secondary }]} numberOfLines={2}>
                  {person.bio}
                </Text>
              ) : null}
            </View>
          </View>
          <View style={styles.actions}>
            <GlassButton title="View profile" onPress={viewProfile} style={styles.action} />
            <GlassButton
              title="Connect"
              variant="prominent"
              icon={<Icon name="person-add" size={18} color={colors.onPrimary} />}
              onPress={() => setPicking(true)}
              style={styles.action}
            />
          </View>
          <Pressable onPress={openSettings} hitSlop={8} accessibilityRole="link" style={styles.settings}>
            <Text style={[styles.settingsText, { color: colors.text.secondary }]}>People nearby settings</Text>
          </Pressable>
        </Card>
      )}
      <RelationshipPickerModal
        visible={picking}
        colors={colors}
        loading={sending}
        onCancel={() => setPicking(false)}
        onSubmit={sendRequest}
      />
    </>
  );
}

/** The floating card above the tab bar; it does not block the screen behind it. */
function Card({
  colors,
  onClose,
  label,
  children,
}: {
  colors: any;
  onClose: () => void;
  label: string;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) enter.setValue(1);
    else Animated.spring(enter, { toValue: 1, useNativeDriver: true, friction: 8 }).start();
  }, [enter, reduce]);
  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        { bottom: insets.bottom + 88 },
        { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }] },
      ]}
    >
      {/* Solid: text over whatever screen is behind, and iOS draws no glass on a view that fades in. */}
      <GlassSurface
        variant="card"
        solid
        rim
        shadow="high"
        style={styles.card}
        accessibilityRole="alert"
        accessibilityLabel={label}
        accessibilityLiveRegion="polite"
      >
        {children}
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.close}
        >
          <Icon name="close" size={20} color={colors.text.secondary} />
        </Pressable>
      </GlassSurface>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  card: { width: '100%', maxWidth: 440, borderRadius: 24, padding: 16 },
  close: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
  },
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 12, marginRight: 32 },
  eyebrowText: { fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  iconDisc: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  title: { fontSize: 17, fontWeight: '800', lineHeight: 22 },
  // The question has no line above it, so its title sits beside the close button.
  titleBesideClose: { marginRight: 28 },
  body: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  action: { flex: 1 },
  settings: { alignSelf: 'center', marginTop: 10, paddingVertical: 2, paddingHorizontal: 8 },
  settingsText: { fontSize: 12, textDecorationLine: 'underline' },
});
