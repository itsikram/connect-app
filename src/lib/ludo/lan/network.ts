import { NativeModules, Platform } from 'react-native';
import type { LanAddress } from './session';

/**
 * This phone's addresses on Wi-Fi or on its own hotspot, from the native side
 * Connect Share already has (android/.../nearby/NetworkInfo.kt and
 * modules/connect-nearby-share/ios/NetworkInfo.swift).
 */
export type LanNetwork = {
  type: 'wifi' | 'hotspot' | 'ethernet' | 'cellular' | 'none';
  ssid: string | null;
  hotspot: boolean;
  ips: LanAddress[];
};

type NearbyModule = { getNetwork(): Promise<string> };

const NO_NETWORK: LanNetwork = { type: 'none', ssid: null, hotspot: false, ips: [] };

const loadModule = (): NearbyModule | null => {
  if (Platform.OS === 'android') return (NativeModules.ConnectNearbyShare as NearbyModule) || null;
  if (Platform.OS !== 'ios') return null;
  try {
    const core = require('expo-modules-core') as typeof import('expo-modules-core');
    return core.requireOptionalNativeModule<NearbyModule>('ConnectNearbyShare');
  } catch {
    return null;
  }
};

let cached: NearbyModule | null | undefined;

export const lanNetwork = async (): Promise<LanNetwork> => {
  if (cached === undefined) cached = loadModule();
  if (!cached) return NO_NETWORK;
  try {
    const parsed = JSON.parse(await cached.getNetwork());
    const ips = (Array.isArray(parsed?.ips) ? parsed.ips : [])
      .filter((entry: any) => typeof entry?.ip === 'string')
      .map((entry: any) => ({ ip: entry.ip, prefix: Number(entry.prefix) || 24, hotspot: Boolean(entry.hotspot) }));
    return {
      type: parsed?.type || 'none',
      ssid: typeof parsed?.ssid === 'string' && parsed.ssid ? parsed.ssid : null,
      hotspot: Boolean(parsed?.hotspot),
      ips,
    };
  } catch {
    return NO_NETWORK;
  }
};

export const lanAddresses = async (): Promise<LanAddress[]> => (await lanNetwork()).ips;
