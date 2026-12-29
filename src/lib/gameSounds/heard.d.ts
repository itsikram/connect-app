/** A moment on the table: see heard.js. `count` is how many touches fell together. */
export interface Heard {
  t: number;
  type: string;
  speed: number;
  count: number;
}
export const VOICES: Record<'hit' | 'wall' | 'pocket', string[]>;
/** The finger or the cue, for a shot of `power` 1..1000: [name, volume]. */
export function shotSound(game: 'carrom' | 'pool', power: number): [string, number];
/** A touch or a fall: [name, volume]. */
export function touchSound(game: 'carrom' | 'pool', event: { type: string; speed: number; count?: number }): [string, number];
/** Of touches within `gap` ms only the loudest, and none slower than `quiet`. */
export function worthHearing<T extends { t: number; type: string; speed: number }>(events: T[], quiet: number, gap: number, most: number): (T & Heard)[];
