// The 8 ball table: drag on the cloth to aim, pull the cue down to shoot.
// It never scrolls; on a tall screen the table is drawn upright.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { C } from '../chess/theme';
import { AimLayer, Strike } from './pool/AimLayer';
import { createAimSender, createAimStore, NO_AIM, useAim, type Aim, type AimStore } from './pool/aimStore';
import { TableArt } from './pool/art';
import { Balls, CueBall } from './pool/Balls';
import { LEAST_POWER, Nudge, PowerBar, SpinButton, SpinPanel } from './pool/Controls';
import { physics, type Ball } from './pool/engine';
import { CARD_H, fit, pocketName, SIDE_W, STATUS_H, toScreen, toTable, turnAim, wholeAim, type View2D } from './pool/geometry';
import { PlayerCard } from './pool/PlayerCard';
import { useComputerShot } from './pool/useComputerShot';
import { useShotReplay } from './pool/useShotReplay';
import { newsText } from './pool/words';
import { seatName } from './seatParts';
import type { PoolView, TableProps } from './types';

const SAY_MS = 2600;
/** A finger this near the cue ball in hand moves the ball instead of aiming. */
const GRAB = 26;

/** The straight way to the first ball that may be hit: where a turn's aim starts. */
const firstAim = (match: PoolView, x: number, y: number) => {
  let best: { far: number; aim: { dx: number; dy: number } } | null = null;
  match.balls.forEach((spot, id) => {
    if (!id || !spot) return;
    const need = match.need[match.turn];
    if (need === 'any' ? id === 8 : physics.kindOf(id) !== need) return;
    // At the break: the ball at the head of the rack.
    const far = match.phase === 'break' ? spot[0] : Math.hypot(spot[0] - x, spot[1] - y);
    const aim = wholeAim(spot[0] - x, spot[1] - y);
    if (aim && (!best || far < best.far)) best = { far, aim };
  });
  return (best as { aim: { dx: number; dy: number } } | null)?.aim || { dx: 10000, dy: 0 };
};

/** A new turn's cue: aimed, not pulled, the cue ball where it lies or may go. */
const startAim = (match: PoolView): Aim => {
  const lies = match.balls[0];
  const place = match.inHand ? physics.nearestPlace(match.balls, lies ? lies[0] : physics.HEAD_X, lies ? lies[1] : physics.H / 2, match.inHand) : null;
  const x = place?.x ?? lies?.[0] ?? physics.HEAD_X;
  const y = place?.y ?? lies?.[1] ?? physics.H / 2;
  return { ...NO_AIM, ...firstAim(match, x, y), x: place ? place.x : null, y: place ? place.y : null };
};

/** Pockets to name for the 8, or the one the other player has named. */
const Pockets = ({ store, view, choose, play }: { store: AimStore; view: View2D; choose: boolean; play: TableProps['play'] }) => {
  const { call } = useAim(store);
  const size = Math.max(32, 120 * view.u);
  return (
    <>
      {physics.MOUTHS.map((mouth, pocket) => {
        if (!choose && call !== pocket) return null;
        const [x, y] = toScreen(mouth[0], mouth[1], view);
        return (
          <Pressable
            key={pocket}
            testID={`pool-pocket-${pocket}`}
            disabled={!choose}
            onPress={() => {
              play('click');
              store.set({ call: pocket });
            }}
            style={[styles.pocket, call === pocket && styles.called, { left: x - size / 2, top: y - size / 2, width: size, height: size, borderRadius: size / 2 }]}
            accessibilityRole="button"
            accessibilityLabel={`${pocketName(pocket, view)}${call === pocket ? ', chosen for the 8' : ''}`}
            accessibilityState={{ selected: call === pocket, disabled: !choose }}
          >
            {call === pocket && (
              <Text style={styles.eight} allowFontScaling={false}>
                8
              </Text>
            )}
          </Pressable>
        );
      })}
    </>
  );
};

export const PoolTable: React.FC<TableProps<PoolView>> = ({
  state,
  match,
  width,
  height,
  names,
  actingSeat,
  ready,
  onMove,
  play,
  reduceMotion,
  botSeat,
  botLevel,
  sendAim,
  onAim,
}) => {
  const [store] = useState(createAimStore);
  const [spinning, setSpinning] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const layout = fit(width, height);
  const { u, turned } = layout.view;
  const view = useMemo(() => ({ u, turned }), [u, turned]);
  const { shot, motions, news } = useShotReplay(state.lastAction, view, reduceMotion, play);

  const over = match.phase === 'over' || state.status === 'ended';
  const mine = !shot && !over && actingSeat !== null && actingSeat === match.turn;
  const canShoot = mine && ready && !busy && match.phase !== 'choose';
  const me = state.mySeats.length === 1 ? state.mySeat : -1;

  const sent = useRef<number | null>(null);
  const seqRef = useRef(match.seq);
  seqRef.current = match.seq;
  /** One move for each state of the table, however many times it is asked for. */
  const send = useCallback(
    async (move: Record<string, any>) => {
      const seq = seqRef.current;
      if (sent.current === seq) return null;
      sent.current = seq;
      setBusy(true);
      const result = await onMove(move);
      setBusy(false);
      if (!result?.ok) sent.current = null;
      return result;
    },
    [onMove],
  );

  const live = useRef({ match, mine, canShoot, view });
  live.current = { match, mine, canShoot, view };

  const shoot = useCallback(async () => {
    const { match: now, canShoot: may } = live.current;
    const aim = store.get();
    if (!may || (!aim.dx && !aim.dy) || aim.power < LEAST_POWER) {
      store.set({ power: 0 });
      return;
    }
    if (now.mustCall && aim.call === null) {
      store.set({ power: 0 });
      play('error');
      setSaid({ text: 'Tap a pocket for the 8 first', bad: true });
      return;
    }
    const move: Record<string, any> = { type: 'shot', dx: aim.dx, dy: aim.dy, power: aim.power, top: aim.top, side: aim.side };
    if (now.inHand && aim.x !== null) Object.assign(move, { x: aim.x, y: aim.y });
    if (now.mustCall) move.call = aim.call;
    setSpinning(false);
    const result = await send(move);
    if (result && !result.ok) store.set({ power: 0 });
  }, [store, send, play]);

  // The other player's aim, kept for when the replay here is over.
  const theirs = useRef<{ seq: number; seat: number; aim: Record<string, any> } | null>(null);
  const showTheirs = useCallback(() => {
    const heard = theirs.current;
    const { match: now, mine: isMine } = live.current;
    if (!heard || isMine || heard.seq !== now.seq || heard.seat !== now.turn) return;
    const { dx, dy, power = 0, top = 0, side = 0, x = null, y = null, call = null } = heard.aim;
    store.set({ dx, dy, power, top, side, x, y, call });
  }, [store]);
  useEffect(
    () =>
      onAim((heard) => {
        theirs.current = heard;
        if (!shot) showTheirs();
      }),
    [onAim, showTheirs, shot],
  );

  useLayoutEffect(() => {
    // A restarted game counts from the start again.
    if (sent.current !== match.seq) sent.current = null;
    if (shot) return;
    setSpinning(false);
    store.set(mine && match.phase !== 'choose' ? startAim(match) : NO_AIM);
    showTheirs();
    // A new turn or a new state of the table, not every push of the same one.
  }, [match.seq, mine, shot]); // eslint-disable-line react-hooks/exhaustive-deps

  const watched = canShoot && state.players[1 - match.turn]?.kind === 'human' && state.mySeats.length === 1;
  useEffect(() => (watched ? createAimSender(store, sendAim) : undefined), [watched, store, sendAim]);

  useComputerShot({ match, level: botLevel, active: botSeat !== null && botSeat === match.turn && !shot && !over && ready, store, send });

  const called = useCallback(
    (seat: number) => ({ name: seatName(names, seat, me), you: seat === me }),
    [names, me],
  );

  // The line about the last shot, once its balls have stopped.
  const saidFor = useRef<number | null>(null);
  useEffect(() => {
    if (shot || !news || saidFor.current === news.id) return;
    saidFor.current = news.id;
    const line = newsText(news.event, called, match.inHand);
    if (news.event.foul) play('foul');
    else if (news.event.group) play('group');
    setSaid(line.text ? line : null);
    const whose = over ? '' : match.turn === me ? 'Your turn.' : `${called(match.turn).name} plays.`;
    AccessibilityInfo.announceForAccessibility?.([line.text && `${line.text}.`, whose].filter(Boolean).join(' '));
  }, [shot, news, called, match.inHand, match.turn, me, over, play]);
  useEffect(() => {
    if (!said) return undefined;
    const timer = setTimeout(() => setSaid(null), SAY_MS);
    return () => clearTimeout(timer);
  }, [said]);

  // ------------------------------------------------------------- the finger
  const finger = useRef<{ x: number; y: number; ball: boolean } | null>(null);
  const touch = (e: GestureResponderEvent) => {
    const held = finger.current;
    const { match: now, canShoot: may, view: at } = live.current;
    if (!held || !may) return;
    const [x, y] = toTable(e.nativeEvent.pageX - held.x, e.nativeEvent.pageY - held.y, at);
    const aim = store.get();
    if (held.ball && now.inHand) {
      const place = physics.nearestPlace(now.balls, x, y, now.inHand);
      if (place) store.set(place);
      return;
    }
    const fromX = aim.x ?? now.balls[0]?.[0];
    const fromY = aim.y ?? now.balls[0]?.[1];
    if (fromX === undefined || fromY === undefined) return;
    // On top of the cue ball there is no direction to read.
    if (Math.hypot(x - fromX, y - fromY) < physics.R * 2) return;
    const next = wholeAim(x - fromX, y - fromY);
    if (next) store.set(next);
  };
  const grab = (e: GestureResponderEvent) => {
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    const aim = store.get();
    let ball = false;
    if (match.inHand && aim.x !== null && aim.y !== null) {
      const [bx, by] = toScreen(aim.x, aim.y, view);
      ball = Math.hypot(locationX - bx, locationY - by) <= Math.max(GRAB, physics.R * 3 * u);
    }
    finger.current = { x: pageX - locationX, y: pageY - locationY, ball };
    touch(e);
  };

  const letGo = () => {
    if (finger.current?.ball && live.current.canShoot) play('place');
    finger.current = null;
  };

  const step = (name: string) => {
    const aim = store.get();
    const now = live.current.match;
    if (!live.current.canShoot) return;
    if (name === 'increment' || name === 'decrement') {
      const next = turnAim(aim.dx, aim.dy, name === 'increment' ? 2 : -2);
      if (next) store.set(next);
      return;
    }
    const way: Record<string, [number, number]> = { left: [-40, 0], right: [40, 0], up: [0, -40], down: [0, 40] };
    if (!now.inHand || aim.x === null || aim.y === null || !way[name]) return;
    // The screen's left is not the table's when the table stands upright.
    const [sx, sy] = toScreen(aim.x, aim.y, view);
    const [x, y] = toTable(sx + way[name][0] * u, sy + way[name][1] * u, view);
    const place = physics.nearestPlace(now.balls, x, y, now.inHand);
    if (place) store.set(place);
  };

  // -------------------------------------------------------------- the words
  const balls: Ball[] = shot ? shot.event.from : match.balls;
  const turn = shot ? shot.event.seat : match.turn;
  const groups = shot && shot.event.group ? [null, null] : match.groups;
  const downOf = (seat: number) =>
    groups[seat]
      ? balls
          .map((spot, id) => (!spot && id && physics.kindOf(id) === groups[seat] ? id : 0))
          .filter(Boolean)
          .join(',')
      : '';
  const myName = state.mySeats.length > 1 ? `${names[turn]}’s turn` : turn === me ? 'Your turn' : '';
  let status = '';
  if (!shot && !over) {
    if (match.phase === 'choose') status = mine ? 'Weak break. Your choice.' : `${called(match.turn).name} is choosing`;
    else if (mine) {
      if (match.mustCall) status = `${myName}: tap a pocket for the 8`;
      else if (match.inHand) status = `${myName}: drag the cue ball${match.inHand === 'head' ? ' behind the line' : ''}`;
      else status = `${myName}: drag to aim`;
    } else if (botSeat !== null || state.players[match.turn]?.kind === 'bot') status = 'Computer is playing';
    else status = `${called(match.turn).name} is aiming`;
  }
  const left = (kind: string) => balls.filter((spot, id) => spot && id && physics.kindOf(id) === kind).length;
  const label = `Pool table. ${status}. ${left('solid')} solids and ${left('stripe')} stripes on the table.`;

  const card = (seat: number) => (
    <PlayerCard
      seat={seat}
      name={seatName(names, seat, me)}
      group={groups[seat]}
      down={downOf(seat)}
      active={!over && turn === seat}
      away={Boolean(state.players[seat]?.isOffline)}
    />
  );
  const statusLine = (
    <View style={[styles.status, layout.wide && styles.statusWide]}>
      <Text style={styles.statusText} numberOfLines={layout.wide ? 2 : 1} testID="pool-status" maxFontSizeMultiplier={1.2}>
        {status}
      </Text>
    </View>
  );
  const columnH = Math.max(90, Math.min(300, layout.tableH));

  return (
    <View style={[styles.room, { width, height }]} testID="pool-table">
      <View style={styles.top}>
        {card(0)}
        {layout.wide && statusLine}
        {card(1)}
      </View>
      {!layout.wide && statusLine}
      <View style={styles.middle}>
        <View style={styles.side}>
          <PowerBar store={store} height={columnH} enabled={canShoot} onShoot={shoot} />
        </View>
        <View style={{ width: layout.tableW, height: layout.tableH, direction: 'ltr' }} testID="pool-felt">
          <View accessible accessibilityRole="image" accessibilityLabel={label} testID="pool-picture">
            <TableArt u={u} turned={turned} />
          </View>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Balls balls={balls} view={view} motions={motions} flight={shot?.id ?? 0} cue={Boolean(shot)} />
            {!shot && <CueBall store={store} lies={match.balls[0]} view={view} />}
          </View>
          {shot ? (
            <Strike key={shot.id} from={shot.event.from} shot={shot.event.shot} view={view} />
          ) : (
            !over && match.phase !== 'choose' && <AimLayer store={store} balls={match.balls} need={match.need[match.turn]} view={view} mine={mine} />
          )}
          <View
            style={StyleSheet.absoluteFill}
            testID="pool-touch"
            pointerEvents={canShoot ? 'auto' : 'none'}
            accessible={canShoot}
            accessibilityRole="adjustable"
            accessibilityLabel={match.inHand ? 'Aim, and place the cue ball' : 'Aim'}
            accessibilityActions={
              match.inHand
                ? [{ name: 'increment' }, { name: 'decrement' }, ...['left', 'right', 'up', 'down'].map((name) => ({ name, label: `Move the cue ball ${name}` }))]
                : [{ name: 'increment' }, { name: 'decrement' }]
            }
            onAccessibilityAction={({ nativeEvent }) => step(nativeEvent.actionName)}
            onStartShouldSetResponder={() => live.current.canShoot}
            onResponderTerminationRequest={() => false}
            onResponderGrant={grab}
            onResponderMove={touch}
            onResponderRelease={letGo}
          />
          {!shot && match.mustCall && !over && <Pockets store={store} view={view} choose={canShoot} play={play} />}
          {said && (
            <View style={styles.saying} pointerEvents="none">
              <View style={[styles.said, said.bad && styles.saidBad]} testID="pool-said">
                <Text style={styles.saidText} maxFontSizeMultiplier={1.2}>
                  {said.text}
                </Text>
              </View>
            </View>
          )}
        </View>
        <View style={[styles.side, { height: columnH }]}>
          <SpinButton store={store} enabled={canShoot} onPress={() => setSpinning(true)} />
          <Nudge store={store} way={-1} enabled={canShoot} />
          <Nudge store={store} way={1} enabled={canShoot} />
        </View>
      </View>
      {spinning && canShoot && <SpinPanel store={store} onClose={() => setSpinning(false)} />}
      {mine && match.phase === 'choose' && (
        <View style={styles.over} testID="pool-choose">
          <View style={styles.choose}>
            <Text style={styles.chooseTitle}>Weak break</Text>
            {(
              [
                ['play', 'Play these balls'],
                ['rebreak', 'Rack and break'],
              ] as const
            ).map(([choice, text]) => (
              <Pressable
                key={choice}
                testID={`pool-choose-${choice}`}
                disabled={!ready || busy}
                style={[styles.chooseButton, choice === 'play' && styles.chooseMain]}
                onPress={() => send({ type: 'choose', choice })}
                accessibilityRole="button"
              >
                <Text style={[styles.chooseText, choice === 'play' && styles.chooseMainText]}>{text}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  room: { overflow: 'hidden', alignItems: 'center' },
  top: { alignSelf: 'stretch', height: CARD_H, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8 },
  status: { alignSelf: 'stretch', height: STATUS_H, justifyContent: 'center', paddingHorizontal: 8 },
  statusWide: { flex: 1, height: CARD_H, paddingHorizontal: 0 },
  statusText: { color: C.text, fontSize: 13.5, fontWeight: '700', textAlign: 'center' },
  middle: { flex: 1, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  side: { width: SIDE_W, alignItems: 'center', justifyContent: 'center', gap: 8 },
  pocket: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(255, 212, 94, 0.55)' },
  called: { borderColor: C.gold, borderWidth: 3, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  eight: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  saying: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 8 },
  said: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 16, borderWidth: 1, borderColor: C.line2, backgroundColor: 'rgba(10, 17, 28, 0.9)' },
  saidBad: { borderColor: C.danger },
  saidText: { color: C.text, fontSize: 14, fontWeight: '800', textAlign: 'center' },
  over: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  choose: { gap: 8, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: C.line2, backgroundColor: 'rgba(18, 28, 43, 0.96)', minWidth: 220 },
  chooseTitle: { color: C.text, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  chooseButton: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: C.line2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  chooseMain: { backgroundColor: C.accent, borderColor: C.accent },
  chooseText: { color: C.text, fontSize: 14.5, fontWeight: '800' },
  chooseMainText: { color: '#04131A' },
});
