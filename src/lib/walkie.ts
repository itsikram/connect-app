import { DeviceEventEmitter } from 'react-native';

// Opens the walkie-talkie (components/WalkieTalkie.tsx, mounted in App.tsx).
export const WALKIE_OPEN_EVENT = 'walkie:open';

export type WalkieOpenDetail = { peerId: string; peerName?: string; peerPic?: string };

export function openWalkieTalkie(detail: WalkieOpenDetail) {
  if (!detail?.peerId) return;
  DeviceEventEmitter.emit(WALKIE_OPEN_EVENT, {
    peerId: String(detail.peerId),
    peerName: detail.peerName || '',
    peerPic: detail.peerPic || '',
  });
}

// A walkie-talkie with no internet, between two phones on one Wi-Fi or hotspot
// (lib/walkieLan): this phone hosts it, or joins the one that does.
export const WALKIE_NEARBY_EVENT = 'walkie:nearby';

export type WalkieNearbyDetail = {
  me: { profileId: string; name: string; pic: string };
} & ({ role: 'host' } | { role: 'guest'; ip: string; port: number; hostName: string });

export function openNearbyWalkie(detail: WalkieNearbyDetail) {
  if (!detail?.me?.profileId) return;
  DeviceEventEmitter.emit(WALKIE_NEARBY_EVENT, detail);
}

// Socket events forwarded to the engine page (same list as the web engine's).
export const WALKIE_EVENTS = [
  'walkie:joined',
  'walkie:peer-joined',
  'walkie:peer-left',
  'walkie:signal',
  'walkie:floor',
  'walkie:floor-denied',
  'walkie:audio',
  'walkie:declined',
  'walkie:error',
  'walkie:auto-join',
  'walkie:auto-denied',
] as const;

export function linkLabel(link?: string) {
  switch (link) {
    case 'lan':
      return 'Local network';
    case 'internet':
      return 'Internet';
    case 'turn':
      return 'TURN relay';
    case 'relay':
      return 'Server relay';
    default:
      return 'Connecting…';
  }
}
