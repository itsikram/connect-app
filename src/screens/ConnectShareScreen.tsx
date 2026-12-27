import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useSelector } from 'react-redux';
import type { RootState } from '../store';
import { connectAPI } from '../lib/api';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import ScreenHeader from '../components/ScreenHeader';
import GlassIconButton from '../components/glass/GlassIconButton';
import useConnectShare from '../hooks/useConnectShare';
import {
  addSharedFiles,
  cancelTransfer,
  clearFinished,
  clearHistory,
  closeShareScreen,
  dismissNeedNetwork,
  dismissTapped,
  openReceived,
  openShareScreen,
  pickFiles,
  recheckNfc,
  removeFile,
  clearSelection,
  sendLive,
  sendNearby,
  sendNeedNetworkLive,
  setVisibility,
  shareNative,
} from '../lib/connectShare/engine';
import { firstName, formatBytes, type NearbyDevice, type Person } from '../lib/connectShare/model';
import { isIphone, type PickedFile } from '../lib/connectShare/native';
import { Avatar, Button, useShareColors } from '../components/connectShare/ui';
import FileTray from '../components/connectShare/FileTray';
import ShareRadar from '../components/connectShare/ShareRadar';
import NearbyList from '../components/connectShare/NearbyList';
import NfcTapCard from '../components/connectShare/NfcTapCard';
import NetworkBanner from '../components/connectShare/NetworkBanner';
import TransferList from '../components/connectShare/TransferList';
import NeedNetworkSheet from '../components/connectShare/NeedNetworkSheet';
import VisibilitySheet, { VISIBILITY_OPTIONS } from '../components/connectShare/VisibilitySheet';

type Tab = 'nearby' | 'online';
type ConnectPerson = {
  _id: string;
  fullName?: string;
  username?: string;
  profilePic?: string;
  user?: { firstName?: string; surname?: string } | null;
};

const nameOf = (person: ConnectPerson) =>
  person.fullName ||
  [person.user?.firstName, person.user?.surname].filter(Boolean).join(' ') ||
  person.username ||
  'Connect';

/** Leave receive mode this long after the app goes to the background. */
const BACKGROUND_GRACE_MS = 3 * 60 * 1000;

/**
 * Menu → Connect Share. Nearby: phones close by (same Wi-Fi or hotspot, or a
 * tap of NFC) show up with their owner's profile; files go phone to phone
 * over the local network. Online: to a connect anywhere, through the server.
 */
export default function ConnectShareScreen() {
  const tabBarScroll = useTabBarScroll();
  const c = useShareColors();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const share = useConnectShare();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>(route.params?.tab === 'online' ? 'online' : 'nearby');
  const [showVisibility, setShowVisibility] = useState(false);
  const [busy, setBusy] = useState<string[]>([]);

  // Receive mode while the screen is in front (and a short while in the background,
  // e.g. while picking files).
  useFocusEffect(
    useCallback(() => {
      let open = true;
      let timer: ReturnType<typeof setTimeout> | null = null;
      openShareScreen();
      const sub = AppState.addEventListener('change', (next) => {
        if (next === 'active') {
          if (timer) clearTimeout(timer);
          timer = null;
          if (!open) {
            open = true;
            openShareScreen();
          } else {
            recheckNfc();
          }
        } else if (next === 'background' && open && !timer) {
          timer = setTimeout(() => {
            timer = null;
            open = false;
            closeShareScreen();
          }, BACKGROUND_GRACE_MS);
        }
      });
      return () => {
        sub.remove();
        if (timer) clearTimeout(timer);
        if (open) closeShareScreen();
        open = false;
      };
    }, []),
  );

  // Shared from another app (components/ShareTargetSheet.tsx).
  const sharedFiles: PickedFile[] | undefined = route.params?.files;
  useEffect(() => {
    if (Array.isArray(sharedFiles) && sharedFiles.length) {
      addSharedFiles(sharedFiles);
      navigation.setParams?.({ files: undefined });
    }
  }, [sharedFiles, navigation]);

  const onSendNearby = useCallback(async (device: NearbyDevice) => {
    setBusy((keys) => [...keys, device.key]);
    try {
      await sendNearby(device);
    } finally {
      setBusy((keys) => keys.filter((key) => key !== device.key));
    }
  }, []);

  const files = share.selection;
  const total = files.reduce((n, f) => n + f.size, 0);
  const localNet = share.network ? ['wifi', 'hotspot', 'ethernet'].includes(share.network.type) : false;
  const visibility = VISIBILITY_OPTIONS.find((o) => o.value === share.visibility) || VISIBILITY_OPTIONS[0];
  const radarSize = Math.min(width - 32, 340);
  const need = share.needNetwork;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: c.background }]}>
      <StatusBar barStyle={c.isDarkMode ? 'light-content' : 'dark-content'} />
      <ScreenHeader
        title="Connect Share"
        subtitle={files.length ? `${files.length} ${files.length === 1 ? 'item' : 'items'} · ${formatBytes(total)}` : 'Send files nearby or online'}
        right={
          <GlassIconButton onPress={() => setShowVisibility(true)} accessibilityLabel={`Who can see you: ${visibility.title}`}>
            <Icon name={visibility.icon} size={20} color={c.text} />
          </GlassIconButton>
        }
      />
      <ScrollView {...tabBarScroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Tabs tab={tab} onChange={setTab} />
        <FileTray files={files} onPick={pickFiles} onRemove={removeFile} onClear={clearSelection} />
        {tab === 'nearby' ? (
          <NearbyTab share={share} radarSize={radarSize} localNet={localNet} busy={busy} onSend={onSendNearby} />
        ) : (
          <OnlineTab canSend={files.length > 0} socketOnline={share.socketOnline} supported={share.supported} />
        )}
        <TransferList
          transfers={share.transfers}
          history={share.history}
          onCancel={cancelTransfer}
          onOpen={openReceived}
          onClearFinished={clearFinished}
          onClearHistory={clearHistory}
        />
        {tab === 'nearby' && share.supported ? (
          <Pressable
            onPress={() => setShowVisibility(true)}
            style={({ pressed }) => [styles.visibility, { borderColor: c.border }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={`You appear as ${share.me?.name || 'you'} on ${share.deviceName}. Visible to ${visibility.title}. Change`}
          >
            <Icon name={visibility.icon} size={18} color={c.muted} />
            <Text style={[styles.visibilityText, { color: c.muted }]} numberOfLines={2}>
              You appear as <Text style={{ color: c.text, fontWeight: '700' }}>{share.me?.name || 'you'}</Text> ·{' '}
              {share.deviceName}. Visible to {visibility.title.toLowerCase()}.
            </Text>
            <Icon name="chevron-right" size={20} color={c.muted} />
          </Pressable>
        ) : null}
      </ScrollView>

      {showVisibility ? (
        <VisibilitySheet value={share.visibility} onChange={setVisibility} onClose={() => setShowVisibility(false)} />
      ) : null}
      {need ? (
        <NeedNetworkSheet
          need={need}
          me={share.me}
          network={share.network}
          canSendLive={Boolean(need.target.profileId) && (need.target.connect || need.target.own) && share.socketOnline}
          onWifi={isIphone ? undefined : () => shareNative.openSettings('wifi')}
          onHotspot={isIphone ? undefined : () => shareNative.openSettings('hotspot')}
          onSettings={isIphone ? () => shareNative.openSettings('wifi') : undefined}
          onSendLive={sendNeedNetworkLive}
          onCancel={dismissNeedNetwork}
        />
      ) : null}
    </SafeAreaView>
  );
}

function Tabs({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  const c = useShareColors();
  const items: { value: Tab; label: string; icon: string }[] = [
    { value: 'nearby', label: 'Nearby', icon: 'wifi-tethering' },
    { value: 'online', label: 'Online', icon: 'public' },
  ];
  return (
    <View style={[styles.tabs, { backgroundColor: c.card, borderColor: c.border }]} accessibilityRole="tablist">
      {items.map((item) => {
        const selected = item.value === tab;
        return (
          <Pressable
            key={item.value}
            onPress={() => onChange(item.value)}
            style={[styles.tab, selected && { backgroundColor: c.primary }]}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={item.value === 'nearby' ? 'Nearby: phones close to you' : 'Online: connects anywhere'}
          >
            <Icon name={item.icon} size={17} color={selected ? c.onPrimary : c.muted} />
            <Text style={[styles.tabText, { color: selected ? c.onPrimary : c.muted }]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function NearbyTab({
  share,
  radarSize,
  localNet,
  busy,
  onSend,
}: {
  share: ReturnType<typeof useConnectShare>;
  radarSize: number;
  localNet: boolean;
  busy: string[];
  onSend: (device: NearbyDevice) => void;
}) {
  const c = useShareColors();
  if (!share.supported) {
    return (
      <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
        <Icon name="phone-android" size={28} color={c.primary} />
        <Text style={[styles.cardTitle, { color: c.text }]}>Update Connect to share nearby</Text>
        <Text style={[styles.cardText, { color: c.muted }]}>
          This version of Connect cannot send files phone to phone. Install the latest Connect app.
        </Text>
      </View>
    );
  }
  const tapped = share.tapped;
  const canSend = share.selection.length > 0;
  return (
    <View style={styles.section}>
      <NetworkBanner
        network={share.network}
        onWifi={isIphone ? undefined : () => shareNative.openSettings('wifi')}
        onHotspot={isIphone ? undefined : () => shareNative.openSettings('hotspot')}
      />
      {tapped ? (
        <View style={[styles.tapped, { backgroundColor: tapped.failed ? c.warnTint : c.tint }]} accessibilityLiveRegion="polite">
          {tapped.failed ? (
            <Icon name="wifi-off" size={20} color={c.warning} />
          ) : (
            <ActivityIndicator size="small" color={c.primary} />
          )}
          <View style={styles.tappedTexts}>
            <Text style={[styles.tappedTitle, { color: c.text }]}>
              {tapped.failed ? `${firstName(tapped.from.name)}'s phone can't reach yours` : `${firstName(tapped.from.name)} tapped your phone`}
            </Text>
            <Text style={[styles.tappedText, { color: c.muted }]}>
              {tapped.failed
                ? 'Join the same Wi-Fi, or one of you turns on a hotspot for the other. Then tap again.'
                : 'Waiting for their files…'}
            </Text>
            {tapped.failed ? (
              <View style={styles.tappedActions}>
                <Button label="Wi-Fi" icon="wifi" variant="secondary" onPress={() => shareNative.openSettings('wifi')} style={styles.small} />
                <Button label="Hotspot" icon="wifi-tethering" variant="secondary" onPress={() => shareNative.openSettings('hotspot')} style={styles.small} />
              </View>
            ) : null}
          </View>
          <Pressable onPress={dismissTapped} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dismiss">
            <Icon name="close" size={18} color={c.muted} />
          </Pressable>
        </View>
      ) : null}
      <ShareRadar
        me={share.me}
        deviceName={share.deviceName}
        devices={share.nearby}
        searching={share.active}
        onPick={onSend}
        size={radarSize}
      />
      <View style={styles.listHead}>
        <Text style={[styles.listTitle, { color: c.muted }]} accessibilityRole="header">
          {share.nearby.length ? `NEARBY · ${share.nearby.length}` : 'NEARBY'}
        </Text>
        {!canSend && share.nearby.length ? (
          <Text style={[styles.listHint, { color: c.muted }]}>Pick files to send</Text>
        ) : null}
      </View>
      {share.nearby.length ? (
        <NearbyList devices={share.nearby} canSend={canSend} busy={busy} onSend={onSend} />
      ) : (
        <View style={styles.empty}>
          <Text style={[styles.emptyTitle, { color: c.text }]}>Looking for phones near you…</Text>
          <Text style={[styles.emptyText, { color: c.muted }]}>
            {isIphone
              ? localNet
                ? 'Ask them to open Connect Share. Phones on the same Wi-Fi show up here with their profile while both have the internet.'
                : 'Join a Wi-Fi or Personal Hotspot to find phones on it.'
              : localNet
                ? 'Ask them to open Connect Share. Phones on the same Wi-Fi or hotspot show up here with their profile.'
                : 'Join a Wi-Fi or hotspot to find phones on it, or tap phones together with NFC.'}
          </Text>
          {isIphone && localNet ? (
            <Pressable
              onPress={() => shareNative.openSettings('wifi')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Nobody showing up? Check that Local Network is on for Connect in Settings"
            >
              <Text style={[styles.emptyLink, { color: c.primary }]}>Nobody showing up? Check Local Network in Settings</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      <NfcTapCard nfc={share.nfc} sending={canSend} onTurnOn={() => shareNative.openSettings('nfc')} />
    </View>
  );
}

function OnlineTab({ canSend, socketOnline, supported }: { canSend: boolean; socketOnline: boolean; supported: boolean }) {
  const c = useShareColors();
  const navigation = useNavigation<any>();
  const myId = useSelector((s: RootState) => (s.profile as any)?._id as string | undefined);
  const onlineIds = useSelector((s: RootState) => s.presence.activeConnects);
  const [people, setPeople] = useState<ConnectPerson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const sentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!myId) return;
    setFailed(false);
    try {
      const res: any = await connectAPI.getConnectList(myId);
      const seen = new Set([String(myId)]);
      setPeople(
        (Array.isArray(res?.data) ? (res.data as ConnectPerson[]) : []).filter((person) => {
          const id = String(person?._id || '');
          if (!id || seen.has(id)) return false;
          seen.add(id);
          return true;
        }),
      );
    } catch {
      setFailed(true);
    }
  }, [myId]);

  useEffect(() => {
    load();
    return () => {
      if (sentTimer.current) clearTimeout(sentTimer.current);
    };
  }, [load]);

  const online = useMemo(() => new Set((onlineIds || []).map(String)), [onlineIds]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (people || [])
      .filter((person) => !q || nameOf(person).toLowerCase().includes(q))
      .sort(
        (a, b) =>
          Number(online.has(String(b._id))) - Number(online.has(String(a._id))) || nameOf(a).localeCompare(nameOf(b)),
      );
  }, [people, query, online]);

  const send = (person: ConnectPerson) => {
    const target: Person = { profileId: String(person._id), name: nameOf(person), profilePic: person.profilePic, username: person.username };
    sendLive(target);
    setSentTo(target.profileId);
    if (sentTimer.current) clearTimeout(sentTimer.current);
    sentTimer.current = setTimeout(() => setSentTo(null), 2500);
  };

  return (
    <View style={styles.section}>
      <View style={[styles.info, { backgroundColor: c.tint }]}>
        <Icon name="security" size={18} color={c.primary} />
        <Text style={[styles.infoText, { color: c.text }]}>
          Send to a connect anywhere. Files pass through Connect's server straight to their phone and are not kept.
        </Text>
      </View>
      {!socketOnline ? (
        <View style={[styles.info, { backgroundColor: c.warnTint }]}>
          <Icon name="cloud" size={18} color={c.warning} />
          <Text style={[styles.infoText, { color: c.text }]}>You are offline. Online sharing needs the internet.</Text>
        </View>
      ) : null}
      {!supported ? (
        <View style={[styles.info, { backgroundColor: c.warnTint }]}>
          <Icon name="phone-android" size={18} color={c.warning} />
          <Text style={[styles.infoText, { color: c.text }]}>Sending files needs the latest Connect app.</Text>
        </View>
      ) : null}
      {people?.length ? (
        <TextInput
          style={[styles.search, { backgroundColor: c.card, borderColor: c.border, color: c.text }]}
          placeholder="Search your connects"
          placeholderTextColor={c.muted}
          accessibilityLabel="Search your connects"
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
        />
      ) : null}
      {failed ? (
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: c.muted }]}>Your connects could not be loaded.</Text>
          <Button label="Try again" icon="refresh" variant="secondary" onPress={load} />
        </View>
      ) : people === null ? (
        <ActivityIndicator style={styles.loading} color={c.primary} />
      ) : people.length === 0 ? (
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: c.muted }]}>Online sharing is for your connects.</Text>
          <Button label="Find connects" icon="people" variant="secondary" onPress={() => navigation.navigate('Connects')} />
        </View>
      ) : (
        <View style={[styles.people, { backgroundColor: c.card, borderColor: c.border }]}>
          {shown.map((person, index) => {
            const id = String(person._id);
            const isOnline = online.has(id);
            const name = nameOf(person);
            const can = canSend && isOnline && socketOnline && supported;
            return (
              <View
                key={id}
                style={[styles.person, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }]}
              >
                <View>
                  <Avatar uri={person.profilePic} name={name} size={44} />
                  {isOnline ? <View style={[styles.dot, { backgroundColor: c.success, borderColor: c.card }]} /> : null}
                </View>
                <View style={styles.personTexts}>
                  <Text style={[styles.personName, { color: c.text }]} numberOfLines={1}>
                    {name}
                  </Text>
                  <Text style={[styles.personState, { color: isOnline ? c.success : c.muted }]}>
                    {isOnline ? 'Online' : 'Offline'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => send(person)}
                  disabled={!can || sentTo === id}
                  style={({ pressed }) => [styles.sendSmall, { backgroundColor: can ? c.primary : c.border }, pressed && { opacity: 0.8 }]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    !canSend ? 'Pick files first to send' : !isOnline ? `${name} is offline` : `Send to ${name} over the internet`
                  }
                  accessibilityState={{ disabled: !can }}
                  hitSlop={6}
                >
                  <Icon name={sentTo === id ? 'check' : 'send'} size={16} color={can ? c.onPrimary : c.muted} />
                  <Text style={[styles.sendSmallText, { color: can ? c.onPrimary : c.muted }]}>{sentTo === id ? 'Asked' : 'Send'}</Text>
                </Pressable>
              </View>
            );
          })}
          {!shown.length ? (
            <Text style={[styles.emptyText, styles.noMatch, { color: c.muted }]}>No connect matches “{query.trim()}”.</Text>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  // Same spacing as the other menu screens; the tab bar floats over the end.
  content: { padding: 16, paddingBottom: 110, gap: 12 },
  tabs: { flexDirection: 'row', borderWidth: 1, borderRadius: 999, padding: 4 },
  tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 999, minHeight: 40 },
  tabText: { fontSize: 14.5, fontWeight: '700' },
  section: { gap: 12 },
  card: { borderWidth: 1, borderRadius: 18, padding: 18, alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  cardText: { fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  tapped: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 16, padding: 12 },
  tappedTexts: { flex: 1, gap: 2 },
  tappedTitle: { fontSize: 14.5, fontWeight: '700' },
  tappedText: { fontSize: 13, lineHeight: 18 },
  tappedActions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  small: { minHeight: 36, paddingHorizontal: 12 },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  listTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8 },
  listHint: { fontSize: 12.5 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 12 },
  emptyTitle: { fontSize: 15, fontWeight: '700' },
  emptyText: { fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  emptyLink: { fontSize: 13.5, fontWeight: '600', textAlign: 'center', marginTop: 6 },
  visibility: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 14 },
  visibilityText: { flex: 1, fontSize: 13, lineHeight: 18 },
  info: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: 14, padding: 12 },
  infoText: { flex: 1, fontSize: 13.5, lineHeight: 19 },
  search: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, minHeight: 44, fontSize: 15 },
  loading: { marginVertical: 24 },
  people: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 12 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 66, paddingVertical: 10 },
  dot: { position: 'absolute', right: 0, bottom: 0, width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  personTexts: { flex: 1, minWidth: 0 },
  personName: { fontSize: 15, fontWeight: '700' },
  personState: { fontSize: 12.5, marginTop: 1 },
  sendSmall: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 12, minHeight: 36 },
  sendSmallText: { fontSize: 13.5, fontWeight: '700' },
  noMatch: { paddingVertical: 16 },
});
