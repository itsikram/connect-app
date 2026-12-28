import { ipsFromRoomCode, neighbourIps, roomCodeFor, type LanAddress } from '../ludo/lan/session';
import { lanAddresses } from '../ludo/lan/network';
import { WALKIE_LAN_APP, WALKIE_LAN_PORT } from './link';
import { walkieLanNative, type WalkieLanNative } from './native';

export type NearbyHost = { ip: string; port: number; name: string; profileId: string; busy: boolean };

type Deps = { native?: WalkieLanNative; addresses?: () => Promise<LanAddress[]> };

const probe = async (native: WalkieLanNative, ips: string[], port: number): Promise<NearbyHost[]> => {
  const answers = await native.scan(ips, port, JSON.stringify({ t: 'hello', app: WALKIE_LAN_APP, v: 1 }), 600);
  const found: NearbyHost[] = [];
  answers.forEach(({ ip, reply }) => {
    try {
      const m = JSON.parse(reply);
      if (m?.t !== 'room' || m.app !== WALKIE_LAN_APP) return;
      found.push({
        ip,
        port,
        name: String(m.name || '').slice(0, 80) || 'Someone nearby',
        profileId: String(m.pid || '').slice(0, 64),
        busy: m.busy === true,
      });
    } catch {
      /* not one of ours */
    }
  });
  return found;
};

/** Walkie-talkies hosted on this Wi-Fi or hotspot (two or three seconds). */
export const findNearbyHosts = async ({ native = walkieLanNative, addresses = lanAddresses }: Deps = {}) => {
  const own = await addresses().catch(() => [] as LanAddress[]);
  return { onNetwork: own.length > 0, hosts: await probe(native, neighbourIps(own), WALKIE_LAN_PORT) };
};

/** The host behind a typed room number ("23", "23:53351" or a full address). */
export const findByRoomNumber = async (typed: string, { native = walkieLanNative, addresses = lanAddresses }: Deps = {}) => {
  const own = await addresses().catch(() => [] as LanAddress[]);
  const [ipPart, portPart] = String(typed || '').trim().split(':');
  const port = Number(portPart);
  const found = await probe(
    native,
    ipsFromRoomCode(ipPart, own),
    Number.isInteger(port) && port > 1023 && port < 65536 ? port : WALKIE_LAN_PORT,
  );
  return found[0] || null;
};

/** This phone's room number, to read out when the search finds nothing. */
export const myRoomNumber = async (port: number, addresses: () => Promise<LanAddress[]> = lanAddresses) => {
  const own = await addresses().catch(() => [] as LanAddress[]);
  const address = own.find((a) => a.hotspot) || own[0];
  const code = roomCodeFor(address);
  if (!code) return null;
  return port === WALKIE_LAN_PORT ? code : `${code}:${port}`;
};
