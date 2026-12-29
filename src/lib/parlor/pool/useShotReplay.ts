// Plays the last shot out from its event, with its sounds. The state already
// holds where the balls end, so until the replay is over the table shows the old ones.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import { shotSound, touchSound, worthHearing } from '../../gameSounds/heard';
import type { ParlorAction, ParlorSound } from '../types';
import { physics } from './engine';
import { flightOf, LEAD_MS, SINK_MS } from './flight';
import type { View2D } from './geometry';

const QUIET = 45; // touches slower than this can't be heard
const SOUND_GAP_MS = 45; // a break is dozens of clicks at once; a few are enough
const MAX_SOUNDS = 40;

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
    const hear = ([name, volume]: [string, number], at: number) => setTimeout(() => sound.current(name, { volume }), LEAD_MS + at);
    const timers = [hear(shotSound('pool', shot.event.shot.power), 0)];
    worthHearing(sim.events, QUIET, SOUND_GAP_MS, MAX_SOUNDS).forEach((event) => timers.push(hear(touchSound('pool', event), event.t)));
    timers.push(setTimeout(() => setTold((now) => (now.shot === shot ? { ...now, shot: null } : now)), total));
    return () => {
      run.stop();
      timers.forEach(clearTimeout);
    };
  }, [shot, sim, clock]);

  // Without motion the shot is only heard.
  useEffect(() => {
    if (!still || news?.event.type !== 'shot') return;
    const [name, volume] = shotSound('pool', news.event.shot.power);
    sound.current(name, { volume });
    if (news.event.potted?.length) sound.current('pocket');
  }, [still, news]);

  return { shot, motions, news };
};
