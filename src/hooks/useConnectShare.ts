import { useSyncExternalStore } from 'react';
import { getShareState, subscribeShare, type ShareState } from '../lib/connectShare/engine';

/** Connect Share's live state (lib/connectShare/engine.ts) for React. */
export function useConnectShare(): ShareState {
  return useSyncExternalStore(subscribeShare, getShareState, getShareState);
}

export default useConnectShare;
