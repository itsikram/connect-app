// Chor Police: four seats with their chits, and the police's guess.
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from '../chess/theme';
import { Avatar, Btn, Dots } from '../chess/ui';
import { Chit } from './art';
import { Pop, seatName } from './seatParts';
import { words } from './shared';
import type { PoliceView, TableProps } from './types';

const STRIP = 104; // the lines and the button under the seats

export const PoliceTable: React.FC<TableProps<PoliceView>> = ({ state, match, width, height, names, viewSeat, handSeat, actingSeat, ready, onMove, reduceMotion }) => {
  const [busy, setBusy] = useState(false);
  const wide = width > height * 1.2;
  const columns = wide ? 4 : 2;
  const rows = 4 / columns;
  const tileWidth = Math.floor((Math.min(width, 720) - (columns + 1) * 8) / columns);
  const tileHeight = Math.floor(Math.min(230, (height - STRIP - (rows + 1) * 8) / rows));
  const chit = Math.max(30, Math.min(96, tileWidth * 0.6, tileHeight - 78));
  const guessing = match.phase === 'guess';
  const myGuess = guessing && actingSeat === match.police && ready;
  const me = state.mySeats.length === 1 ? state.mySeat : -1;

  const send = async (move: Record<string, any>) => {
    if (busy) return;
    setBusy(true);
    await onMove(move);
    setBusy(false);
  };

  // A chit is drawn only when everybody may see it, or it is the one being looked at.
  const chitOf = (seat: number) => (!guessing || seat === match.police || seat === match.babu || seat === handSeat ? match.chits[seat] : null);

  const line = guessing
    ? myGuess
      ? 'Who is the chor? Tap a player.'
      : `${seatName(names, match.police, me)} ${match.police === me ? 'are' : 'is'} looking for the chor`
    : words.guessText(match.last, names, me);

  return (
    <View style={[styles.table, { width, height }]} testID="police-table">
      <View style={[styles.grid, { width: tileWidth * columns + (columns - 1) * 8 }]}>
        {[0, 1, 2, 3].map((step) => {
          const seat = (viewSeat + step) % 4;
          const player = state.players[seat];
          const role = chitOf(seat);
          const suspect = myGuess && seat !== match.police && seat !== match.babu;
          const gained = !guessing && match.last ? match.last.points[seat] : null;
          const name = seatName(names, seat, me);
          const label = `${name}. ${role ? words.ROLE_NAMES[role] : 'Chit hidden'}. ${match.totals[seat]} points.${suspect ? ' Tap to say they are the chor.' : ''}`;
          return (
            <Pressable
              key={seat}
              disabled={!suspect || busy}
              onPress={() => send({ type: 'guess', seat })}
              accessibilityRole={suspect ? 'button' : 'summary'}
              accessibilityLabel={label}
              testID={suspect ? `police-guess-${seat}` : `police-seat-${seat}`}
              style={({ pressed }) => [styles.tile, { width: tileWidth, height: tileHeight }, suspect && styles.suspect, pressed && { opacity: 0.8 }]}
            >
              <View style={styles.who}>
                <Avatar player={player} size={22} />
                <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                  {name}
                </Text>
              </View>
              <Pop on={`${match.round}-${role || 'folded'}`} still={reduceMotion}>
                <Chit role={role} size={chit} />
              </Pop>
              <Text style={styles.role} numberOfLines={1} maxFontSizeMultiplier={1.2} testID={`police-role-${seat}`}>
                {role ? words.ROLE_NAMES[role] : player.isOffline ? 'Away' : 'Hidden'}
              </Text>
              <Text style={styles.total} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                {match.totals[seat]}
                {gained === null ? '' : `  +${gained}`}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.strip}>
        <Text style={styles.round} testID="police-round">
          Round {match.round} of {match.rounds}
        </Text>
        <View style={styles.row}>
          <Text style={[styles.line, !guessing && (match.last?.correct ? styles.right : styles.wrong)]} numberOfLines={2} accessibilityLiveRegion="polite" testID="police-line">
            {line}
          </Text>
          {guessing && !myGuess && !state.paused && <Dots still={reduceMotion} />}
        </View>
        {match.phase === 'reveal' && state.mySeat >= 0 && (
          <Btn small tone="main" label="Next round" disabled={!ready || busy} onPress={() => send({ type: 'next' })} testID="police-next" />
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  table: { alignItems: 'center', justifyContent: 'center', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: 18, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.raised, overflow: 'hidden' },
  suspect: { borderColor: C.gold, backgroundColor: '#2A2A25' },
  who: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 6 },
  name: { flexShrink: 1, color: C.text, fontSize: 13.5, fontWeight: '800' },
  role: { color: C.accent2, fontSize: 13, fontWeight: '800' },
  total: { color: C.muted, fontSize: 12.5, fontWeight: '700' },
  strip: { height: STRIP - 8, alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  round: { color: C.muted, fontSize: 12.5, fontWeight: '700' },
  line: { flexShrink: 1, color: C.text, fontSize: 15.5, fontWeight: '800', textAlign: 'center' },
  right: { color: C.success },
  wrong: { color: C.gold },
});
