import React, { memo, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, PanResponder, StyleSheet, View } from 'react-native';
import { AimGuide } from './AimGuide';
import { FRAME, PIECES, PIECE_R } from './art';
import { BoardArt, WHOLE } from './BoardArt';
import { flightOf, onScreen, type Fall } from './flight';
import { Lens } from './Lens';
import { nativeValue, Piece } from './Piece';
import { SIZE, STRIKER, kindOf } from './physics';
import { Striker } from './Striker';
import { REST_MS } from './tableFeed';
import { aimFrom, type AimStore } from './aim';
import type { Aim, CarromShot, PlayingShot, Spot, TableSnapshot } from './types';

const TURN_MS = 280;
/** When the board opens the queen comes first, then the rings around her. */
const dropDelay = ([x, y]: Spot) => Math.min(260, Math.round(Math.hypot(x - SIZE / 2, y - SIZE / 2)));

/** The shot on screen as animations of one clock. */
const useFlight = (playing: PlayingShot | null, unit: number, turned: boolean) => {
  const id = playing?.id || 0;
  // A new clock for every shot: the old one still stands at the end of its own.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const clock = useMemo(() => new Animated.Value(0), [id]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const flight = useMemo(() => (playing ? flightOf(playing.sim, clock, { unit, turned }) : null), [id, clock, unit, turned]);
  useEffect(() => {
    if (!playing) return undefined;
    // The feed's own time runs since the shot; what drawing the start took is caught up.
    const total = playing.sim.duration + REST_MS;
    const late = Math.max(0, Date.now() - playing.startedAt);
    const run = Animated.timing(clock, {
      toValue: total,
      duration: Math.max(total / 2, total - late),
      easing: Easing.linear,
      useNativeDriver: true,
      isInteraction: false,
    });
    run.start();
    return () => run.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, clock]);
  return flight;
};

/** A small ring where a piece went down. */
const PocketRing: React.FC<{ fall: Fall; unit: number }> = memo(({ fall, unit }) => {
  const size = PIECE_R * 2.6 * unit;
  const look = useMemo(() => ({ opacity: fall.opacity, transform: [{ scale: fall.scale }] }), [fall]);
  return (
    <Animated.View
      style={[
        styles.fall,
        { left: fall.x - size / 2, top: fall.y - size / 2, width: size, height: size, borderRadius: size / 2 },
        Number(fall.key) === STRIKER && { borderColor: PIECES.s.face },
        look,
      ]}
    />
  );
});
PocketRing.displayName = 'PocketRing';

export interface BoardProps {
  snapshot: Pick<TableSnapshot, 'pieces' | 'playing' | 'returning'>;
  /** Width with the frame. */
  size: number;
  /** Who has the striker, or null when nobody does. */
  seat: number | null;
  /** How many shots were played: after each one the striker is put down anew. */
  shots: number;
  /** Seen from the top: for the player who sits there. */
  turned: boolean;
  store: AimStore;
  /** This player may shoot now. */
  canAim: boolean;
  /** Pulling back shoots. Else a finger only points, and the aim stays. */
  pull: boolean;
  /** Pulling: the aim changed under this player's finger. */
  onAim: (aim: Aim | null) => void;
  /** Pointing: the finger is on this spot of the board. */
  onPoint: (spot: Spot) => void;
  onShoot: (shot: CarromShot) => void;
  still: boolean;
  /** The table in words, for screen readers. */
  label: string;
  children?: React.ReactNode;
}

/** The board: touch it where the striker should go, or (`pull`) drag away from there. */
export const Board: React.FC<BoardProps> = ({ snapshot, size, seat, shots, turned, store, canAim, pull, onAim, onPoint, onShoot, still, label, children }) => {
  const { pieces, playing, returning } = snapshot;
  const unit = size / WHOLE;
  const view = useMemo(() => ({ unit, turned }), [unit, turned]);
  const flight = useFlight(playing, unit, turned);

  // A piece that comes back is a new one on the screen, so it drops in again.
  const lives = useRef<Record<number, number>>({});
  useMemo(() => {
    returning.forEach((id) => {
      lives.current[id] = (lives.current[id] || 0) + 1;
    });
  }, [returning]);
  const opened = useRef(false);
  useEffect(() => {
    opened.current = true;
  }, []);

  // Turned to the other player, the pieces come up again on the other side.
  const showing = useMemo(
    () => nativeValue(opened.current && !still ? 0 : 1),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [turned],
  );
  useEffect(() => {
    // An iPhone puts newly connected values on the screen only after a native
    // value is set or started, so a new side or size always ends in one of the two.
    if (still) showing.setValue(1);
    else Animated.timing(showing, { toValue: 1, duration: TURN_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [showing, still, unit]);
  useEffect(() => {
    // The same after a shot that isn't played out: its pieces are new values too.
    if (still) showing.setValue(1);
  }, [showing, still, pieces]);

  const live = useRef({ canAim, seat, turned, unit, pull, onAim, onPoint, onShoot });
  live.current = { canAim, seat, turned, unit, pull, onAim, onPoint, onShoot };
  const held = useRef(false);
  const pulling = useRef(false); // how the finger on the board began
  const responder = useMemo(() => {
    let from = { x: 0, y: 0 }; // the board's own corner on the page
    const point = (x: number, y: number) => {
      const now = live.current;
      const spot: Spot = [x / now.unit - FRAME, y / now.unit - FRAME];
      now.onPoint(now.turned ? [SIZE - spot[0], SIZE - spot[1]] : spot);
    };
    const drop = () => {
      held.current = false;
      store.set({ held: false });
      if (pulling.current) live.current.onAim(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.canAim,
      onMoveShouldSetPanResponder: () => false,
      // An aim is not given up to a scrolling page or the swipe back.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: ({ nativeEvent }) => {
        held.current = true;
        pulling.current = live.current.pull;
        if (pulling.current) return;
        from = { x: nativeEvent.pageX - nativeEvent.locationX, y: nativeEvent.pageY - nativeEvent.locationY };
        store.set({ held: true });
        point(nativeEvent.locationX, nativeEvent.locationY);
      },
      onPanResponderMove: ({ nativeEvent }, move) => {
        const now = live.current;
        if (!held.current || !now.canAim || now.seat === null || move.numberActiveTouches > 1) return;
        if (!pulling.current) {
          point(nativeEvent.pageX - from.x, nativeEvent.pageY - from.y);
          return;
        }
        now.onAim(aimFrom({ dx: move.dx, dy: move.dy, width: SIZE * now.unit, turned: now.turned }));
      },
      onPanResponderRelease: () => {
        const { x, aim } = store.get();
        if (!pulling.current || !held.current || !live.current.canAim || !aim) {
          drop();
          return;
        }
        held.current = false;
        store.set({ aim: null });
        live.current.onShoot({ x, ...aim });
      },
      onPanResponderTerminate: drop,
    });
  }, [store]);

  // The turn is over or the game is paused: nothing stays drawn back.
  useEffect(() => {
    if (canAim) return;
    held.current = false;
    store.set({ held: false });
  }, [canAim, store]);

  const inner = SIZE * unit;
  return (
    <View style={[styles.board, { width: size, height: size }]} testID="carrom-board">
      <View accessible accessibilityRole="image" accessibilityLabel={label} testID="carrom-picture">
        <BoardArt size={size} />
      </View>
      <Animated.View pointerEvents="none" style={[styles.surface, { left: FRAME * unit, top: FRAME * unit, width: inner, height: inner, opacity: showing }]}>
        {flight?.falls.map((fall) => <PocketRing key={fall.key} fall={fall} unit={unit} />)}
        {pieces.map((spot, id) => {
          if (!spot) return null;
          const [x, y] = onScreen(spot[0], spot[1], view);
          return (
            <Piece
              key={`${id}.${lives.current[id] || 0}`}
              id={id}
              kind={kindOf(id)}
              x={x}
              y={y}
              unit={unit}
              motion={flight?.motions[id]}
              delay={opened.current ? 0 : dropDelay(spot)}
              // Pieces that a replay brings back lie there from the start.
              still={still || Boolean(playing)}
            />
          );
        })}
        {!playing && seat !== null && <AimGuide store={store} pieces={pieces} seat={seat} unit={unit} turned={turned} />}
        {seat !== null && (
          <Striker
            // A new one for every shot, and for every time a shot is shown again.
            key={playing?.replay ? `replay-${playing.id}` : shots}
            store={store}
            seat={seat}
            unit={unit}
            turned={turned}
            motion={flight?.motions[STRIKER]}
            still={still || Boolean(playing?.replay)}
          />
        )}
      </Animated.View>
      {!playing && seat !== null && canAim && <Lens store={store} pieces={pieces} seat={seat} unit={unit} turned={turned} />}
      {/* Fingers land here: anywhere on the board will do. */}
      <View
        style={StyleSheet.absoluteFill}
        testID="carrom-touch"
        accessible={false}
        importantForAccessibility="no"
        pointerEvents={canAim ? 'auto' : 'none'}
        {...responder.panHandlers}
      />
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  // Left stays left on a phone in Arabic or Urdu: the pieces are moved by translateX.
  board: { alignSelf: 'center', direction: 'ltr' },
  surface: { position: 'absolute' },
  fall: { position: 'absolute', borderWidth: 2.5, borderColor: '#FFFFFF' },
});
