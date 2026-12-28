import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useConnectSearch } from '../ludo/useConnectSearch';
import type { ConnectUser } from '../ludo/types';
import type { SheetContent } from './ChessSheet';
import { ColorPicker, Field, LevelPicker, PeoplePicker, type ColorChoice } from './pickers';
import { LEVEL_NAMES } from './theme';
import { Btn } from './ui';
import type { ChessLevel, ChessMode } from './types';

const LAST_KEY = 'chess.lastSetup'; // the level and colour picked last time
const DETAILS: Record<ChessMode, [string, string]> = {
  online: ['Play online', 'Invite a connect, wherever they are'],
  computer: ['Vs computer', 'Pick how strong it plays'],
  local: ['Pass & play', 'Two players on this phone'],
};

/** What a new game needs to know: who to play, how strong, which colour. */
export const useNewGame = ({
  mode,
  me,
  busy,
  offline,
  onStart,
  onClose,
}: {
  mode: ChessMode | null;
  me: string;
  busy: boolean;
  /** No connection to the Connect server. */
  offline: boolean;
  onStart: (setup: Record<string, any>) => void;
  onClose: () => void;
}): SheetContent | null => {
  const [level, setLevel] = useState<ChessLevel>('medium');
  const [color, setColor] = useState<ColorChoice>('w');
  const [person, setPerson] = useState<ConnectUser | null>(null);
  const [name, setName] = useState('');
  const search = useConnectSearch(me, mode === 'online');

  useEffect(() => {
    AsyncStorage.getItem(LAST_KEY)
      .then((stored) => {
        const last = JSON.parse(stored || '{}') || {};
        if (last.level in LEVEL_NAMES) setLevel(last.level);
        if (['w', 'b', 'random'].includes(last.color)) setColor(last.color);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!mode) return;
    setPerson(null);
    setName('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  if (!mode) return null;
  const start = () => {
    AsyncStorage.setItem(LAST_KEY, JSON.stringify({ level, color })).catch(() => {});
    const opponent =
      mode === 'computer'
        ? { kind: 'bot', level }
        : mode === 'local'
          ? { kind: 'local', name: name.trim() || 'Player 2' }
          : person
            ? { kind: 'invite', profileId: String(person._id) }
            : { kind: 'open' };
    onStart({ opponent, color });
  };
  const [title, detail] = DETAILS[mode];
  const text = mode === 'online' && offline ? 'This needs the internet. Without it, choose Nearby, Vs computer or Pass & play.' : detail;
  return {
    id: 'new-game',
    kind: 'sheet',
    title,
    text,
    onClose,
    body: (
      <>
        <ColorPicker color={color} onChange={setColor} />
        {mode === 'computer' && <LevelPicker level={level} onChange={setLevel} />}
        {mode === 'local' && (
          <Field value={name} onChangeText={setName} placeholder="Name of the second player" accessibilityLabel="Name of the second player" testID="chess-second-name" />
        )}
        {mode === 'online' && <PeoplePicker search={search} picked={person?._id} onPick={setPerson} />}
      </>
    ),
    actions: (
      <Btn
        tone="main"
        testID="chess-start"
        label={mode !== 'online' ? 'Start game' : person ? `Invite ${String(person.fullName || 'player').split(' ')[0]}` : 'Create a link to share'}
        busy={busy}
        disabled={mode === 'online' && offline}
        onPress={start}
      />
    ),
  };
};
