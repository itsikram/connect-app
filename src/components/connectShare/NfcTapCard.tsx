import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useReduceMotion } from '../glass/motion';
import type { NfcState } from '../../lib/connectShare/native';
import { useShareColors } from './ui';

/** Two phones meeting back to back, with NFC waves between them. */
function TapArt({ color, muted, active }: { color: string; muted: string; active: boolean }) {
  const reduce = useReduceMotion();
  const shift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active || reduce) {
      shift.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(shift, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.delay(250),
        Animated.timing(shift, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.delay(400),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, reduce, shift]);
  const left = shift.interpolate({ inputRange: [0, 1], outputRange: [0, 7] });
  const right = shift.interpolate({ inputRange: [0, 1], outputRange: [0, -7] });
  return (
    <View style={styles.art} accessible={false}>
      <Animated.View style={{ transform: [{ translateX: left }, { rotate: '-8deg' }] }}>
        <Svg width={26} height={44} viewBox="0 0 26 44">
          <Rect x={1.5} y={1.5} width={23} height={41} rx={5} stroke={muted} strokeWidth={2} fill="none" />
          <Rect x={9} y={5} width={8} height={2} rx={1} fill={muted} />
        </Svg>
      </Animated.View>
      <Svg width={22} height={30} viewBox="0 0 22 30" style={styles.waves}>
        <Path d="M6 9 Q10 15 6 21" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" />
        <Path d="M11 5 Q17 15 11 25" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" opacity={0.75} />
        <Path d="M16 1.5 Q24 15 16 28.5" stroke={color} strokeWidth={2.2} fill="none" strokeLinecap="round" opacity={0.45} />
      </Svg>
      <Animated.View style={{ transform: [{ translateX: right }, { rotate: '8deg' }] }}>
        <Svg width={26} height={44} viewBox="0 0 26 44">
          <Rect x={1.5} y={1.5} width={23} height={41} rx={5} stroke={color} strokeWidth={2} fill="none" />
          <Rect x={9} y={5} width={8} height={2} rx={1} fill={color} />
        </Svg>
      </Animated.View>
    </View>
  );
}

/**
 * Tap to share. With files picked this phone reads the other one (send);
 * without, it can be read (receive). Hidden on phones without NFC.
 */
export default function NfcTapCard({
  nfc,
  sending,
  onTurnOn,
}: {
  nfc: NfcState;
  sending: boolean;
  onTurnOn: () => void;
}) {
  const c = useShareColors();
  if (!nfc.supported) return null;
  const off = !nfc.enabled;
  const title = off ? 'NFC is off' : sending ? 'Tap phones to send' : 'Tap phones to receive';
  const text = off
    ? 'Turn on NFC to connect by holding two phones together.'
    : sending
      ? 'Hold the back of your phone against theirs. Their Connect Share must be open.'
      : nfc.hce
        ? 'Keep this screen open. When they tap, their files come to you.'
        : 'This phone can tap to send, but not be tapped. Use the list above to receive.';
  return (
    <View
      style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}
      accessible
      accessibilityLabel={`${title}. ${text}`}
    >
      <TapArt color={off ? c.muted : c.primary} muted={c.muted} active={!off} />
      <View style={styles.texts}>
        <Text style={[styles.title, { color: c.text }]}>{title}</Text>
        <Text style={[styles.text, { color: c.muted }]}>{text}</Text>
      </View>
      {off ? (
        <Pressable
          onPress={onTurnOn}
          style={({ pressed }) => [styles.button, { backgroundColor: c.primary }, pressed && { opacity: 0.8 }]}
          accessibilityRole="button"
          accessibilityLabel="Turn on NFC"
        >
          <Text style={[styles.buttonText, { color: c.onPrimary }]}>Turn on</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, borderWidth: 1, borderRadius: 18, padding: 14 },
  art: { width: 86, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  waves: { marginHorizontal: 1 },
  texts: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: '700' },
  text: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  button: { borderRadius: 999, paddingHorizontal: 14, minHeight: 36, justifyContent: 'center' },
  buttonText: { fontSize: 13.5, fontWeight: '700' },
});
