/**
 * Ad blocker for the whole Android phone, the maker's own apps included.
 *
 * The work is native (android/.../adblock/AdBlockVpnService.kt): a VPN that
 * stays on the phone and only answers DNS lookups. This is the bridge to it.
 * Missing on iOS and in older APKs, where `adBlockSupported` is false.
 */
import { useCallback, useEffect, useState } from 'react';
import { AppState, DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

export type AdBlockStatus = {
  status: 'off' | 'starting' | 'on';
  /** Why it went off by itself. */
  problem: 'replaced' | 'permission' | 'failed' | null;
  /** Maker id, see data/phoneAdGuides.ts. */
  brand: string;
  /** "Redmi", "Samsung"... */
  brandLabel: string;
  phoneAds: boolean;
  otherAds: boolean;
  blockedToday: number;
  phoneBlockedToday: number;
  blockedTotal: number;
  listSize: number;
  /** When the oldest list in use was downloaded, 0 if one is missing. */
  listsUpdatedAt: number;
  updating: boolean;
  /** Private DNS server set on the phone; it goes around the blocker. */
  privateDns: string | null;
};

export type BlockedName = { name: string; phoneAd: boolean; count: number; at: number };
export type AdBlockLog = { recent: BlockedName[]; allowed: string[] };

type AdBlockNative = {
  getStatus: () => Promise<AdBlockStatus>;
  start: () => Promise<'on' | 'denied'>;
  stop: () => Promise<null>;
  setOptions: (phoneAds: boolean, otherAds: boolean) => Promise<AdBlockStatus>;
  getLog: () => Promise<AdBlockLog>;
  setAllowed: (name: string, allow: boolean) => Promise<AdBlockLog>;
  updateLists: () => Promise<boolean>;
  installedPackages: (names: string[]) => Promise<string[]>;
  openSettings: (page: string, packageName: string | null) => Promise<boolean>;
};

export const adBlock: AdBlockNative | undefined =
  Platform.OS === 'android' ? NativeModules.AdBlock : undefined;

export const adBlockSupported = Boolean(adBlock);

const REFRESH_MS = 3000;

/** Status, kept fresh while the screen is open (the counters have no event). */
export function useAdBlock(): [AdBlockStatus | null, (status: AdBlockStatus) => void] {
  const [status, setStatus] = useState<AdBlockStatus | null>(null);

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('adBlockStatus', setStatus);
    return () => subscription.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!adBlock) return undefined;
      let active = true;
      const refresh = () => {
        if (AppState.currentState === 'background') return;
        adBlock!
          .getStatus()
          .then(next => {
            if (active) setStatus(next);
          })
          .catch(() => {});
      };
      refresh();
      const timer = setInterval(refresh, REFRESH_MS);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }, []),
  );

  return [status, setStatus];
}
