import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { SheetContent } from '../chess/ChessSheet';
import { C } from '../chess/theme';
import { Btn } from '../chess/ui';
import { HOW_TO_PLAY, VARIANT_NAMES, VARIANT_TEXT } from './words';
import { VARIANTS } from './pickers';

// The website shoots by pulling back, and so does the app where that is switched on.
const [, , ...RULES] = HOW_TO_PLAY;
const SLIDE_STEPS: typeof HOW_TO_PLAY = [
  ['Place the striker', "Slide it along your line. The arrows beside it move it a little. It can't stand on a piece."],
  ['Aim', 'Touch the board where you want to shoot. The line stays when you lift your finger, and the round arrows turn it a little.'],
  ['Slide to shoot', 'Slide the bar to the right for the power and let go. Slide it back to cancel.'],
];

/** The rules on one sheet. `pull`: this phone shoots by pulling back. */
export const howToPlay = (onClose: () => void, pull = false): SheetContent => ({
  id: 'how-to',
  kind: 'sheet',
  title: 'How to play',
  onClose,
  body: (
    <>
      {(pull ? HOW_TO_PLAY : [...SLIDE_STEPS, ...RULES]).map(([title, text], index) => (
        <View key={title} style={styles.step}>
          <View style={styles.number}>
            <Text style={styles.numberText}>{index + 1}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.text}>{text}</Text>
          </View>
        </View>
      ))}
      {VARIANTS.map((id) => (
        <View key={id} style={styles.variant}>
          <Text style={styles.title}>{VARIANT_NAMES[id]}</Text>
          <Text style={styles.text}>{VARIANT_TEXT[id]}</Text>
        </View>
      ))}
    </>
  ),
  actions: <Btn tone="main" label="Got it" onPress={onClose} testID="carrom-how-to-close" />,
});

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: 12 },
  number: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(18, 200, 234, 0.18)' },
  numberText: { color: C.accent2, fontSize: 13, fontWeight: '800' },
  title: { color: C.text, fontSize: 15, fontWeight: '800' },
  text: { color: C.muted, fontSize: 13.5, lineHeight: 19, marginTop: 1 },
  variant: { padding: 12, borderRadius: 14, backgroundColor: 'rgba(255, 255, 255, 0.05)' },
});
