// The hosting phone's walkie-talkie "server": the same events and rules as
// server/sockets/walkieSocket.js, for two devices with no internet. The voice
// page (lib/walkieEngineSource.ts) cannot tell the difference.
//   - one talker at a time, a turn ends by itself after FLOOR_MAX_MS
//   - words spoken before the other device is in are kept for it (early)
//   - a device that joins again gets fresh links on both sides

export const FLOOR_MAX_MS = 60000;
const EARLY_MAX_CHUNKS = 150; // 15 s
const EARLY_MAX_AGE_MS = 20000;
const MAX_AUDIO_CHARS = 12 * 1024;
const MAX_SIGNAL_CHARS = 16 * 1024;

export type RoomMember = 'host' | 'guest';

export type WalkieRoomOptions = {
  /** Delivers an event to one of the two devices. */
  send: (to: RoomMember, event: string, payload: any) => void;
  now?: () => number;
};

export function createWalkieRoom({ send, now = Date.now }: WalkieRoomOptions) {
  const members = new Map<RoomMember, string>(); // member -> profileId
  let holder: RoomMember | null = null;
  let holderSince = 0;
  let holderTimer: ReturnType<typeof setTimeout> | null = null;
  let early: { from: RoomMember; profileId: string; seq: number; data: string; at: number }[] = [];

  const others = (id: RoomMember) => [...members.keys()].filter((m) => m !== id);

  const setFloor = (next: RoomMember | null) => {
    if (holderTimer) clearTimeout(holderTimer);
    holderTimer = null;
    holder = next;
    if (next) {
      holderSince = now();
      holderTimer = setTimeout(() => {
        if (holder === next) setFloor(null);
      }, FLOOR_MAX_MS);
    }
    members.forEach((_, id) =>
      send(id, 'walkie:floor', {
        channel: 'nearby',
        holder,
        holderProfileId: holder ? members.get(holder) || null : null,
      }),
    );
  };

  // The timer pauses with the app off screen, so the limit is also checked
  // whenever something arrives.
  const expire = () => {
    if (holder && now() - holderSince >= FLOOR_MAX_MS) setFloor(null);
  };

  const leave = (id: RoomMember) => {
    if (!members.has(id)) return;
    const profileId = members.get(id);
    members.delete(id);
    early = early.filter((c) => c.from !== id);
    if (holder === id) setFloor(null);
    others(id).forEach((to) => send(to, 'walkie:peer-left', { channel: 'nearby', socketId: id, profileId }));
  };

  const join = (id: RoomMember, profileId: string, payload: any = {}) => {
    const rejoin = members.has(id);
    members.set(id, profileId);
    expire();
    send(id, 'walkie:joined', {
      channel: 'nearby',
      peerId: String(payload?.peerId || ''),
      selfId: id,
      members: others(id).map((m) => ({ socketId: m, profileId: members.get(m) })),
      holder,
      holderProfileId: holder ? members.get(holder) || null : null,
      iceServers: [], // no internet: only the phones' own addresses
      peerOnline: true,
    });
    if (early.length) {
      const fresh = early.filter((c) => c.from !== id && now() - c.at < EARLY_MAX_AGE_MS);
      fresh.forEach((c, index) =>
        send(id, 'walkie:audio', {
          from: c.from, profileId: c.profileId, seq: c.seq, data: c.data,
          backlog: true, last: index === fresh.length - 1,
        }),
      );
      early = early.filter((c) => c.from === id);
    }
    others(id).forEach((to) => {
      if (rejoin) send(to, 'walkie:peer-left', { channel: 'nearby', socketId: id, profileId });
      send(to, 'walkie:peer-joined', { channel: 'nearby', socketId: id, profileId });
    });
  };

  /** One event from a device, as the server would get it. */
  const handle = (id: RoomMember, profileId: string, event: string, payload: any) => {
    if (event === 'walkie:join') return join(id, profileId, payload);
    if (event === 'walkie:leave') return leave(id);
    if (!members.has(id)) return;
    expire();
    if (event === 'walkie:talk') {
      if (payload?.talking) {
        if (holder && holder !== id) {
          send(id, 'walkie:floor-denied', { channel: 'nearby', holder, holderProfileId: members.get(holder) || null });
          return;
        }
        setFloor(id);
      } else if (holder === id) {
        setFloor(null);
      }
    } else if (event === 'walkie:signal') {
      const to = payload?.to as RoomMember;
      if (to === id || !members.has(to)) return;
      if (JSON.stringify(payload?.data ?? null).length > MAX_SIGNAL_CHARS) return;
      send(to, 'walkie:signal', { from: id, profileId, data: payload.data });
    } else if (event === 'walkie:audio') {
      const data = payload?.data;
      if (holder !== id || typeof data !== 'string' || !data.length || data.length > MAX_AUDIO_CHARS) return;
      const targets: RoomMember[] = Array.isArray(payload?.to) ? payload.to : [];
      const chunk = { from: id, profileId, seq: Number(payload?.seq) || 0, data };
      if (payload?.early === true && !targets.length && !others(id).length) {
        early = early.filter((c) => now() - c.at < EARLY_MAX_AGE_MS);
        if (early.length < EARLY_MAX_CHUNKS) early.push({ ...chunk, at: now() });
        return;
      }
      targets.forEach((to) => {
        if (to !== id && members.has(to)) send(to, 'walkie:audio', chunk);
      });
    }
  };

  const close = () => {
    if (holderTimer) clearTimeout(holderTimer);
    holderTimer = null;
    members.clear();
    early = [];
    holder = null;
  };

  return { handle, leave, close, holder: () => holder, members: () => [...members.keys()] };
}
