import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { SheetContent } from '../chess/ChessSheet';
import { C } from '../chess/theme';
import { Btn } from '../chess/ui';
import { HOW_TO_PLAY, VARIANT_NAMES, VARIANT_TEXT } from './words';
import { VARIANTS } from './pickers';

/** The rules on one sheet. */
export const howToPlay = (onClose: () => void): SheetContent => ({
  id: 'how-to',
  kind: 'sheet',
  title: 'How to play',
  onClose,
  body: (
    <>
      {HOW_TO_PLAY.map(([title, text], index) => (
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
