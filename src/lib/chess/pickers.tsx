import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import VoiceTextInput from '../../components/VoiceTextInput';
import { ChessIcon } from './icons';
import { PieceArt } from './PieceArt';
import { C, LEVEL_NAMES } from './theme';
import { Avatar } from './ui';
import type { useConnectSearch } from '../ludo/useConnectSearch';
import type { ConnectUser } from '../ludo/types';
import type { ChessLevel, GameName } from './types';

export type ColorChoice = 'w' | 'b' | 'random';
export const COLOR_CHOICES: [ColorChoice, string][] = [
  ['w', 'White'],
  ['random', 'Random'],
  ['b', 'Black'],
];
const LEVEL_TEXT: Record<ChessLevel, string> = { easy: 'Relaxed, makes mistakes', medium: 'A fair fight', hard: 'Thinks further ahead' };

export const ColorPicker: React.FC<{ color: ColorChoice; onChange: (color: ColorChoice) => void }> = ({ color, onChange }) => (
  <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Your colour">
    {COLOR_CHOICES.map(([id, label]) => (
      <Pressable
        key={id}
        onPress={() => onChange(id)}
        accessibilityRole="radio"
        accessibilityLabel={label}
        accessibilityState={{ checked: color === id }}
        testID={`chess-color-${id}`}
        style={[styles.option, color === id && styles.on]}
      >
        <View style={styles.kings}>
          {id === 'random' ? (
            <>
              <PieceArt type="k" color="w" size={34} />
              <View style={{ marginLeft: -14 }}>
                <PieceArt type="k" color="b" size={34} />
              </View>
            </>
          ) : (
            <PieceArt type="k" color={id} size={38} />
          )}
        </View>
        <Text style={styles.optionText}>{label}</Text>
      </Pressable>
    ))}
  </View>
);

export const LevelPicker: React.FC<{
  level: ChessLevel;
  onChange: (level: ChessLevel) => void;
  game?: GameName;
  /** What each level is like, in the words of the game. */
  texts?: Record<ChessLevel, string>;
}> = ({ level, onChange, game = 'chess', texts = LEVEL_TEXT }) => (
  <View style={styles.levels} accessibilityRole="radiogroup" accessibilityLabel="Level">
    {(Object.keys(LEVEL_NAMES) as ChessLevel[]).map((id, index) => (
      <Pressable
        key={id}
        onPress={() => onChange(id)}
        accessibilityRole="radio"
        accessibilityLabel={`${LEVEL_NAMES[id]}: ${texts[id]}`}
        accessibilityState={{ checked: level === id }}
        testID={`${game}-level-${id}`}
        style={[styles.level, level === id && styles.on]}
      >
        <View style={styles.bars}>
          {[0, 1, 2].map((bar) => (
            <View key={bar} style={[styles.bar, { height: 8 + bar * 6, backgroundColor: bar <= index ? C.accent : C.line2 }]} />
          ))}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.levelName}>{LEVEL_NAMES[id]}</Text>
          <Text style={styles.levelText}>{texts[id]}</Text>
        </View>
        {level === id && <ChessIcon name="check" size={18} color={C.accent} />}
      </Pressable>
    ))}
  </View>
);

/** The player's connects, with a search. `picked` is the chosen person's id. */
export const PeoplePicker: React.FC<{
  search: ReturnType<typeof useConnectSearch>;
  picked?: string | null;
  onPick: (person: ConnectUser | null) => void;
  action?: string;
  game?: GameName;
}> = ({ search, picked, onPick, action = 'Invite', game = 'chess' }) => {
  const query = search.query.trim();
  const people = query.length >= 2 ? search.results : search.list;
  return (
    <View>
      <View style={styles.search}>
        <ChessIcon name="search" size={18} color={C.muted} />
        <VoiceTextInput
          style={styles.searchInput}
          value={search.query}
          onChangeText={search.onChange}
          placeholder="Search people"
          placeholderTextColor={C.muted}
          accessibilityLabel="Search people"
          autoCorrect={false}
          testID={`${game}-people-search`}
        />
      </View>
      {search.loading ? (
        <ActivityIndicator color={C.accent} style={styles.note} />
      ) : people.length === 0 ? (
        <Text style={[styles.note, styles.noteText]}>{query.length >= 2 ? 'Nobody found' : 'Search for someone to play with'}</Text>
      ) : (
        people.slice(0, 30).map((person) => {
          const id = String(person._id);
          const chosen = id === String(picked || '');
          return (
            <Pressable
              key={id}
              onPress={() => onPick(chosen ? null : person)}
              accessibilityRole="button"
              accessibilityLabel={`${action} ${person.fullName || 'this person'}`}
              accessibilityState={{ selected: chosen }}
              testID={`${game}-person-${id}`}
              style={({ pressed }) => [styles.person, chosen && styles.on, pressed && { opacity: 0.8 }]}
            >
              <Avatar player={{ name: person.fullName, avatar: person.profilePic }} size={38} />
              <Text style={styles.personName} numberOfLines={1}>
                {person.fullName || 'Unknown'}
              </Text>
              {chosen ? <ChessIcon name="check" size={18} color={C.accent} /> : <Text style={styles.personAction}>{action}</Text>}
            </Pressable>
          );
        })
      )}
    </View>
  );
};

/** A name, typed or spoken (as everywhere in the app). */
export const Field: React.FC<React.ComponentProps<typeof VoiceTextInput>> = (props) => (
  <VoiceTextInput wrapperStyle={styles.fieldBox} placeholderTextColor={C.muted} maxLength={40} {...props} style={[styles.field, props.style]} />
);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  option: {
    width: '31.6%',
    paddingVertical: 10,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: 'rgba(148, 180, 210, 0.16)',
  },
  on: { borderColor: C.accent, backgroundColor: 'rgba(18, 200, 234, 0.2)' },
  kings: { height: 40, flexDirection: 'row', alignItems: 'center' },
  optionText: { color: C.text, fontSize: 13.5, fontWeight: '700', marginTop: 4 },
  levels: { gap: 8 },
  level: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 60,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 20 },
  bar: { width: 5, borderRadius: 2 },
  levelName: { color: C.text, fontSize: 15.5, fontWeight: '800' },
  levelText: { color: C.muted, fontSize: 12.5, marginTop: 1 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 48,
    paddingHorizontal: 14,
    marginBottom: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line2,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  searchInput: { flex: 1, minWidth: 0, color: C.text, fontSize: 15.5, paddingVertical: 8 },
  note: { paddingVertical: 20 },
  noteText: { color: C.muted, fontSize: 14, textAlign: 'center' },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 54,
    paddingHorizontal: 9,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  personName: { flex: 1, minWidth: 0, color: C.text, fontSize: 15, fontWeight: '700' },
  personAction: { color: C.accent2, fontSize: 13.5, fontWeight: '800' },
  fieldBox: { flex: 0, minHeight: 48, alignSelf: 'stretch' },
  field: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.line2,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    color: C.text,
    fontSize: 15.5,
  },
});
