import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { C } from './theme';
import { IconBtn } from './ui';
import type { ChessIconName } from './icons';
import type { GameName } from './types';

export interface HeaderButton {
  icon: ChessIconName;
  label: string;
  onPress: () => void;
  on?: boolean;
  disabled?: boolean;
  testID?: string;
}

export const Header: React.FC<{
  title: string;
  subtitle?: string;
  /** The connection, as a dot: fine, or being restored. */
  live?: 'ok' | 'wait';
  onBack: () => void;
  backLabel: string;
  buttons?: (HeaderButton | false | null | undefined)[];
  game?: GameName;
}> = ({ title, subtitle, live, onBack, backLabel, buttons = [], game = 'chess' }) => (
  <View style={styles.header}>
    <IconBtn icon="back" label={backLabel} onPress={onBack} testID={`${game}-back`} />
    <View style={styles.words}>
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      {Boolean(subtitle) && (
        <View style={styles.line}>
          {live && <View style={[styles.dot, { backgroundColor: live === 'ok' ? C.success : C.warn }]} />}
          <Text style={styles.subtitle} numberOfLines={1} testID={`${game}-subtitle`}>
            {subtitle}
          </Text>
        </View>
      )}
    </View>
    {buttons.map((button) => button && <IconBtn key={button.label} {...button} />)}
  </View>
);

const styles = StyleSheet.create({
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8 },
  words: { flex: 1, minWidth: 0, paddingHorizontal: 4 },
  title: { color: C.text, fontSize: 19, fontWeight: '800' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  subtitle: { flexShrink: 1, color: C.muted, fontSize: 12.5, fontWeight: '600' },
});
