import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import GlassSwitch from '../glass/GlassSwitch';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Modal, { useRealSafeAreaInsets } from '../SystemBarsModal';
import { useTheme } from '../../contexts/ThemeContext';

type BarProps = {
  /** Empty on the start page. */
  url: string;
  ready: boolean;
  onSubmit: (text: string) => void;
  onShield: () => void;
  onNewIdentity: () => void;
};

/** Address bar with the identity's two buttons. */
export function PrivateBar({ url, ready, onSubmit, onShield, onNewIdentity }: BarProps) {
  const { colors } = useTheme();
  const [text, setText] = useState(url);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(url);
  }, [editing, url]);

  return (
    <View
      style={[
        styles.bar,
        { backgroundColor: colors.surface.primary, borderBottomColor: colors.border.primary },
      ]}
    >
      <BarButton icon="shield" label="What is hidden" onPress={onShield} />
      <TextInput
        value={text}
        editable={ready}
        onChangeText={setText}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onSubmitEditing={() => text.trim() && onSubmit(text)}
        selectTextOnFocus
        placeholder="Search or type a web address"
        placeholderTextColor={colors.text.secondary}
        accessibilityLabel="Web address"
        // Other keyboards "correct" addresses (en.wikipedia → end. Wikipedia).
        keyboardType={Platform.OS === 'ios' ? 'web-search' : 'url'}
        returnKeyType="go"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
        style={[
          styles.address,
          { color: colors.text.primary, backgroundColor: colors.background.primary },
        ]}
      />
      <BarButton icon="autorenew" label="New identity" onPress={onNewIdentity} />
    </View>
  );
}

function BarButton({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.barButton}
    >
      <Icon name={icon} size={22} color={colors.primary} />
    </TouchableOpacity>
  );
}

const PROBLEMS = {
  app: ['This needs a newer version of Connect', 'Update the app, then open Private Browser again.'],
  webview: [
    'Android System WebView is too old',
    'Update "Android System WebView" and Chrome in the Play Store. Until then pages stay closed, because sites could see your real phone.',
  ],
  failed: ['The private page did not start', 'Nothing was opened.'],
} as const;

/** Fills the page area until the new identity is ready. */
export function PrivateCover({
  problem,
  onRetry,
}: {
  problem: keyof typeof PROBLEMS | null;
  onRetry: () => void;
}) {
  const { colors } = useTheme();
  const [title, detail] = problem
    ? PROBLEMS[problem]
    : ['Making a new identity…', 'Cookies and history of the last one are wiped.'];
  return (
    <View style={[styles.cover, { backgroundColor: colors.background.primary }]}>
      {problem ? (
        <Icon name="shield" size={44} color={colors.text.secondary} />
      ) : (
        <ActivityIndicator size="large" color={colors.primary} />
      )}
      <Text style={[styles.coverTitle, { color: colors.text.primary }]}>{title}</Text>
      <Text style={[styles.coverText, { color: colors.text.secondary }]}>{detail}</Text>
      {problem && problem !== 'app' ? <WideButton label="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

export function PrivatePageError({ onRetry }: { onRetry: () => void }) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        styles.cover,
        { backgroundColor: colors.background.primary },
      ]}
    >
      <Icon name="cloud-off" size={44} color={colors.text.secondary} />
      <Text style={[styles.coverTitle, { color: colors.text.primary }]}>This page did not open</Text>
      <Text style={[styles.coverText, { color: colors.text.secondary }]}>
        Check the address and your internet connection. Only https:// pages open here.
      </Text>
      <WideButton label="Reload" onPress={onRetry} />
    </View>
  );
}

function WideButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.wide, { backgroundColor: colors.primary }]}
    >
      <Text style={styles.wideText}>{label}</Text>
    </TouchableOpacity>
  );
}

type SheetProps = {
  visible: boolean;
  onClose: () => void;
  /** The phone sites see; null on an iPhone, or while no page can open. */
  device: string | null;
  keep: boolean;
  /** Missing where an identity cannot be kept. */
  onKeep?: (keep: boolean) => void;
  onNewIdentity: () => void;
};

export function PrivateSheet({ visible, onClose, device, keep, onKeep, onNewIdentity }: SheetProps) {
  const { colors } = useTheme();
  // The app shell has already padded the bars and reports 0 inside the modal.
  const insets = useRealSafeAreaInsets();
  const line = (icon: string, text: string) => (
    <View key={text} style={styles.line}>
      <Icon name={icon} size={18} color={icon === 'check' ? colors.primary : colors.text.secondary} />
      <Text style={[styles.lineText, { color: colors.text.primary }]}>{text}</Text>
    </View>
  );
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View
          style={[
            styles.sheet,
            { backgroundColor: colors.surface.primary, paddingBottom: insets.bottom + 16 },
          ]}
        >
          <ScrollView>
            <Text style={[styles.sheetTitle, { color: colors.text.primary }]}>
              {device
                ? `Sites see a ${device}`
                : Platform.OS === 'ios'
                  ? 'Sites see an ordinary iPhone'
                  : 'No page is open'}
            </Text>
            <Text style={[styles.heading, { color: colors.text.secondary }]}>Hidden</Text>
            {line('check', Platform.OS === 'ios' ? 'The Connect app' : 'Your phone model')}
            {line('check', 'Cookies and sign-ins from before')}
            {line('check', 'Drawing and sound fingerprints')}
            {line('check', 'Your exact GPS position')}
            <Text style={[styles.heading, { color: colors.text.secondary }]}>Not hidden</Text>
            {line('visibility', 'Your internet address (IP), city and time zone')}
            {/* Android's web view adds the app's name to every request. */}
            {Platform.OS === 'ios' ? null : line('visibility', 'That you use the Connect app')}
            {line('visibility', 'Who you are, if you sign in')}
            {line('visibility', 'That protection is on, if a site looks for it')}
            {onKeep ? (
              <Pressable onPress={() => onKeep(!keep)} accessible={false} style={styles.keep}>
                <Text style={[styles.keepText, { color: colors.text.primary }]}>
                  Keep this identity when I leave
                </Text>
                <GlassSwitch
                  value={keep}
                  onValueChange={onKeep}
                  accessibilityLabel="Keep this identity when I leave"
                  trackColor={{ true: colors.primary, false: colors.border.primary }}
                  thumbColor="#FFFFFF"
                />
              </Pressable>
            ) : null}
            <WideButton label="New identity" onPress={onNewIdentity} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  barButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  address: { flex: 1, height: 38, borderRadius: 19, paddingHorizontal: 14, paddingVertical: 0, fontSize: 14 },
  cover: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  coverTitle: { fontSize: 17, fontWeight: '600', marginTop: 18, textAlign: 'center' },
  coverText: { fontSize: 14, lineHeight: 20, marginTop: 6, marginBottom: 10, textAlign: 'center' },
  wide: {
    alignSelf: 'stretch',
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    marginTop: 16,
  },
  wideText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    maxHeight: '85%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 20,
    paddingHorizontal: 20,
  },
  sheetTitle: { fontSize: 18, fontWeight: '700' },
  heading: { fontSize: 13, fontWeight: '600', marginTop: 16, marginBottom: 4 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 32 },
  lineText: { flex: 1, fontSize: 14.5, marginLeft: 10 },
  keep: { flexDirection: 'row', alignItems: 'center', minHeight: 48, marginTop: 12 },
  keepText: { flex: 1, fontSize: 15, marginRight: 12 },
});
