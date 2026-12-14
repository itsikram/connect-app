import React from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { SCREEN_SHARE_UNSUPPORTED_MESSAGE } from '../../lib/screenShare';

/** "You are sharing your screen [Stop]" across the top of the call screen. */
export function ScreenShareBanner({
  sharing,
  starting,
  connected,
  onStop,
}: {
  sharing: boolean;
  starting: boolean;
  connected: boolean;
  onStop: () => void;
}) {
  if (!sharing && !starting) return null;
  let label = 'You are sharing your screen';
  if (!sharing) label = connected ? 'Starting screen share…' : 'Your screen will be shared when the call connects';
  return (
    <View style={styles.banner} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Icon name="screen-share" size={18} color="#fff" />
      <Text style={styles.bannerText} numberOfLines={2}>{label}</Text>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Stop sharing your screen"
        style={styles.stop}
        onPress={onStop}
      >
        <Text style={styles.stopText}>Stop</Text>
      </TouchableOpacity>
    </View>
  );
}

/**
 * The screen-sharing menu behind the call screen's "Screen" control: share
 * mine / stop, or ask the other person to share theirs.
 */
export function openScreenShareMenu({
  name,
  supported,
  active,
  canRequest,
  onToggle,
  onRequest,
}: {
  name?: string;
  supported: boolean;
  active: boolean;
  canRequest: boolean;
  onToggle: () => void;
  onRequest: () => void;
}) {
  const buttons: { text: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void }[] = [];
  if (active) {
    buttons.push({ text: 'Stop sharing', style: 'destructive', onPress: onToggle });
  } else if (supported) {
    buttons.push({ text: 'Share screen', onPress: onToggle });
  }
  if (canRequest) buttons.push({ text: 'Request screen share', onPress: onRequest });
  buttons.push({ text: 'Cancel', style: 'cancel' });
  const who = name || 'the other person';
  const message = supported || active
    ? `Share your screen with ${who}, or ask ${who} to share theirs.`
    : `${SCREEN_SHARE_UNSUPPORTED_MESSAGE}\n\nYou can ask ${who} to share their screen.`;
  Alert.alert('Screen sharing', message, buttons, { cancelable: true });
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    maxWidth: '92%',
    marginTop: 8,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(0,168,132,0.94)',
    gap: 8,
  },
  bannerText: { color: '#fff', fontSize: 14, fontWeight: '600', flexShrink: 1 },
  stop: { backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  stopText: { color: '#b3261e', fontWeight: '700', fontSize: 14 },
});
