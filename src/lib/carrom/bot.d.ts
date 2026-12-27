import type { CarromLevel, CarromShot, CarromTableData } from './types';
/** The computer opponent, shared with the website; see scripts/sync-carrom.js. */
export function chooseShot(table: CarromTableData, level: CarromLevel, random?: () => number): CarromShot;
/** Works in slices of `sliceMs`; a cancelled one answers null. */
export function thinkAhead(
  table: CarromTableData,
  level: CarromLevel,
  options?: { random?: () => number; sliceMs?: number; now?: () => number },
): { promise: Promise<CarromShot | null>; cancel: () => void };
