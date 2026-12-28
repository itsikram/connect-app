// Calls between two linked phones without the server. Each phone keeps its own
// record of the call; the events the call screens get, and the rules, are the
// ones of server/sockets/callingSocket.js.
//
// Between the phones: {k:'call', do, ch, audio?, reason?, status?}
//   do: 'ring' | 'status' | 'answer' | 'reject' | 'cancel' | 'end'
import type { LanPerson } from './hub';
import type { LanMessage } from './store';

const RING_MS = 60000;
const CROSSED_RING_DELAY_MS = 400;
const LOST_MS = 20000; // the phones lost each other for this long: the call is over
const FINISHED_MS = 10 * 60 * 1000;

interface Call {
  ch: string;
  peer: string;
  mine: boolean; // I called
  audio: boolean;
  accepted: boolean;
  crossed?: boolean;
  acceptedAt: number;
  createdAt: number;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface LanCallOptions {
  me: () => LanPerson;
  person: (profileId: string) => LanPerson | undefined;
  viaLan: (profileId: string) => boolean;
  send: (profileId: string, message: object) => Promise<boolean>;
  deliver: (event: string, payload: any) => void;
  /** The line the call leaves in the chat, on both phones. */
  log: (peer: string, message: LanMessage) => void;
  now?: () => number;
}

const typeOf = (audio: boolean) => (audio ? 'audio' : 'video');
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');

/** Channels are named after the two people, so nobody can use somebody else's. */
export const isChannelOf = (ch: string, one: string, other: string) =>
  ch.length <= 200 && (ch === `${one}-${other}` || ch === `${other}-${one}` || ch.startsWith(`${one}-${other}-`) || ch.startsWith(`${other}-${one}-`));

export const createLanCalls = ({ me, person, viaLan, send, deliver, log, now = Date.now }: LanCallOptions) => {
  const calls = new Map<string, Call>();
  const finished = new Map<string, number>();
  const lost = new Map<string, ReturnType<typeof setTimeout>>();

  const forget = (call: Call) => {
    if (call.timer) clearTimeout(call.timer);
    call.timer = null;
    calls.delete(call.ch);
    finished.set(call.ch, now());
    finished.forEach((at, ch) => now() - at > FINISHED_MS && finished.delete(ch));
  };
  const find = (ch: string, peer: string) => {
    if (ch) {
      const call = calls.get(ch);
      return call?.peer === peer ? call : undefined;
    }
    return [...calls.values()].filter((call) => call.peer === peer).sort((a, b) => b.createdAt - a.createdAt)[0];
  };
  const tell = (peer: string, message: object) => send(peer, { k: 'call', ...message });

  const leaveInChat = (call: Call, event: 'missed' | 'ended') => {
    const seconds = call.accepted ? Math.round((now() - call.acceptedAt) / 1000) : 0;
    const caller = call.mine ? me().profileId : call.peer;
    log(call.peer, {
      _id: `lan-call-${call.ch}`,
      tempId: `lan-call-${call.ch}`,
      senderId: caller,
      receiverId: call.mine ? call.peer : me().profileId,
      message: event === 'missed' ? `Missed ${typeOf(call.audio)} call` : `${call.audio ? 'Audio' : 'Video'} call ended`,
      messageType: 'call',
      callType: typeOf(call.audio),
      callEvent: event,
      ...(seconds > 0 ? { duration: seconds } : {}),
      timestamp: new Date(now()).toISOString(),
      reacts: [],
      isSeen: false,
    });
  };

  const newCall = (ch: string, peer: string, audio: boolean, mine: boolean): Call => {
    const call: Call = { ch, peer, mine, audio, accepted: false, acceptedAt: 0, createdAt: now(), timer: null };
    calls.set(ch, call);
    return call;
  };
  const ringHere = (call: Call, crossed = false) => {
    const who = person(call.peer);
    deliver(`incoming-${typeOf(call.audio)}-call`, {
      from: call.peer,
      channelName: call.ch,
      isAudio: call.audio,
      callerName: who?.name || 'Someone',
      callerProfilePic: who?.pic || '',
      lan: true,
      ...(crossed ? { crossed: true } : {}),
    });
  };
  const cancelledHere = (call: Call, reason?: string) =>
    deliver(`${typeOf(call.audio)}-call-cancelled`, {
      to: me().profileId,
      connectId: call.peer,
      channelName: call.ch,
      ...(reason ? { reason } : {}),
    });

  /** My call to them closes, theirs to me rings instead: we were calling each other. */
  const joinTheirs = (mine: { ch: string; audio: boolean }, theirs: Call) => {
    theirs.crossed = true;
    finished.set(mine.ch, now());
    deliver(`${typeOf(mine.audio)}-call-cancelled`, { to: me().profileId, connectId: theirs.peer, channelName: mine.ch, reason: 'crossed' });
    setTimeout(() => {
      if (calls.get(theirs.ch) === theirs && !theirs.accepted) ringHere(theirs, theirs.audio === mine.audio);
    }, CROSSED_RING_DELAY_MS);
  };

  const start = async (peer: string, ch: string, audio: boolean) => {
    const refuse = (reason: string) =>
      deliver(`${typeOf(audio)}-call-rejected`, { to: peer, connectId: peer, channelName: ch, reason });
    const theirs = [...calls.values()].find((call) => call.peer === peer && !call.mine && !call.accepted);
    if (theirs) return joinTheirs({ ch, audio }, theirs);
    [...calls.values()].filter((call) => call.peer === peer && !call.accepted).forEach((call) => {
      forget(call); // my earlier call to them: this one takes its place
      void tell(peer, { do: 'cancel', ch: call.ch });
    });
    const call = newCall(ch, peer, audio, true);
    call.timer = setTimeout(() => {
      if (calls.get(ch) !== call || call.accepted) return;
      forget(call);
      deliver('call-not-accepted', { to: peer, channelName: ch, isAudio: audio });
      void tell(peer, { do: 'cancel', ch, reason: 'timeout' });
      leaveInChat(call, 'missed');
    }, RING_MS);
    const sent = await tell(peer, { do: 'ring', ch, audio });
    if (!sent && calls.get(ch) === call) {
      forget(call);
      refuse('failed');
    }
    return undefined;
  };

  const answer = (peer: string, ch: string, audioHint: boolean) => {
    const call = find(ch, peer);
    if (!call || call.mine) {
      if (ch && (finished.has(ch) || !call)) {
        deliver(`${typeOf(audioHint)}-call-cancelled`, { to: me().profileId, connectId: peer, channelName: ch, reason: 'ended' });
      }
      return;
    }
    call.accepted = true;
    call.acceptedAt = call.acceptedAt || now();
    const who = person(peer);
    void tell(peer, { do: 'answer', ch: call.ch });
    deliver('call-accepted', {
      channelName: call.ch,
      isAudio: call.audio,
      callerName: who?.name,
      callerProfilePic: who?.pic,
      callerId: peer,
    });
  };

  const close = (peer: string, ch: string, how: 'reject' | 'cancel' | 'end', reason?: string) => {
    const call = find(ch, peer);
    if (!call) return;
    if (how === 'reject') {
      if (call.accepted || call.mine) return;
      if (call.crossed && reason === 'busy') return;
      forget(call);
      void tell(peer, { do: 'reject', ch: call.ch, reason: reason === 'busy' ? 'busy' : 'declined' });
      leaveInChat(call, 'missed');
      return;
    }
    forget(call);
    void tell(peer, { do: call.accepted ? 'end' : 'cancel', ch: call.ch });
    leaveInChat(call, call.accepted ? 'ended' : 'missed');
  };

  /** What the call screens send. True when it is a call between linked phones. */
  const handle = (event: string, data: any): boolean => {
    const peer = String(data?.to || '');
    const ch = text(data?.channelName, 200);
    if (!peer) return false;
    if (event === 'audio-call' || event === 'video-call') {
      if (!viaLan(peer) || !isChannelOf(ch, me().profileId, peer)) return false;
      void start(peer, ch, event === 'audio-call');
      return true;
    }
    const known = ch ? calls.has(ch) || finished.has(ch) : Boolean(find('', peer));
    if (!known) return false;
    const audio = event.startsWith('audio') || data?.isAudio === true;
    if (event === 'answer-call') answer(peer, ch, audio);
    else if (event.endsWith('-call-reject')) close(peer, ch, 'reject', data?.reason);
    else if (event.endsWith('-call-cancel')) close(peer, ch, 'cancel');
    else if (event.endsWith('-call-end')) close(peer, ch, 'end');
    else if (event === 'update-call-status' || event === 'call-status-update') {
      const call = find(ch, peer);
      if (call) void tell(peer, { do: 'status', ch: call.ch, status: text(data?.status, 64) });
    } else return false;
    return true;
  };

  /** What the other phone sends. */
  const receive = (peer: string, message: any) => {
    const ch = text(message?.ch, 200);
    if (!isChannelOf(ch, me().profileId, peer)) return;
    if (message.do === 'ring') {
      if (calls.has(ch) || finished.has(ch)) return;
      const audio = message.audio === true;
      const mine = [...calls.values()].find((call) => call.peer === peer && call.mine && !call.accepted);
      if (mine) {
        // Both called at the same moment. Both phones pick the same call.
        if (me().profileId < peer) return;
        forget(mine);
        joinTheirs({ ch: mine.ch, audio: mine.audio }, newCall(ch, peer, audio, false));
        return;
      }
      if ([...calls.values()].some((call) => call.peer !== peer)) {
        void tell(peer, { do: 'reject', ch, reason: 'busy' });
        finished.set(ch, now());
        leaveInChat({ ch, peer, mine: false, audio, accepted: false, acceptedAt: 0, createdAt: now(), timer: null }, 'missed');
        return;
      }
      ringHere(newCall(ch, peer, audio, false));
      return;
    }
    const call = find(ch, peer);
    if (message.do === 'status') {
      if (call) deliver('updated-call-status', { from: peer, status: text(message.status, 64), channelName: ch });
      return;
    }
    if (!call) return;
    const type = typeOf(call.audio);
    if (message.do === 'answer') {
      if (!call.mine) return;
      if (call.timer) clearTimeout(call.timer);
      call.timer = null;
      call.accepted = true;
      call.acceptedAt = call.acceptedAt || now();
      const who = person(peer);
      deliver('call-accepted', { channelName: ch, isAudio: call.audio, callerName: who?.name, callerProfilePic: who?.pic, callerId: peer });
    } else if (message.do === 'reject') {
      if (!call.mine || call.accepted) return;
      forget(call);
      deliver(`${type}-call-rejected`, { to: me().profileId, connectId: peer, channelName: ch, reason: message.reason === 'busy' ? 'busy' : 'declined' });
      leaveInChat(call, 'missed');
    } else if (message.do === 'cancel') {
      if (call.mine || call.accepted) return;
      forget(call);
      cancelledHere(call, message.reason === 'timeout' ? 'timeout' : undefined);
      leaveInChat(call, 'missed');
    } else if (message.do === 'end') {
      forget(call);
      deliver(`${type}-call-ended`, { from: peer, channelName: ch });
      leaveInChat(call, call.accepted ? 'ended' : 'missed');
    }
  };

  const link = (peer: string, linked: boolean) => {
    const waiting = lost.get(peer);
    if (waiting) clearTimeout(waiting);
    lost.delete(peer);
    if (linked || ![...calls.values()].some((call) => call.peer === peer)) return;
    lost.set(
      peer,
      setTimeout(() => {
        lost.delete(peer);
        [...calls.values()].filter((call) => call.peer === peer).forEach((call) => {
          forget(call);
          if (call.accepted) deliver(`${typeOf(call.audio)}-call-ended`, { from: peer, channelName: call.ch });
          else if (call.mine) deliver('call-not-accepted', { to: peer, channelName: call.ch, isAudio: call.audio });
          else cancelledHere(call);
          leaveInChat(call, call.accepted ? 'ended' : 'missed');
        });
      }, LOST_MS),
    );
  };

  return {
    handle,
    receive,
    link,
    /** This call runs between the two phones, without the server. */
    peerOf: (ch: string) => calls.get(ch)?.peer,
    isLanCall: (ch: string) => calls.has(ch),
    active: () => calls.size > 0,
    stop: () => {
      calls.forEach((call) => call.timer && clearTimeout(call.timer));
      calls.clear();
      lost.forEach((timer) => clearTimeout(timer));
      lost.clear();
    },
  };
};
export type LanCalls = ReturnType<typeof createLanCalls>;
