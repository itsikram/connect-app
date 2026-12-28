import { useEffect, useSyncExternalStore } from 'react';
import type { LanHubStatus } from './hub';
import { lan } from './service';

/** Who is on this network, live. */
export const useLanStatus = (): LanHubStatus => useSyncExternalStore(lan.subscribe, lan.getStatus, lan.getStatus);

export { useViaLan } from './line';

/** The nearby list is open: this phone searches, and lets itself be seen. */
export const useLanBrowsing = (on: boolean) => {
  useEffect(() => {
    if (!on) return undefined;
    lan.setBrowsing(true);
    return () => lan.setBrowsing(false);
  }, [on]);
};
