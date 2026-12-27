import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import { TAKEN_MS } from './boardFeed';
import type { BoardBurst } from './BoardFx';
import type { ChessColor } from './types';

const LAND_MS = 230; // when a sliding piece reaches its square

/** Sounds, bursts and shakes for what happens on the board, in step with the pieces. */
export const useBoardEffects = (play: (name: string) => void, reduceMotion: boolean) => {
  const [bursts, setBursts] = useState<BoardBurst[]>([]);
  const shake = useRef(new Animated.Value(0)).current;
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const nextId = useRef(0);
  const still = useRef(reduceMotion);
  still.current = reduceMotion;

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach((timer) => clearTimeout(timer));
  }, []);

  const later = useCallback((ms: number, fn: () => void) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      fn();
    }, ms);
    timers.current.add(timer);
  }, []);

  const burst = useCallback((kind: BoardBurst['kind'], square: string, color: ChessColor) => {
    if (still.current) return;
    nextId.current += 1;
    const next = { id: nextId.current, kind, square, color };
    setBursts((prev) => [...prev.slice(-4), next]);
  }, []);
  const onBurstDone = useCallback((id: number) => setBursts((prev) => prev.filter((one) => one.id !== id)), []);

  const jolt = useCallback(
    (ms: number) => {
      if (still.current) return;
      shake.setValue(0);
      Animated.timing(shake, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true }).start();
    },
    [shake],
  );

  /** One event of the board feed (see boardFeed.js). */
  const onMoveEvent = useCallback(
    (kind: string, detail: any) => {
      switch (kind) {
        case 'move':
        case 'castle':
          later(LAND_MS - 60, () => play(kind));
          break;
        case 'capture':
          later(LAND_MS - 60, () => play('capture'));
          later(LAND_MS, () => burst('capture', detail.square, detail.color === 'w' ? 'b' : 'w'));
          break;
        case 'promote':
          later(LAND_MS - 60, () => play('promote'));
          later(LAND_MS, () => burst('promote', detail.square, detail.color));
          break;
        case 'check':
          later(LAND_MS + 120, () => play('check'));
          break;
        case 'start':
        case 'undo':
        case 'offer':
          play(kind);
          break;
        default:
      }
    },
    [burst, later, play],
  );

  const onEnd = useCallback(
    (end: any, outcome?: string) => {
      if (end?.reason === 'checkmate') later(LAND_MS, () => jolt(620));
      later(LAND_MS + TAKEN_MS, () => play(outcome === 'won' ? 'win' : outcome === 'lost' ? 'lose' : 'draw'));
    },
    [jolt, later, play],
  );

  return { bursts, onBurstDone, shake, onMoveEvent, onEnd, later };
};
