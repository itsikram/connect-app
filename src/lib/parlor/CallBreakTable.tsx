// Call Break: you at the bottom, the next player to your right, the trick in the middle.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from '../chess/theme';
import { Btn } from '../chess/ui';
import { CardBack, CardFace, SuitIcon } from './art';
import { SeatBadge, seatName } from './seatParts';
import { cards, words } from './shared';
import type { CallBreakView, TableProps, TrickCard } from './types';

const INFO = 40; // your own seat's line, over your hand
const TRICK_STAYS_MS = 1100;
/** Where a seat sits from the bottom one, as a direction. */
const PLACES = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
  { x: -1, y: 0 },
];

/** A card of the trick, flying in from its player and later off to the winner. */
const Played: React.FC<{ card: number; from: number; to: number | null; width: number; dx: number; dy: number; still: boolean }> = ({
  card,
  from,
  to,
  width,
  dx,
  dy,
  still,
}) => {
  const move = useRef(new Animated.Value(still ? 1 : 0)).current;
  const gone = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!still) Animated.timing(move, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [move, still]);
  useEffect(() => {
    if (to === null || still) return;
    Animated.timing(gone, { toValue: 1, duration: 320, delay: TRICK_STAYS_MS - 360, easing: Easing.in(Easing.quad), useNativeDriver: true }).start();
  }, [to, gone, still]);
  const place = PLACES[from];
  const end = PLACES[to ?? from];
  return (
    <Animated.View
      style={[
        styles.played,
        {
          opacity: gone.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          transform: [
            { translateX: move.interpolate({ inputRange: [0, 1], outputRange: [place.x * dx * 3, place.x * dx] }) },
            { translateY: move.interpolate({ inputRange: [0, 1], outputRange: [place.y * dy * 3, place.y * dy] }) },
            { translateX: gone.interpolate({ inputRange: [0, 1], outputRange: [0, (end.x - place.x) * dx * 1.6] }) },
            { translateY: gone.interpolate({ inputRange: [0, 1], outputRange: [0, (end.y - place.y) * dy * 1.6] }) },
          ],
        },
      ]}
      testID={`callbreak-trick-${card}`}
    >
      <CardFace card={card} width={width} />
    </Animated.View>
  );
};

export const CallBreakTable: React.FC<TableProps<CallBreakView>> = ({ state, match, width, height, names, viewSeat, handSeat, actingSeat, ready, onMove, reduceMotion }) => {
  const [busy, setBusy] = useState(false);
  const me = state.mySeats.length === 1 ? state.mySeat : -1;

  // ------------------------------------------------------------ sizes
  const wide = Math.min(width, 760);
  const twoRows = wide < 520 && height >= 440;
  const cardWidth = Math.floor(
    Math.max(28, Math.min(twoRows ? (wide - 16) / 7 - 2 : 62, (height * (twoRows ? 0.3 : 0.28)) / 1.42 / (twoRows ? 1.6 : 1))),
  );
  const cardHeight = cardWidth * 1.42;
  const handHeight = Math.ceil((twoRows ? cardHeight * 1.6 : cardHeight) + 8);
  const middle = Math.max(100, height - handHeight - INFO);
  const trickWidth = Math.floor(Math.max(26, Math.min(58, (middle - 56) / 3.6, wide / 7)));
  const dx = trickWidth * 1.2;
  const dy = trickWidth * 0.75;
  // On a narrow phone the played cards would lie on the side seats: there the seats sit just above them.
  const sideWidth = wide * 0.36;
  const lift = wide / 2 - dx - trickWidth / 2 < sideWidth + 10 ? trickWidth * 0.71 + 18 : 0;
  const sideTop = { maxWidth: sideWidth, marginTop: -20 - (middle >= 2 * (70 + lift) ? lift : 0) };

  // ------------------------------------------------------------ the trick
  // A finished trick stays for a moment, then goes to whoever took it.
  const [kept, setKept] = useState<{ cards: TrickCard[]; winner: number } | null>(null);
  const seenRef = useRef(match.seq);
  useEffect(() => {
    if (seenRef.current === match.seq) return undefined;
    seenRef.current = match.seq;
    if (match.trick.cards.length || !match.lastTrick || state.lastAction?.event?.trickWon === undefined) {
      setKept(null);
      return undefined;
    }
    setKept(match.lastTrick);
    const timer = setTimeout(() => setKept(null), TRICK_STAYS_MS);
    return () => clearTimeout(timer);
  }, [match.seq, match.trick.cards.length, match.lastTrick, state.lastAction]);
  const shown = kept ? kept.cards : match.trick.cards;

  const send = async (move: Record<string, any>) => {
    if (busy) return;
    setBusy(true);
    await onMove(move);
    setBusy(false);
  };

  const bidding = match.phase === 'bid';
  const myTurn = ready && actingSeat !== null && actingSeat === match.turn && handSeat === actingSeat;
  const hand = handSeat === null ? null : match.hands[handSeat];
  const owner = handSeat ?? viewSeat;

  const seatLine = (seat: number) =>
    match.bids[seat] === null
      ? `${match.turn === seat ? 'Bidding' : 'No bid yet'} · ${words.scoreText(match.totals[seat])}`
      : `${match.tricks[seat]} of ${match.bids[seat]} · ${words.scoreText(match.totals[seat])}`;
  const badge = (seat: number) => (
    <SeatBadge
      player={state.players[seat]}
      name={seatName(names, seat, me)}
      line={seatLine(seat)}
      active={state.status === 'playing' && !state.paused && match.turn === seat}
      size={26}
      testID={`callbreak-seat-${seat}`}
    />
  );
  const at = (step: number) => (viewSeat + step) % 4;

  const perRow = twoRows ? Math.ceil((hand || []).length / 2) : (hand || []).length;
  const rows = hand ? (twoRows && hand.length > 7 ? [hand.slice(0, perRow), hand.slice(perRow)] : [hand]) : [];
  const count = match.counts[owner];
  const backs = cards.handLayout(count, wide - 16, cardWidth * 0.8, -cardWidth * 0.3);

  return (
    <View style={[styles.table, { width, height }]} testID="callbreak-table">
      <View style={[styles.middle, { height: middle, width: wide }]}>
        <View style={styles.top}>{badge(at(2))}</View>
        <View style={[styles.side, styles.left, sideTop]}>{badge(at(3))}</View>
        <View style={[styles.side, styles.right, sideTop]}>{badge(at(1))}</View>
        <View style={styles.trick} pointerEvents="none">
          {shown.map(({ seat, card }) => (
            <Played key={`${match.round}-${card}`} card={card} from={(seat - viewSeat + 4) % 4} to={kept ? (kept.winner - viewSeat + 4) % 4 : null} width={trickWidth} dx={dx} dy={dy} still={reduceMotion} />
          ))}
        </View>
        {bidding && myTurn && (
          <View style={styles.panel} testID="callbreak-bid-panel">
            <Text style={styles.panelTitle}>How many tricks will you take?</Text>
            <View style={styles.bids}>
              {Array.from({ length: 13 }, (_, i) => i + 1).map((bid) => (
                <Pressable
                  key={bid}
                  onPress={() => send({ type: 'bid', bid })}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Bid ${bid}`}
                  testID={`callbreak-bid-${bid}`}
                  style={({ pressed }) => [styles.bid, pressed && { opacity: 0.7 }]}
                >
                  <Text style={styles.bidText} maxFontSizeMultiplier={1.2}>
                    {bid}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
        {(match.phase === 'roundEnd' || (match.phase === 'over' && !kept)) && (
          <View style={styles.panel} testID="callbreak-scores">
            <Text style={styles.panelTitle}>Round {match.round} scores</Text>
            {[0, 1, 2, 3].map((step) => {
              const seat = at(step);
              const scored = match.history[match.history.length - 1]?.[seat] ?? 0;
              return (
                <View key={seat} style={styles.scoreRow}>
                  <Text style={[styles.scoreText, styles.scoreName]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                    {seatName(names, seat, me)}
                  </Text>
                  <Text style={[styles.scoreText, { color: scored < 0 ? C.danger : C.success }]} maxFontSizeMultiplier={1.2}>
                    {scored > 0 ? '+' : ''}
                    {words.scoreText(scored)}
                  </Text>
                  <Text style={[styles.scoreText, styles.scoreTotal]} maxFontSizeMultiplier={1.2}>
                    {words.scoreText(match.totals[seat])}
                  </Text>
                </View>
              );
            })}
            {match.phase === 'roundEnd' && state.mySeat >= 0 && (
              <Btn small tone="main" label="Next round" disabled={!ready || busy} onPress={() => send({ type: 'next' })} testID="callbreak-next" />
            )}
          </View>
        )}
      </View>

      <View style={[styles.info, { width: wide }]}>
        {badge(owner)}
        <View style={styles.trump}>
          <SuitIcon suit={0} size={14} color={C.text} />
          <Text style={styles.turn} numberOfLines={1} testID="callbreak-line" accessibilityLiveRegion="polite">
            {myTurn ? (bidding ? 'Your bid' : 'Your turn') : `Round ${match.round} of ${match.rounds}`}
          </Text>
        </View>
      </View>

      <View style={{ width: wide, height: handHeight }}>
        {hand ? (
          rows.map((row, line) => {
            const layout = cards.handLayout(row.length, wide - 16, cardWidth, 3);
            return (
              <View key={line} style={[styles.row, { top: 4 + line * cardHeight * 0.6, height: cardHeight }]}>
                {row.map((card, i) => {
                  const allowed = match.phase === 'play' && myTurn && match.legal.includes(card);
                  const dim = match.phase === 'play' && myTurn && !allowed;
                  return (
                    <Pressable
                      key={card}
                      onPress={() => send({ type: 'card', card })}
                      disabled={!allowed || busy}
                      accessibilityRole="button"
                      accessibilityLabel={cards.cardName(card)}
                      accessibilityState={{ disabled: !allowed }}
                      testID={`callbreak-card-${card}`}
                      style={({ pressed }) => [styles.card, { left: 8 + layout.left[i], top: allowed && !twoRows ? -4 : 0 }, pressed && { transform: [{ translateY: -6 }] }]}
                    >
                      <CardFace card={card} width={cardWidth} dim={dim} />
                    </Pressable>
                  );
                })}
              </View>
            );
          })
        ) : (
          <View style={styles.backs} accessible accessibilityLabel={`${count} cards, face down`} testID="callbreak-backs">
            {backs.left.map((left, i) => (
              <View key={i} style={[styles.card, { left: 8 + left, top: 4 }]}>
                <CardBack width={cardWidth * 0.8} />
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  table: { alignItems: 'center', overflow: 'hidden' },
  middle: { alignItems: 'center', justifyContent: 'center' },
  top: { position: 'absolute', top: 2, alignSelf: 'center', maxWidth: 200 },
  side: { position: 'absolute', top: '50%' },
  left: { left: 6 },
  right: { right: 6 },
  trick: { position: 'absolute', left: 0, right: 0, top: 24, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  played: { position: 'absolute' },
  panel: {
    position: 'absolute',
    bottom: 2,
    width: '94%',
    maxWidth: 340,
    alignItems: 'center',
    gap: 4,
    padding: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.line2,
    backgroundColor: C.raised2,
  },
  panelTitle: { color: C.text, fontSize: 14, fontWeight: '800' },
  bids: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4 },
  bid: { width: 40, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line2, backgroundColor: 'rgba(18, 200, 234, 0.16)' },
  bidText: { color: C.text, fontSize: 15, fontWeight: '800' },
  scoreRow: { flexDirection: 'row', alignSelf: 'stretch', paddingHorizontal: 6 },
  scoreText: { color: C.text, fontSize: 13, fontWeight: '700', width: 62, textAlign: 'right' },
  scoreName: { flex: 1, textAlign: 'left' },
  scoreTotal: { color: C.accent2 },
  info: { height: INFO, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, gap: 8 },
  trump: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  turn: { color: C.accent2, fontSize: 13.5, fontWeight: '800', flexShrink: 1 },
  row: { position: 'absolute', left: 0, right: 0 },
  card: { position: 'absolute' },
  backs: { flex: 1 },
});
