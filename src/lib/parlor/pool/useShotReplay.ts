// Plays the last shot out from its event, with its sounds. The state already
// holds where the balls end, so until the replay is over the table shows the old ones.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import type { ParlorAction, ParlorSound } from '../types';
import { physics, type SimEvent } from './engine';
import { flightOf, LEAD_MS, SINK_MS } from './flight';
import type { View2D } from './geometry';

const SOUND_GAP_MS = 45;

const loudness = (event: SimEvent) => (event.type === 'cue' ? 0.35 + (event.speed / 7500) * 0.65 : Math.min(1, 0.12 + event.speed / 2600));

interface Told {
  seen: number | null;
  /** The shot being played out. */
  shot: { id: number; event: any } | null;
  /** The last shot or choice, for the line about it. */
  news: { id: number; event: any } | null;
}

export const useShotReplay = (action: ParlorAction | null | undefined, view: View2D, still: boolean, play: ParlorSound) => {
  // What had happened before the table was opened is not shown again.
  const [told, setTold] = useState<Told>({ seen: action?.id ?? null, shot: null, news: null });
  const id = action?.id ?? null;
  if (id !== told.seen) {
    const event = action?.type === 'move' ? action.event : null;
    const fresh = action?.type === 'start' || action?.type === 'restart';
    setTold({
      seen: id,
      shot: fresh ? null : event?.type === 'shot' ? (still ? null : { id: id!, event }) : told.shot,
      news: fresh ? null : event ? { id: id!, event } : told.news,
    });
  }
  const { shot, news } = told;
  // A new `play` must not start the replay over.
  const sound = useRef(play);
  sound.current = play;

  const sim = useMemo(() => (shot ? physics.simulate(shot.event.from, shot.event.shot) : null), [shot]);
  // A new clock for every shot: the old one still stands at the end of its own.
  const clock = useMemo(() => new Animated.Value(0), [shot]); // eslint-disable-line react-hooks/exhaustive-deps
  const { u, turned } = view;
  const motions = useMemo(() => (sim ? flightOf(sim, clock, { u, turned }) : null), [sim, clock, u, turned]);

  useEffect(() => {
    if (!shot || !sim) return undefined;
    const total = LEAD_MS + sim.duration + SINK_MS;
    const run = Animated.timing(clock, { toValue: total, duration: total, easing: Easing.linear, useNativeDriver: true, isInteraction: false });
    run.start();
    const last: Record<string, number> = {};
    const timers = sim.events
      .filter((event) => {
        // A break is dozens of clicks at once; a few are enough.
        if (event.t - (last[event.type] ?? -SOUND_GAP_MS) < SOUND_GAP_MS) return false;
        last[event.type] = event.t;
        return true;
      })
      .map((event) => setTimeout(() => sound.current(event.type, { volume: loudness(event) }), LEAD_MS + event.t));
    timers.push(setTimeout(() => setTold((now) => (now.shot === shot ? { ...now, shot: null } : now)), total));
    return () => {
      run.stop();
      timers.forEach(clearTimeout);
    };
  }, [shot, sim, clock]);

  // Without motion the shot is only heard.
  useEffect(() => {
    if (!still || news?.event.type !== 'shot') return;
    sound.current('cue');
    if (news.event.potted?.length) sound.current('pocket');
  }, [still, news]);

  return { shot, motions, news };
};
