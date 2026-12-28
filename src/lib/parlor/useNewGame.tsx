import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SheetContent } from '../chess/ChessSheet';
import { Field, LevelPicker, PeoplePicker } from '../chess/pickers';
import { C, LEVEL_NAMES } from '../chess/theme';
import { Btn } from '../chess/ui';
import { useConnectSearch } from '../ludo/useConnectSearch';
import type { ConnectUser } from '../ludo/types';
import { CONFIG } from './config';
import { words } from './shared';
import type { ParlorKey, ParlorLevel, ParlorMode } from './types';

const DETAILS: Record<ParlorMode, [string, string]> = {
  online: ['Play online', 'Invite connects, wherever they are'],
  computer: ['Vs computer', 'Pick how well it plays'],
  local: ['Pass & play', 'Everyone uses this phone'],
};

/** A row of choices of which one is picked. */
const Choices: React.FC<{ label: string; values: number[]; value: number; onChange: (value: number) => void; testID: string }> = ({ label, values, value, onChange, testID }) => (
  <View>
    <Text style={styles.label}>{label}</Text>
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {values.map((one) => (
        <Pressable
          key={one}
          onPress={() => onChange(one)}
          accessibilityRole="radio"
          accessibilityState={{ checked: value === one }}
          accessibilityLabel={`${label}: ${one}`}
          testID={`${testID}-${one}`}
          style={[styles.choice, value === one && styles.on]}
        >
          <Text style={styles.choiceText}>{one}</Text>
        </Pressable>
      ))}
    </View>
  </View>
);

/** What a new game needs to know: who to play with, how strong, how long. */
export const useNewGame = ({
  game,
  mode,
  me,
  busy,
  onStart,
  onClose,
}: {
  game: ParlorKey;
  mode: ParlorMode | null;
  me: string;
  busy: boolean;
  onStart: (setup: { seats: Record<string, any>[]; options: Record<string, any> }) => void;
  onClose: () => void;
}): SheetContent | null => {
  const others = CONFIG[game].seats - 1;
  const lastKey = `${game}.lastSetup`;
  const [level, setLevel] = useState<ParlorLevel>('medium');
  const [rounds, setRounds] = useState(words.ROUND_CHOICES[0]);
  const [players, setPlayers] = useState(2);
  const [names, setNames] = useState<string[]>(['', '', '']);
  const [picked, setPicked] = useState<ConnectUser[]>([]);
  const search = useConnectSearch(me, mode === 'online');

  useEffect(() => {
    AsyncStorage.getItem(lastKey)
      .then((stored) => {
        const last = JSON.parse(stored || '{}') || {};
        if (last.level in LEVEL_NAMES) setLevel(last.level);
        if (words.ROUND_CHOICES.includes(last.rounds)) setRounds(last.rounds);
        if ([2, 3, 4].includes(last.players)) setPlayers(last.players);
      })
      .catch(() => {});
  }, [lastKey]);
  useEffect(() => {
    if (mode) setPicked([]);
  }, [mode]);

  if (!mode) return null;
  const humans = others === 1 ? 2 : players;
  const computers = mode === 'computer' ? others : mode === 'local' ? CONFIG[game].seats - humans : 0;
  const start = () => {
    AsyncStorage.setItem(lastKey, JSON.stringify({ level, rounds, players })).catch(() => {});
    const seats = Array.from({ length: others }, (_, i) => {
      if (mode === 'online') {
        const person = picked[i];
        return person ? { kind: 'invite', profileId: String(person._id), name: person.fullName, avatar: person.profilePic } : { kind: 'open' };
      }
      if (mode === 'local' && i < humans - 1) return { kind: 'local', name: names[i].trim() || `Player ${i + 2}` };
      return { kind: 'bot', level };
    });
    onStart({ seats, options: game === 'police' ? { rounds } : {} });
  };
  const toggle = (person: ConnectUser | null) => {
    if (!person) {
      setPicked((now) => (others === 1 ? [] : now.slice(0, -1)));
      return;
    }
    setPicked((now) => {
      if (now.some((one) => one._id === person._id)) return now.filter((one) => one._id !== person._id);
      return others === 1 ? [person] : [...now, person].slice(-others);
    });
  };
  const [title, text] = DETAILS[mode];
  return {
    id: 'new-game',
    kind: 'sheet',
    title,
    text,
    onClose,
    body: (
      <>
        {mode === 'local' && others > 1 && <Choices label="People playing" values={[2, 3, 4]} value={players} onChange={setPlayers} testID={`${game}-players`} />}
        {/* The level first: on a small phone the last part of the sheet is below the edge. */}
        {computers > 0 && <LevelPicker level={level} onChange={setLevel} game={game} texts={words.LEVEL_TEXT[game]} />}
        {game === 'police' && <Choices label="Rounds" values={words.ROUND_CHOICES} value={rounds} onChange={setRounds} testID={`${game}-rounds`} />}
        {mode === 'local' &&
          Array.from({ length: humans - 1 }, (_, i) => (
            <Field
              key={i}
              value={names[i]}
              onChangeText={(value: string) => setNames((now) => now.map((name, at) => (at === i ? value : name)))}
              placeholder={`Name of player ${i + 2}`}
              accessibilityLabel={`Name of player ${i + 2}`}
              testID={`${game}-name-${i + 2}`}
            />
          ))}
        {mode === 'online' && (
          <>
            {picked.length > 0 && (
              <Text style={styles.label} testID={`${game}-picked`}>
                Inviting {picked.map((person) => words.firstName(person.fullName)).join(', ')}
              </Text>
            )}
            <PeoplePicker search={search} picked={picked[picked.length - 1]?._id} onPick={toggle} game={game} />
          </>
        )}
      </>
    ),
    actions: (
      <Btn
        tone="main"
        testID={`${game}-start`}
        label={mode !== 'online' ? 'Start game' : picked.length ? 'Send invitations' : 'Create a link to share'}
        busy={busy}
        onPress={start}
      />
    ),
  };
};

const styles = StyleSheet.create({
  label: { color: C.muted, fontSize: 13, fontWeight: '700', marginBottom: 6 },
  row: { flexDirection: 'row', gap: 8 },
  choice: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1.5, borderColor: C.line, backgroundColor: 'rgba(255, 255, 255, 0.04)' },
  on: { borderColor: C.accent, backgroundColor: 'rgba(18, 200, 234, 0.2)' },
  choiceText: { color: C.text, fontSize: 16, fontWeight: '800' },
});
