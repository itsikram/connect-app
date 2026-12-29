import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { THEME } from './constants';
import type { LudoLevel } from './lan/rules';
import { LEVEL_NAMES, LEVEL_TEXT } from './levels';

export interface Choice<T extends string> {
  id: T;
  name: string;
  text: string;
  /** Lit bars over the name, of three. */
  bars?: number;
}

/** One of a few cards next to each other. */
export const ChoiceCards = <T extends string>({
  choices,
  value,
  onChange,
  label,
  testID,
}: {
  choices: Choice<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  testID: string;
}) => (
  <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
    {choices.map(({ id, name, text, bars }) => {
      const on = id === value;
      return (
        <TouchableOpacity
          key={id}
          style={[styles.card, on && styles.cardOn]}
          onPress={() => onChange(id)}
          accessibilityRole="radio"
          accessibilityLabel={`${name}: ${text}`}
          accessibilityState={{ checked: on }}
          testID={`${testID}-${id}`}
        >
          {bars ? (
            <View style={styles.bars}>
              {[1, 2, 3].map((bar) => (
                <View key={bar} style={[styles.bar, { height: 4 + bar * 5 }, bar <= bars && styles.barOn]} />
              ))}
            </View>
          ) : null}
          <Text style={styles.name}>{name}</Text>
          <Text style={styles.text}>{text}</Text>
        </TouchableOpacity>
      );
    })}
  </View>
);

const LEVELS: Choice<LudoLevel>[] = (Object.keys(LEVEL_NAMES) as LudoLevel[]).map((id, index) => ({
  id,
  name: LEVEL_NAMES[id],
  text: LEVEL_TEXT[id],
  bars: index + 1,
}));

/** Easy, medium or hard. */
export const LevelPicker: React.FC<{ level: LudoLevel; onChange: (level: LudoLevel) => void }> = ({ level, onChange }) => (
  <ChoiceCards choices={LEVELS} value={level} onChange={onChange} label="Computer level" testID="ludo-level" />
);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  card: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.surface,
  },
  cardOn: { borderColor: THEME.accent, backgroundColor: 'rgba(18, 200, 234, 0.12)' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 19, marginBottom: 5 },
  bar: { width: 5, borderRadius: 2, backgroundColor: THEME.borderStrong },
  barOn: { backgroundColor: THEME.accent },
  name: { color: THEME.text, fontSize: 14.5, fontWeight: '800' },
  text: { color: THEME.muted, fontSize: 11, lineHeight: 14, textAlign: 'center', marginTop: 2 },
});
