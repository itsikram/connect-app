// The shared pool modules (see ../../../../scripts/sync-parlor.js), typed for the table.
import type { PoolView } from '../types';

export type Ball = [number, number] | null;
export interface Spot {
  x: number;
  y: number;
}
export interface Shot {
  dx: number;
  dy: number;
  power: number;
  top?: number;
  side?: number;
  x?: number;
  y?: number;
  call?: number;
}
export interface SimEvent {
  t: number;
  type: 'cue' | 'hit' | 'wall' | 'pocket';
  a: number;
  b: number | null;
  pocket: number | null;
  speed: number;
}
export interface Simulation {
  duration: number;
  tracks: Record<number, number[]>;
  events: SimEvent[];
}
export interface AimLine {
  x: number;
  y: number;
  ball: number | null;
  pocket: number | null;
  object: Spot | null;
  cue: Spot | null;
}

interface Physics {
  W: number;
  H: number;
  R: number;
  HEAD_X: number;
  POCKETS: { x: number; y: number; r: number }[];
  MOUTHS: [number, number][];
  CUSHIONS: { ax: number; ay: number; bx: number; by: number; nx: number; ny: number }[];
  kindOf: (id: number) => 'cue' | 'solid' | 'eight' | 'stripe';
  simulate: (balls: Ball[], shot: Shot) => Simulation;
  aimLine: (balls: Ball[], aim: { dx: number; dy: number; top?: number; x?: number; y?: number }) => AimLine;
  nearestPlace: (balls: Ball[], x: number, y: number, area: string) => Spot | null;
}

export const physics: Physics = require('../poolPhysics');
export const rules: { mayHit: (need: string, id: number) => boolean } = require('../pool');
export const bot: {
  thinkAhead: (table: PoolView, level: string, options?: { sliceMs?: number }) => { promise: Promise<any>; cancel: () => void };
} = require('../poolBot');
