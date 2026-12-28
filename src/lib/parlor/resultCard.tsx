import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Pair, type SheetContent } from '../chess/ChessSheet';
import { Confetti } from '../chess/resultCard';
import { C } from '../chess/theme';
import { Avatar, Btn } from '../chess/ui';
import { Hero } from './art';
import { seatName } from './seatParts';
import { words } from './shared';
import type { ParlorKey, ParlorState } from './types';

/** How the game ended, who stands where, and what to do next. */
export const parlorResult = ({
  game,
  state,
  names,
  me,
  rematch,
  busy,
  reduceMotion,
  onRematch,
  onNewGame,
  onShare,
  onClose,
}: {
  game: ParlorKey;
  state: ParlorState;
  names: string[];
  /** The one person here, or -1 when several share the phone. */
  me: number;
  rematch: { label: string; waiting?: boolean } | null;
  busy: boolean;
  reduceMotion: boolean;
  onRematch: () => void;
  onNewGame: () => void;
  onShare: (() => void) | null;
  onClose: () => void;
}): SheetContent => {
  const result = state.result!;
  const said = words.resultText({ game, result, names, me });
  const order = state.players.map((player) => player.seat).sort((a, b) => (result.scores[b] || 0) - (result.scores[a] || 0));
  const winners = result.winner === null ? result.winners || [] : [result.winner];
  return {
    id: 'result',
    title: said.title,
    text: said.text,
    onClose,
    behind: said.outcome === 'won' && !reduceMotion ? <Confetti /> : null,
    art: (
      <View style={styles.art}>
        <Hero game={game} size={84} />
      </View>
    ),
    body: (
      <View style={styles.list}>
        {order.map((seat) => (
          <View key={seat} style={[styles.row, winners.includes(seat) && styles.won]}>
            <Avatar player={state.players[seat]} size={30} />
            <Text style={styles.name} numberOfLines={1}>
              {seatName(names, seat, me)}
            </Text>
            <Text style={styles.points}>{game === 'pool' ? `${state.wins[seat]} won` : words.pointsText(game, result.scores[seat] || 0)}</Text>
          </View>
        ))}
      </View>
    ),
    actions: (
      <>
        {rematch && <Btn tone="main" label={rematch.label} onPress={onRematch} disabled={busy || rematch.waiting} testID={`${game}-rematch`} />}
        <Pair>
          <Btn label="See the table" onPress={onClose} testID={`${game}-look`} />
          {onShare ? <Btn label="Share win" onPress={onShare} testID={`${game}-share-win`} /> : <Btn label="New game" onPress={onNewGame} testID={`${game}-new`} />}
        </Pair>
      </>
    ),
  };
};

const styles = StyleSheet.create({
  art: { alignItems: 'center', marginBottom: 6 },
  list: { gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 12 },
  won: { backgroundColor: 'rgba(18, 200, 234, 0.14)' },
  name: { flex: 1, minWidth: 0, color: C.text, fontSize: 14.5, fontWeight: '800' },
  points: { color: C.accent2, fontSize: 14, fontWeight: '800' },
});
