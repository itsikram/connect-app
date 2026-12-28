// The walkie-talkie between two linked phones without the server. The normal
// screens and invites are used: one of the two phones (the lower profile id)
// runs the room the way the server does (lib/walkieLan/room.ts).
//
//   {k:'w', ev, p}     an event for the room on the other phone
//   {k:'we', ev, p}    an event of that room for the other phone's page
//   {k:'wi', do, ...}  'invite' | 'cancel' | 'decline'
import { createWalkieRoom } from '../walkieLan/room';
import type { LanPerson } from './hub';

const INVITE_REPEAT_MS = 15000;

export interface LanWalkieOptions {
  me: () => LanPerson;
  person: (profileId: string) => LanPerson | undefined;
  viaLan: (profileId: string) => boolean;
  send: (profileId: string, message: object) => Promise<boolean>;
  deliver: (event: string, payload: any) => void;
  autoJoin: { get: (peer: string) => boolean | undefined; set: (peer: string, on: boolean) => void };
  now?: () => number;
}

type Room = { room: ReturnType<typeof createWalkieRoom>; in: Set<'host' | 'guest'> };

export const createLanWalkie = ({ me, person, viaLan, send, deliver, autoJoin, now = Date.now }: LanWalkieOptions) => {
  const rooms = new Map<string, Room>(); // the rooms this phone runs
  const left = new Set<string>(); // I closed this session myself: it does not pull me back
  const inviting = new Map<string, number>();
  const theirsIn = new Set<string>(); // the other person is in their walkie-talkie with me
  let open = ''; // who my page is with

  const hosts = (peer: string) => me().profileId < peer;
  const roomWith = (peer: string): Room => {
    let entry = rooms.get(peer);
    if (!entry) {
      entry = {
        in: new Set(),
        room: createWalkieRoom({
          now,
          send: (to, event, payload) => {
            if (to === 'host') deliver(event, payload);
            else void send(peer, { k: 'we', ev: event, p: payload });
          },
        }),
      };
      rooms.set(peer, entry);
    }
    return entry;
  };
  const toRoom = (peer: string, who: 'host' | 'guest', event: string, payload: any) => {
    const entry = roomWith(peer);
    if (event === 'walkie:join') entry.in.add(who);
    entry.room.handle(who, who === 'host' ? me().profileId : peer, event, payload);
    if (event === 'walkie:leave') {
      entry.in.delete(who);
      if (!entry.in.size) {
        entry.room.close();
        rooms.delete(peer);
      }
    }
  };
  const mine = (peer: string, event: string, payload: any) => {
    if (hosts(peer)) toRoom(peer, 'host', event, payload);
    else void send(peer, { k: 'w', ev: event, p: payload });
  };

  const leave = (idle: boolean) => {
    const peer = open;
    open = '';
    if (!peer) return;
    if (!idle) left.add(peer);
    mine(peer, 'walkie:leave', { idle });
    void send(peer, { k: 'wi', do: 'cancel' });
    if (!theirsIn.has(peer)) left.delete(peer); // the session is over
  };

  const handle = (event: string, data: any): boolean => {
    if (event === 'walkie:join') {
      const peer = String(data?.peerId || '');
      if (!viaLan(peer)) {
        leave(false);
        return false;
      }
      const auto = data?.auto === true;
      if (auto) {
        const reason = !autoJoin.get(peer) ? 'off' : !theirsIn.has(peer) ? 'ended' : left.has(peer) ? 'left' : '';
        if (reason) {
          deliver('walkie:auto-denied', { peerId: peer, reason });
          return true;
        }
      } else {
        left.delete(peer);
        if (autoJoin.get(peer) === undefined) autoJoin.set(peer, true);
      }
      if (open && open !== peer) leave(false);
      open = peer;
      mine(peer, event, data);
      if (!theirsIn.has(peer) && now() - (inviting.get(peer) ?? -INVITE_REPEAT_MS) >= INVITE_REPEAT_MS) {
        inviting.set(peer, now());
        void send(peer, { k: 'wi', do: 'invite' });
      } else void send(peer, { k: 'wi', do: 'here' });
      return true;
    }
    if (event === 'walkie:decline') {
      const peer = String(data?.to || '');
      if (!viaLan(peer)) return false;
      void send(peer, { k: 'wi', do: 'decline' });
      return true;
    }
    if (event === 'walkie:auto-join') {
      const peer = String(data?.peerId || '');
      if (!peer || !viaLan(peer)) return false;
      autoJoin.set(peer, data?.on === true);
      deliver('walkie:auto-join', { peerId: peer, on: data?.on === true });
      return true;
    }
    if (!open) return false;
    if (event === 'walkie:leave') leave(data?.idle === true);
    else mine(open, event, data);
    return true;
  };

  const receive = (peer: string, message: any) => {
    const event = typeof message.ev === 'string' && message.ev.startsWith('walkie:') ? message.ev : '';
    if (message.k === 'w' && event && hosts(peer)) {
      if (event !== 'walkie:join' && !rooms.has(peer)) return;
      // The page is told who it talks with, not what the other phone claims.
      toRoom(peer, 'guest', event, event === 'walkie:join' ? { ...message.p, peerId: me().profileId } : message.p);
    } else if (message.k === 'we' && event && !hosts(peer)) {
      if (open === peer) deliver(event, message.p);
    } else if (message.k === 'wi') {
      if (message.do === 'invite' || message.do === 'here') {
        theirsIn.add(peer);
        if (message.do === 'invite' && open !== peer) {
          const who = person(peer);
          deliver('walkie:invite', {
            channel: 'nearby',
            from: peer,
            fromName: who?.name || 'Someone',
            fromProfilePic: who?.pic || '',
            autoJoin: autoJoin.get(peer) === true && !left.has(peer),
          });
        }
      } else if (message.do === 'cancel') {
        theirsIn.delete(peer);
        left.delete(peer);
        inviting.delete(peer);
        if (open !== peer) deliver('walkie:invite-cancel', { channel: 'nearby', from: peer });
      } else if (message.do === 'decline') deliver('walkie:declined', { from: peer });
    }
  };

  return {
    handle,
    receive,
    /** The phones found or lost each other. */
    link(peer: string, linked: boolean) {
      if (!linked) {
        theirsIn.delete(peer);
        const entry = rooms.get(peer);
        if (entry) {
          entry.room.handle('guest', peer, 'walkie:leave', {});
          entry.in.delete('guest');
        } else if (open === peer) {
          deliver('walkie:floor', { channel: 'nearby', holder: null, holderProfileId: null });
          deliver('walkie:peer-left', { channel: 'nearby', socketId: 'host', profileId: peer });
        }
      }
    },
    isOpen: (peer?: string) => (peer ? open === peer : Boolean(open)),
    stop: () => {
      rooms.forEach((entry) => entry.room.close());
      rooms.clear();
      open = '';
    },
  };
};
export type LanWalkie = ReturnType<typeof createLanWalkie>;
