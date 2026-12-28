import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { SheetContent } from '../chess/ChessSheet';
import { C } from '../chess/theme';
import { words } from './shared';
import type { ParlorKey } from './types';

export const howToPlay = (game: ParlorKey, onClose: () => void): SheetContent => ({
  id: 'help',
  kind: 'sheet',
  title: 'How to play',
  onClose,
  body: (
    <View style={styles.list}>
      {words.HOW_TO_PLAY[game].map(([head, text]) => (
        <View key={head}>
          <Text style={styles.head}>{head}</Text>
          <Text style={styles.text}>{text}</Text>
        </View>
      ))}
    </View>
  ),
});

const styles = StyleSheet.create({
  list: { gap: 12 },
  head: { color: C.accent2, fontSize: 14.5, fontWeight: '800' },
  text: { color: C.text, fontSize: 14, lineHeight: 20, marginTop: 2 },
});
