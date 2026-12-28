// The Google Play version plays nothing from other sites: no streams here.
type Original = typeof import('./ytStream');

export const isStreamEntry: Original['isStreamEntry'] = () => false;
export const streamOf: Original['streamOf'] = () => null;
export const canStream: Original['canStream'] = () => false;
export const wantStream: Original['wantStream'] = () => {};
export const streamBroke: Original['streamBroke'] = () => {};
export const useStreamChanges: Original['useStreamChanges'] = () => 0;
export const useStreamUri: Original['useStreamUri'] = () => undefined;
