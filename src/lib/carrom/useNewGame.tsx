import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SheetContent } from '../chess/ChessSheet';
import { Field, LevelPicker, PeoplePicker, type ColorChoice } from '../chess/pickers';
import { LEVEL_NAMES } from '../chess/theme';
import { Btn } from '../chess/ui';
import { useConnectSearch } from '../ludo/useConnectSearch';
import type { ConnectUser } from '../ludo/types';
import { ColorPicker, LEVEL_TEXT, VARIANTS, VariantPicker } from './pickers';
import type { CarromLevel, CarromMode, CarromVariant } from './types';

const LAST_KEY = 'carrom.lastSetup'; // what was picked last time
const DETAILS: Record<CarromMode, [string, string]> = {
  online: ['Play online', 'Invite a connect, wherever they are'],
  computer: ['Vs computer', 'Pick how well it aims'],
  local: ['Pass & play', 'Two players on this phone'],
};

/** What a new game needs to know: which rules, who to play, how strong, who has which pieces. */
export const useNewGame = ({
  mode,
  me,
  busy,
  offline,
  onStart,
  onClose,
}: {
  mode: CarromMode | null;
  me: string;
  busy: boolean;
  /** No connection to the Connect server. */
  offline: boolean;
  onStart: (setup: Record<string, any>) => void;
  onClose: () => void;
}): SheetContent | null => {
  const [variant, setVariant] = useState<CarromVariant>('classic');
  const [level, setLevel] = useState<CarromLevel>('medium');
  const [color, setColor] = useState<ColorChoice>('w');
  const [person, setPerson] = useState<ConnectUser | null>(null);
  const [name, setName] = useState('');
  const search = useConnectSearch(me, mode === 'online');

  useEffect(() => {
    AsyncStorage.getItem(LAST_KEY)
      .then((stored) => {
        const last = JSON.parse(stored || '{}') || {};
        if (VARIANTS.includes(last.variant)) setVariant(last.variant);
        if (last.level in LEVEL_NAMES) setLevel(last.level);
        if (['w', 'b', 'random'].includes(last.color)) setColor(last.color);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!mode) return;
    setPerson(null);
    setName('');
  }, [mode]);

  if (!mode) return null;
  const start = () => {
    AsyncStorage.setItem(LAST_KEY, JSON.stringify({ variant, level, color })).catch(() => {});
    const opponent =
      mode === 'computer'
        ? { kind: 'bot', level }
        : mode === 'local'
          ? { kind: 'local', name: name.trim() || 'Player 2' }
          : person
            ? { kind: 'invite', profileId: String(person._id), name: person.fullName, avatar: person.profilePic }
            : { kind: 'open' };
    onStart({ opponent, variant, color });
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
        {/* The level first: on a small phone the last part of the sheet is below the edge. */}
        {mode === 'computer' && <LevelPicker level={level} onChange={setLevel} game="carrom" texts={LEVEL_TEXT} />}
        <VariantPicker variant={variant} onChange={setVariant} />
        <ColorPicker variant={variant} color={color} onChange={setColor} />
        {mode === 'local' && (
          <Field value={name} onChangeText={setName} placeholder="Name of the second player" accessibilityLabel="Name of the second player" testID="carrom-second-name" />
        )}
        {mode === 'online' && <PeoplePicker search={search} picked={person?._id} onPick={setPerson} game="carrom" />}
      </>
    ),
    actions: (
      <Btn
        tone="main"
        testID="carrom-start"
        label={mode !== 'online' ? 'Start game' : person ? `Invite ${String(person.fullName || 'player').split(' ')[0]}` : 'Create a link to share'}
        busy={busy}
        disabled={mode === 'online' && offline}
        onPress={start}
      />
    ),
  };
};
