import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  SafeAreaView,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTabBarScroll } from '../contexts/HeaderVisibilityContext';
import { useTheme } from '../contexts/ThemeContext';
import ScreenHeader from '../components/ScreenHeader';
import {
  averageBloodPressure,
  checkBloodPressureInput,
  classifyBloodPressure,
  cuffReadingToEntry,
  mergeBloodPressureReadings,
  newReadingId,
} from '../lib/bloodPressure';
import {
  connectToCuff,
  CuffDevice,
  CuffError,
  isCuffBluetoothAvailable,
  prepareBluetooth,
  scanForCuffs,
} from '../lib/bpCuffNative';
import { mirrorHealth, onWidgetPressures, takeWidgetPressures } from '../lib/healthWidget';

/**
 * Menu → Blood pressure. Phones can't measure blood pressure by themselves,
 * so readings come from an upper-arm cuff: read straight from a Bluetooth
 * cuff (standard Blood Pressure Profile) or typed in from any cuff. Each
 * reading gets its ACC/AHA category, with the 7-day average doctors go by.
 * Same rules as the website's /blood-pressure (lib/bloodPressure.ts is a copy
 * of its module). Readings stay on the phone.
 */

export type BloodPressureReading = {
  id: string;
  at: number;
  systolic: number;
  diastolic: number;
  pulse: number | null;
  source: 'manual' | 'cuff';
  device?: string | null;
  cuffTime?: boolean;
  irregular?: boolean;
  warnings?: string[];
};

export const STORAGE_KEY = 'bloodPressureReadings';
const ACCENT = '#057A97';
const TONE_COLORS: Record<string, string> = {
  low: '#0284C7',
  ok: '#16A34A',
  warn: '#CA8A04',
  high: '#EA580C',
  severe: '#DC2626',
  danger: '#991B1B',
};

type CuffState =
  | 'idle'
  | 'preparing'
  | 'scanning'
  | 'scan-ended'
  | 'connecting'
  | 'waiting'
  | 'measuring'
  | 'received'
  | 'disconnected'
  | 'failed';

const formatWhen = (at: number) => {
  const d = new Date(at);
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
};

const BloodPressureScreen = () => {
  const tabBarScroll = useTabBarScroll();
  const { colors, isDarkMode } = useTheme();
  const [readings, setReadings] = useState<BloodPressureReading[]>([]);
  const readingsRef = useRef<BloodPressureReading[]>([]);
  const loadedRef = useRef(false);

  const [systolic, setSystolic] = useState('');
  const [diastolic, setDiastolic] = useState('');
  const [pulse, setPulse] = useState('');
  const [formError, setFormError] = useState('');
  const [savedNote, setSavedNote] = useState('');

  const [cuffState, setCuffState] = useState<CuffState>('idle');
  const [cuffName, setCuffName] = useState('');
  const [pressure, setPressure] = useState<number | null>(null);
  const [added, setAdded] = useState(0);
  const [problem, setProblem] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [devices, setDevices] = useState<CuffDevice[]>([]);
  const [bluetooth] = useState(isCuffBluetoothAvailable);
  const scanRef = useRef<{ stop: () => void } | null>(null);
  const connectionRef = useRef<{ disconnect: () => void } | null>(null);
  const addedRef = useRef(0);
  const mountedRef = useRef(true);

  const commit = useCallback((next: BloodPressureReading[]) => {
    readingsRef.current = next;
    setReadings(next);
    if (loadedRef.current) {
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next))
        .catch(() => {})
        // The Health widget on the home screen shows the newest reading.
        .then(mirrorHealth);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        const saved = raw ? JSON.parse(raw) : [];
        const merged = mergeBloodPressureReadings([], Array.isArray(saved) ? saved : []).readings;
        // Anything that arrived while loading stays (once: one from the widget may be saved already).
        const arrived = readingsRef.current.filter((r) => !merged.some((kept) => kept.id === r.id));
        const next = mergeBloodPressureReadings(merged, arrived).readings;
        loadedRef.current = true;
        if (mountedRef.current) commit(next);
      })
      .catch(() => {
        loadedRef.current = true;
      });
    // Readings typed into the Health widget on the home screen (Android) are
    // saved by healthWidget.ts; this page adds them to its own list.
    const stopWidget = onWidgetPressures((typed) => {
      const fresh = typed.filter((r) => !readingsRef.current.some((kept) => kept.id === r.id));
      if (fresh.length) commit(mergeBloodPressureReadings(readingsRef.current, fresh).readings);
    });
    takeWidgetPressures();
    return () => {
      mountedRef.current = false;
      stopWidget();
      scanRef.current?.stop();
      connectionRef.current?.disconnect();
    };
  }, [commit]);

  const stopScan = () => {
    scanRef.current?.stop();
    scanRef.current = null;
  };

  const findCuff = async () => {
    stopScan();
    connectionRef.current?.disconnect();
    connectionRef.current = null;
    setProblem('');
    setBlocked(false);
    setDevices([]);
    setCuffState('preparing');
    const ready = await prepareBluetooth();
    if (!mountedRef.current) return;
    if (!ready.ok) {
      setProblem(ready.message);
      setBlocked(ready.reason === 'blocked');
      setCuffState('failed');
      return;
    }
    setCuffState('scanning');
    scanRef.current = scanForCuffs(
      (device) =>
        setDevices((list) =>
          list.some((d) => d.id === device.id)
            ? list
            : [...list, device].sort((a, b) => Number(b.cuff) - Number(a.cuff)),
        ),
      () => {
        scanRef.current = null;
        if (mountedRef.current) setCuffState((s) => (s === 'scanning' ? 'scan-ended' : s));
      },
    );
  };

  const connect = async (device: CuffDevice) => {
    stopScan();
    setDevices([]);
    setProblem('');
    setCuffName(device.name);
    setPressure(null);
    addedRef.current = 0;
    setAdded(0);
    setCuffState('connecting');
    try {
      const connection = await connectToCuff(device, {
        onPressure: (mmHg) => {
          setPressure(mmHg);
          setCuffState('measuring');
        },
        onReading: (parsed) => {
          const entry = cuffReadingToEntry(parsed, device.name) as BloodPressureReading;
          const merged = mergeBloodPressureReadings(readingsRef.current, [entry]);
          commit(merged.readings);
          addedRef.current += merged.added;
          setAdded(addedRef.current);
          setPressure(null);
          setCuffState('received');
        },
        onDisconnect: () => {
          connectionRef.current = null;
          setPressure(null);
          setCuffState('disconnected');
        },
      });
      if (!mountedRef.current) {
        connection.disconnect();
        return;
      }
      connectionRef.current = connection;
      setCuffState((s) => (s === 'connecting' ? 'waiting' : s));
    } catch (error) {
      if (!mountedRef.current) return;
      setProblem(error instanceof CuffError ? error.message : `Couldn't connect to ${device.name}.`);
      setCuffState('failed');
    }
  };

  const disconnect = () => {
    stopScan();
    connectionRef.current?.disconnect();
    connectionRef.current = null;
    setPressure(null);
    setDevices([]);
    setCuffState('idle');
  };

  const saveTyped = () => {
    const checked = checkBloodPressureInput({ systolic, diastolic, pulse });
    if (checked.error) {
      setFormError(checked.error);
      setSavedNote('');
      return;
    }
    const at = Date.now();
    const entry: BloodPressureReading = { id: newReadingId(at), at, ...checked.reading, source: 'manual' };
    commit(mergeBloodPressureReadings(readingsRef.current, [entry]).readings);
    setSystolic('');
    setDiastolic('');
    setPulse('');
    setFormError('');
    setSavedNote('Saved. For a more accurate result, take a second reading in a minute: the average of two counts.');
  };

  const remove = (id: string) => commit(readingsRef.current.filter((r) => r.id !== id));

  const clearAll = () =>
    Alert.alert('Delete all readings?', 'This deletes every blood pressure reading saved on this phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => commit([]) },
    ]);

  const share = () => {
    const lines = readingsRef.current.map((r) => {
      const category = classifyBloodPressure(r.systolic, r.diastolic);
      return `${formatWhen(r.at)}: ${r.systolic}/${r.diastolic} mmHg${r.pulse ? `, pulse ${r.pulse}` : ''}${
        category ? ` (${category.label})` : ''
      }${r.irregular ? ', irregular heartbeat' : ''}`;
    });
    Share.share({ message: `My blood pressure readings\n\n${lines.join('\n')}` }).catch(() => {});
  };

  const latest = readings[0] || null;
  const latestCategory = latest ? classifyBloodPressure(latest.systolic, latest.diastolic) : null;
  const average = averageBloodPressure(readings);
  const busy = ['preparing', 'connecting', 'waiting', 'measuring', 'received'].includes(cuffState);
  const scanning = cuffState === 'scanning';
  const panel = { backgroundColor: colors.surface.primary, borderColor: colors.border.primary };
  const input = [
    styles.input,
    { color: colors.text.primary, borderColor: colors.border.primary, backgroundColor: colors.background.primary },
  ];

  let status = 'Turn the cuff on (or finish a measurement), then tap Find cuff while its Bluetooth symbol blinks.';
  if (cuffState === 'preparing') status = 'Getting Bluetooth ready…';
  else if (scanning) status = devices.length ? 'Tap your cuff to connect.' : 'Looking for your cuff…';
  else if (cuffState === 'scan-ended')
    status = devices.length
      ? 'Tap your cuff to connect.'
      : "No cuff found. Make sure its Bluetooth symbol is blinking and it's close, then try again.";
  else if (cuffState === 'connecting') status = `Connecting to ${cuffName}…`;
  else if (cuffState === 'waiting')
    status = `Connected to ${cuffName}. Start a measurement on the cuff; the reading appears here when it's done.`;
  else if (cuffState === 'measuring') status = `Measuring… cuff pressure ${pressure} mmHg`;
  else if (cuffState === 'received')
    status = added
      ? `Got ${added === 1 ? 'a new reading' : `${added} new readings`} from ${cuffName}.`
      : `${cuffName} sent readings that are already saved.`;
  else if (cuffState === 'disconnected')
    status = added
      ? `Done: ${added === 1 ? '1 new reading' : `${added} new readings`} from ${cuffName}.`
      : `${cuffName} disconnected without a new reading. Connect again right after a measurement.`;
  else if (cuffState === 'failed') status = "Couldn't read the cuff.";

  const otherWarnings = latest?.warnings?.filter((w) => !/Irregular/.test(w)) || [];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background.primary }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <ScreenHeader title="Blood pressure" />
      <ScrollView
        {...tabBarScroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.intro, { color: colors.text.secondary }]}>
          Phones can't measure blood pressure by themselves, so this works with an upper-arm cuff: connect a
          Bluetooth cuff to read it straight in, or type the numbers from any cuff. Readings stay on this phone.
        </Text>

        <View style={[styles.panel, styles.main, panel]} accessibilityLiveRegion="polite">
          <View style={styles.readout}>
            <Text style={[styles.value, { color: colors.text.primary }]}>
              {latest ? `${latest.systolic}/${latest.diastolic}` : '--/--'}
            </Text>
            <Text style={[styles.unit, { color: colors.text.secondary }]}>mmHg</Text>
          </View>
          {latest ? (
            <>
              <View style={styles.tags}>
                {latestCategory ? (
                  <Text
                    style={[
                      styles.tag,
                      { color: TONE_COLORS[latestCategory.tone], borderColor: TONE_COLORS[latestCategory.tone] },
                    ]}
                  >
                    {latestCategory.label}
                  </Text>
                ) : null}
                {latest.pulse ? (
                  <View style={styles.pulse}>
                    <Icon name="favorite" size={15} color={colors.primary} />
                    <Text style={[styles.meta, { color: colors.text.secondary }]}>{latest.pulse} BPM</Text>
                  </View>
                ) : null}
              </View>
              <Text style={[styles.meta, styles.center, { color: colors.text.secondary }]}>
                {formatWhen(latest.at)} · {latest.source === 'cuff' ? `from ${latest.device || 'the cuff'}` : 'typed in'}
              </Text>
              {latestCategory ? (
                <Text
                  style={[
                    styles.advice,
                    { color: latestCategory.id === 'crisis' ? TONE_COLORS.severe : colors.text.primary },
                    latestCategory.id === 'crisis' && styles.bold,
                  ]}
                >
                  {latestCategory.advice}
                </Text>
              ) : null}
              {latest.irregular ? (
                <Text style={[styles.meta, styles.center, { color: colors.status.warning }]}>
                  The cuff noticed an irregular heartbeat. If it keeps happening, tell a doctor: it can be a sign of
                  atrial fibrillation.
                </Text>
              ) : null}
              {otherWarnings.length ? (
                <Text style={[styles.meta, styles.center, { color: colors.text.secondary }]}>
                  {otherWarnings.join(' ')} Measure again for a reliable reading.
                </Text>
              ) : null}
            </>
          ) : (
            <Text style={[styles.meta, styles.center, { color: colors.text.secondary }]}>
              No readings yet. Connect a cuff or type in a reading below.
            </Text>
          )}
        </View>

        <View style={[styles.panel, panel]}>
          <View style={styles.titleRow}>
            <Icon name="bluetooth" size={18} color={colors.primary} />
            <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>Bluetooth cuff</Text>
          </View>
          {!bluetooth ? (
            <Text style={[styles.meta, { color: colors.text.secondary }]}>
              This version of the app can't connect to Bluetooth cuffs. Type the reading in below, or use the latest
              Connect app on Android.
            </Text>
          ) : null}
          {bluetooth ? <Text style={[styles.status, { color: colors.text.primary }]}>{status}</Text> : null}
          {cuffState === 'measuring' && pressure !== null ? (
            <View style={[styles.track, { backgroundColor: colors.border.primary }]}>
              <View style={[styles.fill, { width: `${Math.min(100, (pressure / 220) * 100)}%` }]} />
            </View>
          ) : null}
          {problem ? <Text style={[styles.meta, { color: colors.status.error }]}>{problem}</Text> : null}

          {devices.map((device) => (
            <TouchableOpacity
              key={device.id}
              style={[styles.device, { borderColor: device.cuff ? colors.primary : colors.border.primary }]}
              onPress={() => connect(device)}
              accessibilityRole="button"
              accessibilityLabel={`Connect to ${device.name}`}
            >
              <Icon name={device.cuff ? 'favorite-border' : 'bluetooth'} size={20} color={device.cuff ? colors.primary : colors.text.secondary} />
              <View style={styles.deviceText}>
                <Text style={[styles.deviceName, { color: colors.text.primary }]}>{device.name}</Text>
                <Text style={[styles.meta, { color: colors.text.secondary }]}>
                  {device.cuff ? 'Blood pressure cuff' : 'Bluetooth device'}
                </Text>
              </View>
              <Icon name="chevron-right" size={22} color={colors.text.secondary} />
            </TouchableOpacity>
          ))}

          <View style={[styles.actions, !bluetooth && styles.hidden]}>
            {busy || scanning ? (
              <TouchableOpacity
                style={[styles.button, { borderColor: colors.border.primary }]}
                onPress={disconnect}
                accessibilityRole="button"
              >
                <Icon name="close" size={18} color={colors.text.primary} />
                <Text style={[styles.buttonText, { color: colors.text.primary }]}>
                  {scanning ? 'Stop' : 'Disconnect'}
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={[styles.button, styles.primaryButton]} onPress={findCuff} accessibilityRole="button">
                <Icon name="bluetooth-searching" size={18} color="#fff" />
                <Text style={[styles.buttonText, { color: '#fff' }]}>Find cuff</Text>
              </TouchableOpacity>
            )}
            {blocked ? (
              <TouchableOpacity
                style={[styles.button, { borderColor: colors.border.primary }]}
                onPress={() => Linking.openSettings()}
                accessibilityRole="button"
              >
                <Text style={[styles.buttonText, { color: colors.text.primary }]}>Open settings</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {bluetooth ? (
            <Text style={[styles.meta, styles.note, { color: colors.text.secondary }]}>
              Works with cuffs that use the standard Bluetooth blood pressure profile, as many home cuffs do. The
              first time, pair the cuff if its manual asks you to (often: hold its Bluetooth button until it blinks).
            </Text>
          ) : null}
        </View>

        <View style={[styles.panel, panel]}>
          <View style={styles.titleRow}>
            <Icon name="keyboard" size={18} color={colors.primary} />
            <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>Type in a reading</Text>
          </View>
          <View style={styles.fields}>
            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text.primary }]}>Top number</Text>
              <TextInput
                style={input}
                value={systolic}
                onChangeText={setSystolic}
                keyboardType="number-pad"
                placeholder="120"
                placeholderTextColor={colors.text.secondary}
                accessibilityLabel="Top number, systolic"
                maxLength={3}
              />
              <Text style={[styles.hint, { color: colors.text.secondary }]}>Systolic, SYS</Text>
            </View>
            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text.primary }]}>Bottom number</Text>
              <TextInput
                style={input}
                value={diastolic}
                onChangeText={setDiastolic}
                keyboardType="number-pad"
                placeholder="80"
                placeholderTextColor={colors.text.secondary}
                accessibilityLabel="Bottom number, diastolic"
                maxLength={3}
              />
              <Text style={[styles.hint, { color: colors.text.secondary }]}>Diastolic, DIA</Text>
            </View>
            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text.primary }]}>Pulse</Text>
              <TextInput
                style={input}
                value={pulse}
                onChangeText={setPulse}
                keyboardType="number-pad"
                placeholder="70"
                placeholderTextColor={colors.text.secondary}
                accessibilityLabel="Pulse, optional"
                maxLength={3}
              />
              <Text style={[styles.hint, { color: colors.text.secondary }]}>Optional</Text>
            </View>
          </View>
          {formError ? <Text style={[styles.meta, { color: colors.status.error }]}>{formError}</Text> : null}
          {savedNote && !formError ? (
            <Text style={[styles.meta, { color: colors.text.secondary }]}>{savedNote}</Text>
          ) : null}
          <View style={styles.actions}>
            <TouchableOpacity style={[styles.button, styles.primaryButton]} onPress={saveTyped} accessibilityRole="button">
              <Icon name="check" size={18} color="#fff" />
              <Text style={[styles.buttonText, { color: '#fff' }]}>Save reading</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={[styles.panel, panel]}>
          <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>Last 7 days</Text>
          {average ? (
            <>
              <View style={styles.averageRow}>
                <Text style={[styles.averageValue, { color: colors.text.primary }]}>
                  {average.systolic}/{average.diastolic}
                </Text>
                <Text style={[styles.unit, { color: colors.text.secondary }]}>mmHg</Text>
                {average.category ? (
                  <Text
                    style={[
                      styles.tag,
                      { color: TONE_COLORS[average.category.tone], borderColor: TONE_COLORS[average.category.tone] },
                    ]}
                  >
                    {average.category.label}
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.meta, { color: colors.text.secondary }]}>
                Average of {average.count} readings{average.pulse ? `, pulse ${average.pulse} BPM` : ''}. Doctors go by
                the average of several readings, not a single one.
              </Text>
            </>
          ) : (
            <Text style={[styles.meta, { color: colors.text.secondary }]}>
              Take at least two readings to see your average.
            </Text>
          )}
        </View>

        <View style={[styles.panel, panel]}>
          <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>How to measure accurately</Text>
          {[
            'For 30 minutes before: no coffee, exercise or smoking. Use the toilet first.',
            'Sit with your back supported, feet flat on the floor and legs uncrossed. Rest for 5 minutes.',
            'Put the cuff on your bare upper arm, just above the elbow. Use the right cuff size for your arm.',
            "Rest your arm on a table so the cuff is at heart level. Don't talk or move while it measures.",
            'Take two readings a minute apart, in the morning and the evening, at the same times each day.',
          ].map((line, i) => (
            <Text key={line} style={[styles.meta, { color: colors.text.secondary }]}>
              {i + 1}. {line}
            </Text>
          ))}
          <Text style={[styles.meta, styles.note, { color: colors.text.secondary }]}>
            Readings are only as good as the cuff: use an upper-arm cuff that has been clinically validated (for
            example, listed on validatebp.org). Wrist cuffs and finger devices are less reliable.
          </Text>
        </View>

        {readings.length ? (
          <View style={[styles.panel, panel]}>
            <View style={styles.historyHead}>
              <Text style={[styles.sectionTitle, { color: colors.text.primary }]}>Readings</Text>
              <View style={styles.historyActions}>
                <TouchableOpacity onPress={share} accessibilityRole="button">
                  <Text style={[styles.link, { color: colors.primary }]}>Share</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={clearAll} accessibilityRole="button">
                  <Text style={[styles.link, { color: colors.primary }]}>Clear</Text>
                </TouchableOpacity>
              </View>
            </View>
            {readings.slice(0, 60).map((item) => {
              const category = classifyBloodPressure(item.systolic, item.diastolic);
              return (
                <View key={item.id} style={[styles.historyRow, { borderTopColor: colors.border.primary }]}>
                  <View style={[styles.dot, { backgroundColor: TONE_COLORS[category ? category.tone : 'ok'] }]} />
                  <View style={styles.historyText}>
                    <Text style={[styles.historyValue, { color: colors.text.primary }]}>
                      {item.systolic}/{item.diastolic}
                      <Text style={[styles.meta, { color: colors.text.secondary }]}>
                        {item.pulse ? ` · ${item.pulse} BPM` : ''}
                      </Text>
                      {item.irregular ? (
                        <Text style={[styles.meta, { color: colors.status.warning }]}> · irregular</Text>
                      ) : null}
                    </Text>
                    <View style={styles.historyMeta}>
                      <Icon
                        name={item.source === 'cuff' ? 'bluetooth' : 'keyboard'}
                        size={13}
                        color={colors.text.secondary}
                        accessibilityLabel={item.source === 'cuff' ? 'From the cuff' : 'Typed in'}
                      />
                      <Text style={[styles.meta, { color: colors.text.secondary }]}>{formatWhen(item.at)}</Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={() => remove(item.id)}
                    style={styles.remove}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${item.systolic}/${item.diastolic} from ${formatWhen(item.at)}`}
                  >
                    <Icon name="close" size={18} color={colors.text.secondary} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        ) : null}

        <Text style={[styles.disclaimer, { color: colors.text.secondary }]}>
          For tracking only. This doesn't diagnose or treat any condition; talk to a doctor about your readings.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  intro: { fontSize: 14, lineHeight: 20 },
  panel: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 6 },
  main: { alignItems: 'center', gap: 8 },
  readout: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 4 },
  value: { fontSize: 56, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 16, fontWeight: '700', marginBottom: 10 },
  tags: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center' },
  tag: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 3, fontSize: 13, fontWeight: '700' },
  pulse: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  advice: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  bold: { fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 19 },
  center: { textAlign: 'center' },
  note: { marginTop: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
  status: { fontSize: 15, fontWeight: '600', lineHeight: 21 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', marginTop: 4 },
  fill: { height: '100%', backgroundColor: ACCENT },
  device: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  deviceText: { flex: 1 },
  deviceName: { fontSize: 15, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center', marginTop: 6 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 46,
    paddingHorizontal: 24,
    borderRadius: 999,
    borderWidth: 1,
  },
  primaryButton: { borderWidth: 0, backgroundColor: ACCENT },
  buttonText: { fontSize: 16, fontWeight: '700' },
  fields: { flexDirection: 'row', gap: 10 },
  field: { flex: 1, gap: 4 },
  label: { fontSize: 13, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    minHeight: 46,
    paddingHorizontal: 10,
    fontSize: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  hint: { fontSize: 12 },
  averageRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap' },
  averageValue: { fontSize: 32, fontWeight: '800', fontVariant: ['tabular-nums'] },
  historyHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  historyActions: { flexDirection: 'row', gap: 16 },
  link: { fontSize: 14, fontWeight: '600' },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  historyText: { flex: 1 },
  historyValue: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  historyMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  remove: { padding: 6 },
  disclaimer: { fontSize: 12, lineHeight: 17 },
  hidden: { display: 'none' },
});

export default BloodPressureScreen;
