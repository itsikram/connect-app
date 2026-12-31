import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChessIcon, type ChessIconName } from '../chess/icons';
import { C } from '../chess/theme';

const HOLD_MS = 350;
const EVERY_MS = 60;

/** A small step for a tap; held down it goes on. `count` is 0 for the first one. */
export const StepButton: React.FC<{
  icon: ChessIconName;
  mirrored?: boolean;
  caption: string;
  label: string;
  height: number;
  enabled: boolean;
  onStep: (count: number) => void;
  testID: string;
}> = ({ icon, mirrored, caption, label, height, enabled, onStep, testID }) => {
  const [held, setHeld] = useState(false);
  const live = useRef(onStep);
  live.current = onStep;
  useEffect(() => {
    if (!enabled) setHeld(false);
    if (!held || !enabled) return undefined;
    let count = 0;
    const timer = setInterval(() => live.current((count += 1)), EVERY_MS);
    return () => clearInterval(timer);
  }, [held, enabled]);
  return (
    <Pressable
      testID={testID}
      disabled={!enabled}
      style={({ pressed }) => [styles.button, { height }, pressed && styles.pressed, !enabled && styles.off]}
      onPress={() => onStep(0)}
      delayLongPress={HOLD_MS}
      onLongPress={() => setHeld(true)}
      onPressOut={() => setHeld(false)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
    >
      <View style={mirrored && styles.mirrored}>
        <ChessIcon name={icon} size={19} color={C.text} />
      </View>
      <Text style={styles.caption} allowFontScaling={false}>
        {caption}
      </Text>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  button: {
    width: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line2,
    backgroundColor: C.raised2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: 'rgba(18, 200, 234, 0.24)', borderColor: C.accent },
  off: { opacity: 0.4 },
  mirrored: { transform: [{ scaleX: -1 }] },
  caption: { color: C.muted, fontSize: 10, lineHeight: 13, fontWeight: '700' },
});
