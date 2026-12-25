import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import GlassSwitch from '../components/glass/GlassSwitch';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import ScreenHeader from '../components/ScreenHeader';
import { adBlock, adBlockSupported, AdBlockLog, AdBlockStatus, useAdBlock } from '../lib/adBlock';
import { guideApps, guideFor, GuideStep } from '../data/phoneAdGuides';

const ON = '#16A34A';
const WARNING = '#D97706';
const RECENT_SHOWN = 8;

const PROBLEMS: Record<NonNullable<AdBlockStatus['problem']>, string> = {
  replaced:
    'The ad blocker was turned off because another VPN was started, or it was disconnected in Settings. Android runs one VPN at a time.',
  permission: 'Android needs your permission again. Turn the ad blocker on and tap OK.',
  failed: 'The ad blocker stopped because of an error. Turn it on again.',
};

const count = (value: number) => value.toLocaleString();

function updatedText(at: number): string {
  if (!at) return 'The full block list has not been downloaded yet.';
  const days = Math.floor((Date.now() - at) / 86400000);
  if (days <= 0) return 'Block list updated today.';
  return `Block list updated ${days} ${days === 1 ? 'day' : 'days'} ago.`;
}

/**
 * Menu → Ad blocker: blocks ads in the whole phone, those of the phone's maker
 * included, and shows where that maker keeps its own ad switches.
 */
const AdBlockerScreen = () => {
  const tabBarScroll = useTabBarScroll();
  const { colors, isDarkMode } = useTheme();
  const [status, setStatus] = useAdBlock();
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<AdBlockLog | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [installed, setInstalled] = useState<string[]>([]);

  const brand = status?.brand;
  const label = status?.brandLabel ?? 'your phone';
  const on = status?.status === 'on';
  const starting = status?.status === 'starting';

  const steps = useMemo(() => (brand ? guideFor(brand) : []), [brand]);
  useEffect(() => {
    const apps = guideApps(steps);
    if (apps.length === 0) return;
    adBlock?.installedPackages(apps).then(setInstalled).catch(() => {});
  }, [steps]);
  const shownSteps = steps
    .map(step => ({ step, app: step.apps?.find(app => installed.includes(app)) }))
    .filter(({ step, app }) => !step.apps || app);

  // The list changes as names are blocked.
  useEffect(() => {
    adBlock?.getLog().then(setLog).catch(() => {});
  }, [status?.blockedToday, status?.blockedTotal]);

  const fail = useCallback(() => {
    Alert.alert('Ad blocker', 'That did not work on this phone. Please try again.');
  }, []);

  const toggle = useCallback(
    async (next: boolean) => {
      if (!adBlock) return;
      setBusy(true);
      try {
        if (!next) {
          await adBlock.stop();
          return;
        }
        // Both choices were turned off earlier: on has to block something.
        if (status && !status.phoneAds && !status.otherAds) setStatus(await adBlock.setOptions(true, true));
        if ((await adBlock.start()) === 'denied') {
          Alert.alert(
            'Ad blocker is off',
            'Android only lets an app block ads in other apps as a VPN. Turn it on again and tap OK when Android asks.',
          );
        }
      } catch {
        fail();
      } finally {
        setBusy(false);
      }
    },
    [fail, setStatus, status],
  );

  const choose = useCallback(
    async (phoneAds: boolean, otherAds: boolean) => {
      if (!adBlock) return;
      try {
        setStatus(await adBlock.setOptions(phoneAds, otherAds));
        // Nothing left to block.
        if (!phoneAds && !otherAds) await adBlock.stop();
      } catch {
        fail();
      }
    },
    [fail, setStatus],
  );

  const allow = useCallback(
    (name: string, allowed: boolean) => {
      adBlock?.setAllowed(name, allowed).then(setLog).catch(fail);
    },
    [fail],
  );

  const open = useCallback(
    (page: string, app: string | null = null) => {
      adBlock?.openSettings(page, app).catch(fail);
    },
    [fail],
  );

  const updateLists = useCallback(async () => {
    const updated = await adBlock?.updateLists().catch(() => false);
    if (!updated) Alert.alert('Block list', 'It could not be updated. Check your internet connection and try again.');
  }, []);

  const card = { backgroundColor: colors.surface.secondary, borderColor: colors.border.primary };
  const strong = { color: colors.text.primary };
  const muted = { color: colors.text.secondary };
  const line = { borderTopColor: colors.border.primary };
  const track = { false: colors.gray[500], true: ON };

  const heading = (text: string) => (
    <Text style={[styles.heading, strong]} accessibilityRole="header">
      {text}
    </Text>
  );

  const action = (text: string, name: string, onPress: () => void) => (
    <TouchableOpacity
      style={[styles.action, { borderColor: colors.border.primary }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={name}
    >
      <Text style={[styles.actionText, strong]}>{text}</Text>
    </TouchableOpacity>
  );

  const option = (title: string, detail: string, value: boolean, change: (next: boolean) => void, first = false) => (
    <View style={[styles.row, !first && styles.divided, !first && line]}>
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, strong]}>{title}</Text>
        <Text style={[styles.small, muted]}>{detail}</Text>
      </View>
      <GlassSwitch
        value={value}
        onValueChange={change}
        trackColor={track}
        thumbColor="#FFFFFF"
        accessibilityLabel={title}
      />
    </View>
  );

  const guideStep = ({ step, app }: { step: GuideStep; app?: string }, index: number) => (
    <View key={step.title} style={[styles.row, index > 0 && styles.divided, index > 0 && line]}>
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, strong]}>{step.title}</Text>
        {step.path ? <Text style={[styles.small, strong]}>{['Settings', ...step.path].join(' › ')}</Text> : null}
        {step.detail ? <Text style={[styles.small, muted]}>{step.detail}</Text> : null}
      </View>
      {app
        ? action('Open', `${step.title}: open notification settings`, () => open('notifications', app))
        : step.page || step.path
          ? action('Open', `${step.title}: open settings`, () => open(step.page ?? 'main'))
          : null}
    </View>
  );

  const body = () => {
    if (!adBlockSupported) {
      return (
        <View style={[styles.card, card]}>
          <Text style={[styles.rowTitle, strong]}>
            {Platform.OS === 'android' ? 'Update Connect to block ads' : 'Only on Android phones'}
          </Text>
          <Text style={[styles.small, muted]}>
            {Platform.OS === 'android'
              ? 'The ad blocker needs a newer version of the Connect app.'
              : 'iPhone does not let an app block ads this way.'}
          </Text>
        </View>
      );
    }
    if (!status) return <ActivityIndicator style={styles.loading} color={ON} />;

    const recent = log?.recent ?? [];
    const shownRecent = showAll ? recent : recent.slice(0, RECENT_SHOWN);
    return (
      <>
        <View style={[styles.card, card]}>
          <View style={styles.row}>
            <View style={[styles.badge, { backgroundColor: on ? ON : colors.gray[600] }]}>
              <Icon name="block" size={24} color="#FFFFFF" />
            </View>
            <View style={styles.rowText}>
              <Text style={[styles.mainTitle, strong]}>Block ads on this phone</Text>
              <Text style={[styles.small, muted]} accessibilityLiveRegion="polite">
                {starting
                  ? 'Turning on…'
                  : on
                    ? `On. ${count(status.blockedToday)} ad requests blocked today.`
                    : `Off. Ads from ${label} and other apps can show.`}
              </Text>
            </View>
            <GlassSwitch
              value={on || starting}
              disabled={busy || starting}
              onValueChange={toggle}
              trackColor={track}
              thumbColor="#FFFFFF"
              accessibilityLabel="Block ads on this phone"
            />
          </View>
          {!on && !starting ? (
            <Text style={[styles.small, styles.divided, line, muted]}>
              Android will ask to set up a VPN, because that is the only way to reach ads in other apps. Nothing is
              sent to us: your phone checks the names of servers itself. A VPN you already use will be disconnected.
            </Text>
          ) : null}
        </View>

        {status.problem && !on && !starting ? (
          <View style={[styles.card, card, styles.warning]}>
            <Text style={[styles.small, strong]}>{PROBLEMS[status.problem]}</Text>
          </View>
        ) : null}

        {on && status.privateDns ? (
          <View style={[styles.card, card, styles.warning]}>
            <Text style={[styles.small, strong]}>
              Private DNS ({status.privateDns}) is on, and it goes around the ad blocker. Set Private DNS to Automatic
              or Off in your network settings.
            </Text>
            {action('Open settings', 'Open network settings', () => open('network'))}
          </View>
        ) : null}

        {heading('What to block')}
        <View style={[styles.card, card]}>
          {option(
            `${label} ads`,
            'Ads the phone’s maker shows in its own apps, store and lock screen.',
            status.phoneAds,
            next => choose(next, status.otherAds),
            true,
          )}
          {option('Ads in other apps and websites', 'Banners, pop-ups and video ads from the big ad networks.', status.otherAds, next =>
            choose(status.phoneAds, next),
          )}
        </View>

        <View style={[styles.card, card, styles.stats]}>
          {[
            [status.phoneBlockedToday, `${label} today`],
            [status.blockedToday - status.phoneBlockedToday, 'Other ads today'],
            [status.blockedTotal, 'Blocked in all'],
          ].map(([value, name]) => (
            <View key={name} style={styles.stat} accessible accessibilityLabel={`${name}: ${value}`}>
              <Text style={[styles.statValue, strong]} numberOfLines={1} adjustsFontSizeToFit>
                {count(Number(value))}
              </Text>
              <Text style={[styles.statName, muted]}>{name}</Text>
            </View>
          ))}
        </View>

        {heading(`Also turn these off on ${label === 'this phone' ? 'this phone' : `your ${label}`}`)}
        <Text style={[styles.small, muted]}>
          Ads sent as notifications can only be stopped in the phone’s own settings. Names can differ between versions.
        </Text>
        <View style={[styles.card, card]}>{shownSteps.map(guideStep)}</View>

        {recent.length > 0 ? (
          <>
            {heading('Recently blocked')}
            <Text style={[styles.small, muted]}>
              If an app or website stopped working, allow the name it needs. This list stays on your phone and is
              cleared when Connect closes.
            </Text>
            <View style={[styles.card, card]}>
              {shownRecent.map((item, index) => (
                <View key={item.name} style={[styles.row, index > 0 && styles.divided, index > 0 && line]}>
                  <View style={styles.rowText}>
                    <Text style={[styles.name, strong]} numberOfLines={2}>
                      {item.name}
                    </Text>
                    <Text style={[styles.small, muted]}>
                      {item.phoneAd ? `${label} ad` : 'Other ad'}
                      {item.count > 1 ? `, ${count(item.count)} times` : ''}
                    </Text>
                  </View>
                  {action('Allow', `Allow ${item.name}`, () => allow(item.name, true))}
                </View>
              ))}
              {recent.length > RECENT_SHOWN ? (
                <TouchableOpacity
                  style={[styles.more, styles.divided, line]}
                  onPress={() => setShowAll(!showAll)}
                  accessibilityRole="button"
                >
                  <Text style={[styles.actionText, strong]}>{showAll ? 'Show fewer' : `Show all ${recent.length}`}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </>
        ) : null}

        {log && log.allowed.length > 0 ? (
          <>
            {heading('Allowed')}
            <View style={[styles.card, card]}>
              {log.allowed.map((name, index) => (
                <View key={name} style={[styles.row, index > 0 && styles.divided, index > 0 && line]}>
                  <Text style={[styles.name, styles.rowText, strong]} numberOfLines={2}>
                    {name}
                  </Text>
                  {action('Block', `Block ${name} again`, () => allow(name, false))}
                </View>
              ))}
            </View>
          </>
        ) : null}

        {heading('Good to know')}
        <View style={[styles.card, card]}>
          <Text style={[styles.small, muted]}>
            Ads inside YouTube, Facebook and TikTok come from the same servers as the videos and posts, so they can’t
            be blocked this way. Ads inside Connect are not affected.
          </Text>
          <View style={[styles.row, styles.divided, line]}>
            <Text style={[styles.small, styles.rowText, muted]}>
              {updatedText(status.listsUpdatedAt)} Lists by HaGeZi DNS Blocklists.
            </Text>
            {status.updating ? (
              <ActivityIndicator color={ON} accessibilityLabel="Updating the block list" />
            ) : (
              action('Update', 'Update the block list', updateLists)
            )}
          </View>
        </View>
      </>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background.primary }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScreenHeader title="Ad blocker" />
      <ScrollView {...tabBarScroll} contentContainerStyle={styles.content}>{body()}</ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 110, gap: 12 },
  loading: { marginTop: 40 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 12 },
  warning: { borderColor: WARNING, borderLeftWidth: 4 },
  heading: { fontSize: 17, fontWeight: '700', marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  mainTitle: { fontSize: 17, fontWeight: '700' },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  name: { fontSize: 14 },
  small: { fontSize: 13, lineHeight: 19 },
  badge: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, alignItems: 'center', gap: 2 },
  statValue: { fontSize: 22, fontWeight: '700' },
  statName: { fontSize: 12, textAlign: 'center' },
  action: {
    borderWidth: 1,
    borderRadius: 999,
    minHeight: 44,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  actionText: { fontSize: 14, fontWeight: '600' },
  more: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});

export default AdBlockerScreen;
