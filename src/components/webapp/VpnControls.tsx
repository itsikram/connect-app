import React from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import GlassSwitch from '../glass/GlassSwitch';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Modal, { useRealSafeAreaInsets } from '../SystemBarsModal';
import { useTheme } from '../../contexts/ThemeContext';
import { countryName, flagOf, VpnLocation, VpnState } from '../../lib/vpnProxy';

export const VPN_COLOR = '#0E9F6E';

// iPhones can send a web view through a proxy since iOS 17.
const unsupportedText = () =>
  Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) < 17
    ? 'VPN needs iOS 17 or newer'
    : 'VPN needs a newer version of the app';

type BarProps = {
  vpn: VpnState;
  enabled: boolean;
  /** Opens the VPN settings; turns the VPN on when it is off. */
  onPress: () => void;
};

/** Slim bar above the page: where the connection comes out, or why not. */
export function VpnBar({ vpn, enabled, onPress }: BarProps) {
  const { colors } = useTheme();
  const connected = enabled && vpn.status === 'on' && vpn.server;
  const failed = enabled && vpn.status === 'failed';
  const unsupported = vpn.status === 'unsupported';

  let icon = 'lock-open';
  let tint: string = colors.text.secondary;
  let label = 'VPN is off';
  let action: string | null = 'Turn on';
  if (unsupported) {
    label = unsupportedText();
    action = null;
  } else if (connected) {
    icon = 'lock';
    tint = VPN_COLOR;
    label = `${flagOf(vpn.server!.country)}  ${countryName(vpn.server!.country)}`;
    action = 'Change';
  } else if (failed) {
    icon = 'error-outline';
    tint = colors.status.error;
    label = 'No free server answered';
    action = 'Change';
  } else if (enabled) {
    icon = 'sync';
    tint = VPN_COLOR;
    label = 'Looking for a free server…';
    action = 'Change';
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={unsupported}
      accessibilityRole="button"
      accessibilityLabel={`VPN: ${label}`}
      style={[
        styles.bar,
        { backgroundColor: colors.surface.primary, borderBottomColor: colors.border.primary },
      ]}
    >
      <Icon name={icon} size={16} color={tint} />
      <Text numberOfLines={1} style={[styles.barLabel, { color: colors.text.primary }]}>
        {label}
      </Text>
      {action ? <Text style={[styles.barAction, { color: VPN_COLOR }]}>{action}</Text> : null}
    </TouchableOpacity>
  );
}

type CoverProps = {
  vpn: VpnState;
  onRetry: () => void;
  onAnyLocation: () => void;
  onWithoutVpn: () => void;
};

/** Fills the page area until a server is ready. */
export function VpnCover({ vpn, onRetry, onAnyLocation, onWithoutVpn }: CoverProps) {
  const { colors } = useTheme();
  const failed = vpn.status === 'failed';
  const place = vpn.location ? countryName(vpn.location) : null;
  return (
    <View style={[styles.cover, { backgroundColor: colors.background.primary }]}>
      {failed ? (
        <Icon name="cloud-off" size={44} color={colors.text.secondary} />
      ) : (
        <ActivityIndicator size="large" color={VPN_COLOR} />
      )}
      <Text style={[styles.coverTitle, { color: colors.text.primary }]}>
        {failed
          ? place
            ? `No free server in ${place} answered`
            : 'No free server answered'
          : place
            ? `Looking for a server in ${place}…`
            : 'Looking for a free server…'}
      </Text>
      <Text style={[styles.coverText, { color: colors.text.secondary }]}>
        {failed
          ? 'Free servers come and go. Check your internet, then try again.'
          : vpn.total > 0
            ? `Checked ${vpn.checked} of ${vpn.total}`
            : 'Getting the server list'}
      </Text>
      {failed ? <CoverButton label="Try again" primary onPress={onRetry} /> : null}
      {failed && place ? <CoverButton label="Use any country" onPress={onAnyLocation} /> : null}
      <CoverButton label="Browse without VPN" onPress={onWithoutVpn} />
    </View>
  );
}

type PageErrorProps = {
  /** The site has no secure (https) version, which is all the app opens. */
  insecure: boolean;
  vpnOn: boolean;
  /** Another server is being looked for; the page reloads when it is there. */
  finding: boolean;
  onRetry: () => void;
  onNextServer: () => void;
};

export function VpnPageError({
  insecure,
  vpnOn,
  finding,
  onRetry,
  onNextServer,
}: PageErrorProps) {
  const { colors } = useTheme();
  if (finding && !insecure) {
    return (
      <View
        style={[
          StyleSheet.absoluteFill,
          styles.cover,
          { backgroundColor: colors.background.primary },
        ]}
      >
        <ActivityIndicator size="large" color={VPN_COLOR} />
        <Text style={[styles.coverTitle, { color: colors.text.primary }]}>
          Trying another server…
        </Text>
        <Text style={[styles.coverText, { color: colors.text.secondary }]}>
          The page opens again when one answers.
        </Text>
      </View>
    );
  }
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        styles.cover,
        { backgroundColor: colors.background.primary },
      ]}
    >
      <Icon name={insecure ? 'no-encryption' : 'cloud-off'} size={44} color={colors.text.secondary} />
      <Text style={[styles.coverTitle, { color: colors.text.primary }]}>
        {insecure ? 'This site has no secure version' : 'This page did not open'}
      </Text>
      <Text style={[styles.coverText, { color: colors.text.secondary }]}>
        {insecure
          ? 'Only https:// pages open here.'
          : vpnOn
            ? 'The site may block this server, or the server may be too slow.'
            : 'Check the address and your internet connection.'}
      </Text>
      {vpnOn && !insecure ? (
        <CoverButton label="Try another server" primary onPress={onNextServer} />
      ) : null}
      {insecure ? null : <CoverButton label="Reload" onPress={onRetry} />}
    </View>
  );
}

function CoverButton({
  label,
  primary,
  onPress,
}: {
  label: string;
  primary?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        styles.coverBtn,
        primary
          ? { backgroundColor: VPN_COLOR, borderColor: VPN_COLOR }
          : { borderColor: colors.border.primary },
      ]}
    >
      <Text style={[styles.coverBtnText, { color: primary ? '#FFFFFF' : colors.text.primary }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

type SheetProps = {
  visible: boolean;
  onClose: () => void;
  vpn: VpnState;
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  onLocation: (code: string | null) => void;
  onNextServer: () => void;
};

/** On/off, another server, and the country to come out in. */
export function VpnSheet({
  visible,
  onClose,
  vpn,
  enabled,
  onToggle,
  onLocation,
  onNextServer,
}: SheetProps) {
  const { colors } = useTheme();
  // The modal covers the whole window, while the app shell around this
  // component has already padded the bars and reports 0 for them.
  const insets = useRealSafeAreaInsets();
  const connected = enabled && vpn.status === 'on' && vpn.server;

  const renderLocation = (code: string | null, name: string, detail: string) => {
    const selected = vpn.location === code;
    return (
      <TouchableOpacity
        onPress={() => onLocation(code)}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={name}
        style={styles.row}
      >
        <Text style={styles.flag}>{code ? flagOf(code) : '⚡'}</Text>
        <Text numberOfLines={1} style={[styles.rowName, { color: colors.text.primary }]}>
          {name}
        </Text>
        <Text style={[styles.rowDetail, { color: colors.text.secondary }]}>{detail}</Text>
        <Icon
          name={selected ? 'radio-button-checked' : 'radio-button-unchecked'}
          size={20}
          color={selected ? VPN_COLOR : colors.text.secondary}
        />
      </TouchableOpacity>
    );
  };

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
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close VPN settings"
        />
        <View
          style={[
            styles.sheet,
            { backgroundColor: colors.surface.primary, paddingBottom: insets.bottom + 12 },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: colors.border.primary }]} />
          <View style={styles.sheetHead}>
            <View style={styles.sheetTitleBox}>
              <Text style={[styles.sheetTitle, { color: colors.text.primary }]}>VPN</Text>
              <Text style={[styles.sheetSub, { color: colors.text.secondary }]}>
                {connected
                  ? `Sites see ${vpn.server!.ip}`
                  : enabled
                    ? 'Not connected'
                    : 'Sites see your own address'}
              </Text>
            </View>
            <GlassSwitch
              value={enabled}
              onValueChange={onToggle}
              accessibilityLabel="VPN"
              trackColor={{ true: VPN_COLOR, false: colors.border.primary }}
              thumbColor="#FFFFFF"
            />
          </View>
          <Text style={[styles.note, { color: colors.text.secondary }]}>
            Free servers are run by strangers. They can see which sites you open, but not what you
            do on them. Avoid banking and other important accounts here.
          </Text>
          {connected ? (
            <TouchableOpacity
              onPress={onNextServer}
              accessibilityRole="button"
              accessibilityLabel="Use another server"
              style={[styles.nextBtn, { borderColor: colors.border.primary }]}
            >
              <Icon name="sync" size={18} color={VPN_COLOR} />
              <Text style={[styles.nextText, { color: colors.text.primary }]}>
                Use another server
              </Text>
            </TouchableOpacity>
          ) : null}
          <FlatList<VpnLocation>
            data={vpn.locations}
            keyExtractor={item => item.code}
            style={styles.list}
            ListHeaderComponent={renderLocation(null, 'Fastest', 'Any country')}
            renderItem={({ item }) =>
              renderLocation(item.code, item.name, `${item.servers} listed`)
            }
            initialNumToRender={12}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  barLabel: { flex: 1, fontSize: 13, marginLeft: 8 },
  barAction: { fontSize: 13, fontWeight: '600', marginLeft: 12 },
  cover: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  coverTitle: { fontSize: 17, fontWeight: '600', marginTop: 18, textAlign: 'center' },
  coverText: { fontSize: 14, lineHeight: 20, marginTop: 6, marginBottom: 10, textAlign: 'center' },
  coverBtn: {
    minWidth: 210,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 18,
    marginTop: 10,
  },
  coverBtnText: { fontSize: 15, fontWeight: '600' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: {
    maxHeight: '80%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20 },
  sheetTitleBox: { flex: 1, marginRight: 12 },
  sheetTitle: { fontSize: 18, fontWeight: '700' },
  sheetSub: { fontSize: 13, marginTop: 2 },
  note: { fontSize: 12.5, lineHeight: 18, marginTop: 10, paddingHorizontal: 20 },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    marginTop: 12,
    marginHorizontal: 20,
  },
  nextText: { fontSize: 14, fontWeight: '600', marginLeft: 8 },
  list: { marginTop: 8, flexGrow: 0 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 20 },
  flag: { fontSize: 20, width: 34 },
  rowName: { flex: 1, fontSize: 15 },
  rowDetail: { fontSize: 12, marginHorizontal: 12 },
});
