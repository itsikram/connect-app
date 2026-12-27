import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Modal from '../../components/SystemBarsModal';
import KeyboardSafeView from '../../components/KeyboardSafeView';
import { ChessIcon } from './icons';
import { C } from './theme';
import type { GameName } from './types';

export interface SheetContent {
  /** Names the content, so a new one starts at the top. */
  id: string;
  title: string;
  text?: string;
  art?: React.ReactNode;
  body?: React.ReactNode;
  actions?: React.ReactNode;
  /** Behind the card: confetti. */
  behind?: React.ReactNode;
  /** A question in the middle, or a sheet that comes up from the bottom. */
  kind?: 'card' | 'sheet';
  onClose: () => void;
}

/**
 * The one dialog of a game's screen (chess and carrom). Whatever it has to show goes through here,
 * because an iPhone never shows two modals at once.
 */
export const ChessSheet: React.FC<{ content: SheetContent | null; game?: GameName }> = ({ content, game = 'chess' }) => {
  if (!content) return null;
  const { id, title, text, art, body, actions, behind, kind = 'card', onClose } = content;
  const sheet = kind === 'sheet';
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardSafeView force>
        <View style={[styles.backdrop, sheet && styles.backdropSheet]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
          {behind}
          <View key={id} style={[styles.card, sheet ? styles.sheet : null]} testID={`${game}-${id}`} accessibilityViewIsModal>
            {sheet && <View style={styles.grabber} />}
            <Pressable style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} testID={`${game}-dialog-close`}>
              <ChessIcon name="close" size={17} color={C.muted} />
            </Pressable>
            {art}
            <Text style={[styles.title, sheet && styles.left]} accessibilityRole="header">
              {title}
            </Text>
            {Boolean(text) && <Text style={[styles.text, sheet && styles.left]}>{text}</Text>}
            {body ? (
              <ScrollView style={styles.body} contentContainerStyle={styles.bodyIn} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {body}
              </ScrollView>
            ) : null}
            {actions ? <View style={styles.actions}>{actions}</View> : null}
          </View>
        </View>
      </KeyboardSafeView>
    </Modal>
  );
};

/** Two buttons side by side. */
export const Pair: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <View style={styles.pair}>
    {React.Children.map(children, (child) => (
      <View style={styles.half}>{child}</View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18, backgroundColor: 'rgba(4, 9, 16, 0.72)' },
  backdropSheet: { justifyContent: 'flex-end', padding: 0 },
  card: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '94%',
    padding: 20,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: C.line2,
    backgroundColor: C.raised,
  },
  // One down: on some screens a hairline of the page showed under it.
  sheet: { maxWidth: 560, maxHeight: '90%', marginBottom: -1, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottomWidth: 0, paddingTop: 10, paddingBottom: 24 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.line2, marginBottom: 12 },
  close: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 2,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
  },
  title: { color: C.text, fontSize: 21, fontWeight: '800', textAlign: 'center', paddingHorizontal: 34 },
  text: { color: C.muted, fontSize: 14.5, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  left: { textAlign: 'left', paddingLeft: 0 },
  body: { flexGrow: 0, flexShrink: 1, marginTop: 14 },
  bodyIn: { paddingBottom: 2, gap: 14 },
  actions: { marginTop: 16, gap: 10 },
  pair: { flexDirection: 'row', justifyContent: 'space-between' },
  half: { width: '48.6%' },
});
