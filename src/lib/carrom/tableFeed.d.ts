import type { CarromShot, CarromState, CarromTableData, Simulation, TableSnapshot } from './types';
/** Turns the host's states into what the table shows, shared with the website; see scripts/sync-carrom.js. */
export const REST_MS: number;
export const RETURN_MS: number;
export function soundsOf(events: Simulation['events']): Simulation['events'];
export function tableOf(state: CarromState): CarromTableData;
export interface TableFeed {
  push(state: CarromState | null | undefined): void;
  shootLocal(shot: CarromShot): boolean;
  /** False when the shot made after `shots` others isn't waiting for the host any more. */
  rejectLocal(shots?: number): boolean;
  /** The newest state there is, also when it still waits for a shot to end. */
  getLatest(): CarromState | null;
  replay(): boolean;
  skip(): void;
  snapshot(): TableSnapshot;
  dispose(): void;
  getState(): CarromState | null;
}
export function createTableFeed(options?: {
  onChange?: () => void;
  onEvent?: (kind: string, detail?: any) => void;
  now?: () => number;
  instant?: () => boolean;
}): TableFeed;
