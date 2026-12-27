import type { CarromColor, CarromShot, CarromTableData, CarromVariant, ShotOutcome, Simulation } from './types';
/** The rules, shared with the server and the website; see scripts/sync-carrom.js. */
export const VARIANTS: CarromVariant[];
export const VALUES: { b: number; w: number; q: number };
export const POINTS_TO_WIN: number;
export const QUEEN: number;
export const QUEEN_BONUS: number;
export function newTable(variant: CarromVariant, colors?: CarromColor[]): CarromTableData;
export function copyTable(table: CarromTableData): CarromTableData;
export function leftOf(table: CarromTableData, color: CarromColor): number;
export function scoreOf(table: CarromTableData, seat: number): number;
export function playShot(
  before: CarromTableData,
  shot: CarromShot,
  options?: { record?: boolean },
): { error: string; table?: undefined; outcome?: undefined; sim?: undefined } | { error?: undefined; table: CarromTableData; outcome: ShotOutcome; sim: Simulation };
