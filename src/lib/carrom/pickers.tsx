import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChessIcon } from '../chess/icons';
import type { ColorChoice } from '../chess/pickers';
import { C } from '../chess/theme';
import { PieceArt } from './PieceArt';
import { VARIANT_NAMES, VARIANT_TEXT } from './words';
import type { CarromLevel, CarromVariant } from './types';

export const LEVEL_TEXT: Record<CarromLevel, string> = { easy: 'Relaxed, misses a lot', medium: 'A fair fight', hard: 'Seldom misses' };
export const VARIANTS = Object.keys(VARIANT_NAMES) as CarromVariant[];

export const VariantPicker: React.FC<{ variant: CarromVariant; onChange: (variant: CarromVariant) => void }> = ({ variant, onChange }) => (
  <View style={styles.list} accessibilityRole="radiogroup" accessibilityLabel="Way to play">
    {VARIANTS.map((id) => (
      <Pressable
        key={id}
        onPress={() => onChange(id)}
        accessibilityRole="radio"
        accessibilityLabel={`${VARIANT_NAMES[id]}. ${VARIANT_TEXT[id]}`}
        accessibilityState={{ checked: variant === id }}
        testID={`carrom-variant-${id}`}
        style={[styles.variant, variant === id && styles.on]}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{VARIANT_NAMES[id]}</Text>
          <Text style={styles.text}>{VARIANT_TEXT[id]}</Text>
        </View>
        {variant === id && <ChessIcon name="check" size={18} color={C.accent} />}
      </Pressable>
    ))}
  </View>
);

const COLORS: Record<CarromVariant, [ColorChoice, string][]> = {
  classic: [
    ['w', 'White'],
    ['random', 'Random'],
    ['b', 'Black'],
  ],
  // There the pieces are for both; white is just the one who begins.
  points: [
    ['w', 'I start'],
    ['random', 'Random'],
    ['b', 'They start'],
  ],
};

export const ColorPicker: React.FC<{ variant: CarromVariant; color: ColorChoice; onChange: (color: ColorChoice) => void }> = ({ variant, color, onChange }) => (
  <View>
    <Text style={styles.label}>{variant === 'classic' ? 'Your pieces. White starts.' : 'Who starts?'}</Text>
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={variant === 'classic' ? 'Your pieces' : 'Who starts'}>
      {COLORS[variant].map(([id, label]) => (
        <Pressable
          key={id}
          onPress={() => onChange(id)}
          accessibilityRole="radio"
          accessibilityLabel={label}
          accessibilityState={{ checked: color === id }}
          testID={`carrom-color-${id}`}
          style={[styles.option, color === id && styles.on]}
        >
          {variant === 'classic' && (
            <View style={styles.discs}>
              {id !== 'b' && <PieceArt kind="w" size={36} />}
              {id !== 'w' && (
                <View style={id === 'random' && { marginLeft: -12 }}>
                  <PieceArt kind="b" size={36} />
                </View>
              )}
            </View>
          )}
          <Text style={styles.optionText}>{label}</Text>
        </Pressable>
      ))}
    </View>
  </View>
);

const styles = StyleSheet.create({
  list: { gap: 8 },
  variant: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  on: { borderColor: C.accent, backgroundColor: 'rgba(18, 200, 234, 0.2)' },
  name: { color: C.text, fontSize: 15.5, fontWeight: '800' },
  text: { color: C.muted, fontSize: 12.5, lineHeight: 17, marginTop: 1 },
  label: { color: C.muted, fontSize: 13, fontWeight: '700', marginBottom: 7 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  option: {
    width: '31.6%',
    minHeight: 48,
    paddingVertical: 9,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: 'rgba(148, 180, 210, 0.12)',
  },
  discs: { height: 36, flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  optionText: { color: C.text, fontSize: 13.5, fontWeight: '700' },
});
