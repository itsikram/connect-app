import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { REACT_ART } from './reactArt';

export const REACT_TYPES = ['like', 'love', 'haha', 'wow', 'sad', 'angry'] as const;
export type ReactType = (typeof REACT_TYPES)[number];

export const REACT_LABELS: Record<string, string> = {
  like: 'Like',
  love: 'Love',
  haha: 'Haha',
  wow: 'Wow',
  sad: 'Sad',
  angry: 'Angry',
};

export const getReactLabel = (type?: string | false | null) =>
  (type && REACT_LABELS[type]) || 'Like';

export const uniquePlacedReacts = (reacts: any[] = []) =>
  REACT_TYPES.filter((key) => reacts.some((react) => react?.type === key));

type IconProps = { size?: number };

export const ReactIcon = ({ type, size = 28 }: { type?: string | false | null } & IconProps) => {
  const Art = REACT_ART[String(type || 'like').toLowerCase()] || REACT_ART.like;
  return <Art size={size} />;
};

// Chat saves a message reaction as an emoji. These are the ones Connect has its
// own drawing for (same list as the website); any other emoji shows as it is.
const CHAT_REACTS: Record<string, string> = {
  '👍': 'like',
  '❤': 'love',
  '😂': 'haha',
  '😆': 'haha',
  '😮': 'wow',
  '😲': 'wow',
  '😢': 'sad',
  '😡': 'angry',
  '😠': 'angry',
  '🥰': 'adore',
  '😍': 'inlove',
  '😘': 'kissing',
  '🔥': 'fire',
  '💋': 'lips',
};

export const ChatReactIcon = ({ emoji, size = 18 }: { emoji: string } & IconProps) => {
  const type = CHAT_REACTS[String(emoji || '').replace(/\uFE0F/g, '')];
  return type ? (
    <ReactIcon type={type} size={size} />
  ) : (
    <Text style={{ fontSize: size * 0.8, lineHeight: size }}>{emoji}</Text>
  );
};

export const CurrentReactIcon = ({ reactType, size = 18 }: { reactType?: string | false | null; size?: number }) => (
  <ReactIcon type={reactType || 'like'} size={size} />
);

export const PlacedReactIcons = ({ placedReacts = [] }: { placedReacts?: string[] }) => (
  <View style={styles.placedRow}>
    {REACT_TYPES.filter((key) => placedReacts.includes(key)).map((key) => (
      <View key={key} style={styles.placedIcon}>
        <ReactIcon type={key} size={20} />
      </View>
    ))}
  </View>
);

export const ReactPicker = ({
  reactType,
  onSelect,
  backgroundColor,
  borderColor,
}: {
  reactType?: string | false | null;
  onSelect: (type: string) => void;
  backgroundColor: string;
  borderColor: string;
}) => (
  <View style={[styles.picker, { backgroundColor, borderColor }]}>
    {REACT_TYPES.map((key) => (
      <TouchableOpacity
        key={key}
        onPress={() => onSelect(key)}
        style={[styles.pickerCell, reactType === key && styles.pickerCellActive]}
        activeOpacity={0.75}
        accessibilityLabel={REACT_LABELS[key]}
      >
        <ReactIcon type={key} size={28} />
      </TouchableOpacity>
    ))}
  </View>
);

const styles = StyleSheet.create({
  placedRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  placedIcon: {
    width: 20,
    height: 30,
    marginRight: -3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
  },
  pickerCell: {
    width: 34,
    height: 34,
    padding: 3,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerCellActive: {
    backgroundColor: 'rgba(7, 144, 176, 0.12)',
  },
});
