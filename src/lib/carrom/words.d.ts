import type { CarromResult, CarromVariant, ShotOutcome } from './types';
/** What the table says, shared with the website; see scripts/sync-carrom.js. */
export const HOW_TO_PLAY: [string, string][];
export const VARIANT_NAMES: Record<CarromVariant, string>;
export const VARIANT_TEXT: Record<CarromVariant, string>;
export function dayText(at: number | string, now?: number): string;
export function outcomeText(options: {
  seat: number;
  outcome: ShotOutcome;
  variant: CarromVariant;
  names: string[];
  me?: number;
}): { text: string; tone: 'good' | 'bad' | 'plain' } | null;
export function resultText(options: { result: CarromResult | null; variant: CarromVariant; names: string[]; me?: number }): { title: string; text: string };
