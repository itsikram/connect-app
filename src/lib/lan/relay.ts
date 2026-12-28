// Decides what goes through the server and what goes straight to a linked
// phone on the same network, and does for the latter what the server would:
// the screens get the same events either way.
//
//   server here, friend has it too      everything as always (not our business)
//   friend linked, one of us without it straight to their phone; messages are
//                                       also sent to the server as soon as it is there
//
// Between the phones ({t:'m'} is added by the hub):
//   {k:'msg', m}  {k:'got', tempId}
//   {k:'react', id, tempId, type}  {k:'del', id, tempId}  {k:'seen', id, tempId}
//   {k:'edit', id, tempId, text}   {k:'live', ev, p}
//   {k:'file', ...} (files.ts)  {k:'call'} (calls.ts)  {k:'w' ...} (walkie.ts)
import { idOf } from '../../utils/optimisticMessage';
import { createLanCalls } from './calls';
import type { LanFiles } from './files';
import type { LanPerson } from './hub';
import { isServerId, type LanMessage, type LanStore, type LaterAction, type MessageRef } from './store';
import { createLanWalkie } from './walkie';

const MAX_TEXT = 60000;
const TYPES = ['text', 'audio', 'image', 'video', 'file'];
const SERVER_WAIT_MS = 15000;
// The server takes 100 messages a minute to one person.
const SYNC_AT_ONCE = 40;
const SYNC_PAUSE_MS = 1100;
/** Things of the moment: passed on as they are, never kept. */
const LIVE = ['typing', 'emotion_change', 'speak_message', 'call-transcript', 'filter-video', 'update_type'];
const LATER = ['reactMessage', 'removeReactMessage', 'deleteMessage', 'seenMessage'];

type Ack = ((response: any) => void) | undefined;

export interface RelayOptions {
  me: () => LanPerson;
  hub: {
    addressOf?: (profileId: string) => string;
    isLinked: (profileId: string) => boolean;
    needsLan: (profileId: string) => boolean;
    send: (profileId: string, message: object) => Promise<boolean>;
    people: () => LanPerson[];
  };
  store: LanStore;
  files: LanFiles;
  serverOnline: () => boolean;
  /** To the app's own listeners, as if the server had sent it. */
  deliver: (event: string, ...payload: any[]) => void;
  /** To the server. Only used while it is there. */
  toServer: (event: string, data: any, ack?: (response: any) => void) => void;
  /** A message of a chat as this phone knows it (its saved chats). */
  findMessage: (ref: MessageRef, peer?: string) => Promise<any | null>;
  /** Changes or removes a message in the saved chat. */
  changeSaved: (peer: string, ref: MessageRef, change: object | null) => Promise<void>;
  /** Puts a file that only this phone has on the server; resolves its address. */
  upload: (uri: string, message: LanMessage) => Promise<string>;
  isBlocked: (profileId: string) => boolean;
  /** Takes what waits for the server and is meant for this person, now that their phone is here. */
  takeWaiting: (profileId: string) => { event: string; data: any; ack?: (...args: any[]) => void }[];
  now?: () => number;
}

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');
const isLocalFile = (value: unknown): value is string => typeof value === 'string' && /^(file|content):\/\//.test(value);

export const createLanRelay = (options: RelayOptions) => {
  const { me, hub, store, files, serverOnline, deliver, toServer, findMessage, changeSaved, upload, isBlocked, takeWaiting, now = Date.now } = options;
  const online = new Set<string>();
  let syncing: Promise<void> | null = null;
  let syncAgain = false;
  let stopped = false;

  /** The other phone is here, and the server cannot connect the two of us. */
  const viaLan = (peer: string) => Boolean(peer) && hub.isLinked(peer) && (!serverOnline() || hub.needsLan(peer));
  const person = (profileId: string) => hub.people().find((one) => one.profileId === profileId);
  const send = (peer: string, message: object) => hub.send(peer, message);
  const roomWith = (peer: string) => [me().profileId, peer].sort().join('_');

  /** Shows a message on this phone: the open chat, the list, and the banner. */
  const show = (peer: string, m: LanMessage) => {
    const from = m.senderId === me().profileId ? me() : person(peer) || { profileId: peer, name: 'Someone', pic: '' };
    const base = {
      updatedMessage: { ...m, room: roomWith(peer), senderName: from.name, senderPP: from.pic },
      senderName: from.name,
      senderPP: from.pic,
      isRealTime: true,
      tempId: m.tempId,
      lan: true,
    };
    deliver('newMessage', { ...base, chatPage: true });
    deliver('newMessageToUser', { ...base, chatPage: false, connectProfile: { _id: from.profileId, fullName: from.name, profilePic: from.pic } });
  };

  const calls = createLanCalls({
    me,
    person,
    viaLan,
    send,
    deliver,
    log: (peer, m) => {
      if (store.add(peer, m, { local: true })) show(peer, m);
    },
    now,
  });
  const walkie = createLanWalkie({
    me,
    person,
    viaLan,
    send,
    deliver,
    autoJoin: { get: store.autoJoin, set: store.setAutoJoin },
    now,
  });

  // ------------------------------------------------------------- messages

  /** Hands one of my messages to the other phone; its `got` comes back later. */
  const hand = async (peer: string, m: LanMessage) => {
    let attachment = m.attachment;
    let file: unknown;
    if (isLocalFile(attachment)) {
      file = await files.send(peer, attachment);
      if (!file) return false;
      attachment = undefined;
    }
    const { _id, tempId, message, messageType, duration, timestamp, parent, reacts } = m;
    return send(peer, { k: 'msg', m: { _id, tempId, message, messageType, duration, timestamp, parent, reacts, attachment, file } });
  };

  const quote = (parent: any) =>
    parent && typeof parent === 'object'
      ? {
          _id: text(idOf(parent._id), 200),
          tempId: text(parent.tempId, 200) || undefined,
          senderId: text(idOf(parent.senderId), 64),
          message: text(parent.message, 500),
          attachment: /^https:\/\//.test(parent.attachment || '') ? parent.attachment : undefined,
          messageType: TYPES.includes(parent.messageType) ? parent.messageType : 'text',
        }
      : null;

  const sendMessage = async (data: any, ack: Ack) => {
    const peer = String(data.receiverId);
    const tempId = String(data.tempId || `temp-${now()}-${Math.random()}`);
    const parentId = idOf(data.parent || '');
    const parent = parentId ? quote(await findMessage({ id: parentId, tempId: parentId }, peer)) : null;
    const m: LanMessage = {
      _id: tempId,
      tempId,
      senderId: me().profileId,
      receiverId: peer,
      message: text(data.message, MAX_TEXT),
      ...(data.attachment ? { attachment: String(data.attachment) } : {}),
      messageType: TYPES.includes(data.messageType) ? data.messageType : 'text',
      ...(Number.isFinite(data.duration) ? { duration: data.duration } : {}),
      timestamp: new Date(data.timestamp || now()).toISOString(),
      parent,
      reacts: [],
      isSeen: false,
    };
    store.add(peer, m, { mine: true });
    await store.flush(); // it must not be lost when the app is closed now
    show(peer, m);
    ack?.({ ok: true, updatedMessage: m, tempId, lan: true });
    await hand(peer, m).catch(() => false);
  };

  const receiveMessage = async (peer: string, raw: any) => {
    const tempId = text(raw?.tempId, 191);
    if (!tempId || isBlocked(peer)) return;
    if (store.has(tempId) || (await findMessage({ tempId }, peer))) {
      void send(peer, { k: 'got', tempId });
      return;
    }
    const attachment = raw.file ? await files.take(peer, raw.file) : /^https:\/\//.test(raw.attachment || '') ? text(raw.attachment, 2000) : undefined;
    if (raw.file && !attachment) return; // it comes again when the phones meet again
    const sentAt = new Date(raw.timestamp).getTime();
    const m: LanMessage = {
      _id: tempId,
      tempId,
      senderId: peer, // the phone's key says who it is, not the message
      receiverId: me().profileId,
      message: text(raw.message, MAX_TEXT),
      ...(attachment ? { attachment } : {}),
      messageType: TYPES.includes(raw.messageType) ? raw.messageType : 'text',
      ...(Number.isFinite(raw.duration) ? { duration: Math.max(0, Math.min(raw.duration, 86400)) } : {}),
      // Clocks differ; a message is never from the future.
      timestamp: new Date(Number.isFinite(sentAt) ? Math.min(sentAt, now()) : now()).toISOString(),
      parent: quote(raw.parent),
      reacts: [],
      isSeen: false,
    };
    if (!m.message.trim() && !m.attachment) return;
    if (store.add(peer, m)) {
      await store.flush();
      show(peer, m);
    }
    void send(peer, { k: 'got', tempId });
  };

  const peerOf = (message: any) => {
    const sender = idOf(message?.senderId);
    return sender === me().profileId ? idOf(message?.receiverId) : sender;
  };
  const change = async (peer: string, ref: MessageRef, next: object | null) => {
    if (next) store.patch(ref, next as Partial<LanMessage>);
    else store.remove(ref);
    await changeSaved(peer, ref, next);
  };
  const refOf = (message: any): { id: string; tempId: string } => {
    const id = idOf(message?._id);
    const tempId = String(message?.tempId || (isServerId(id) ? '' : id));
    return { id: isServerId(id) ? id : store.serverIdOf(tempId) || id, tempId };
  };
  const later = (event: LaterAction['event'], ref: { id: string; tempId: string }, type?: string) =>
    store.addLater({ event, ...ref, type, at: now() });

  const reactTo = async (peer: string, message: any, who: string, type: string | null) => {
    const reactions = (Array.isArray(message.reacts) ? message.reacts : [])
      .map((one: any) => ({ profile: idOf(one?.profile || one), type: text(one?.type, 16) || '👍' }))
      .filter((one: any) => one.profile && one.profile !== who);
    if (type) reactions.push({ profile: who, type });
    await change(peer, { id: idOf(message._id), tempId: message.tempId }, { reacts: reactions });
    const updated = { ...message, reacts: reactions };
    deliver('messageReactionUpdated', { message: updated, reactions });
    return { message: updated, reactions };
  };

  /** Reactions, deletions and "seen": what I do to a message. */
  const actOn = async (event: string, data: any, ack: Ack) => {
    const given = event === 'seenMessage' ? data : { _id: event === 'deleteMessage' ? idOf(data) : data?.messageId };
    const id = idOf(given?._id);
    const message = (await findMessage({ id, tempId: id })) || (event === 'seenMessage' ? data : null);
    const peer = message ? peerOf(message) : '';
    const onServer = serverOnline();
    if (!message || !peer) {
      if (onServer) toServer(event, data, ack);
      else if (isServerId(id)) later(event as LaterAction['event'], { id, tempId: '' }, data?.reactType);
      return;
    }
    const ref = refOf(message);
    const there = viaLan(peer);
    // The server hears it now, or once it is there and knows the message.
    const known = isServerId(ref.id);
    if (onServer && known) {
      toServer(event, event === 'deleteMessage' ? ref.id : event === 'seenMessage' ? { ...data, _id: ref.id } : { ...data, messageId: ref.id }, ack);
    } else later(event as LaterAction['event'], ref, data?.reactType);
    if (event === 'seenMessage') {
      if (message.senderId === me().profileId) return;
      if (there) void send(peer, { k: 'seen', ...ref });
      store.seen(ref); // and all their messages before it
      await change(peer, { id, tempId: ref.tempId }, { isSeen: true });
      return;
    }
    if (event === 'deleteMessage') {
      if (idOf(message.senderId) !== me().profileId) return;
      if (there) void send(peer, { k: 'del', ...ref });
      if (!store.serverIdOf(ref.tempId) && !known) store.laters().filter((one) => one.tempId === ref.tempId).forEach(store.doneLater);
      await change(peer, { id, tempId: ref.tempId }, null);
      deliver('deleteMessage', id);
      return;
    }
    const type = event === 'reactMessage' ? text(data?.reactType, 16) || '👍' : null;
    if (there) void send(peer, { k: 'react', ...ref, type });
    if (onServer && known) return; // its own event does the rest
    const done = await reactTo(peer, message, me().profileId, type);
    ack?.({ ok: true, ...done });
  };

  /** The other person does it. */
  const theyActOn = async (peer: string, raw: any) => {
    const ref = { id: text(raw.id, 200), tempId: text(raw.tempId, 200) };
    const message = store.get(ref) || (await findMessage(ref, peer));
    if (!message || peerOf(message) !== peer) return;
    const id = idOf(message._id);
    if (raw.k === 'react') await reactTo(peer, message, peer, raw.type ? text(raw.type, 16) : null);
    else if (raw.k === 'del') {
      if (idOf(message.senderId) !== peer) return;
      await change(peer, { id, tempId: message.tempId }, null);
      deliver('deleteMessage', id);
    } else if (raw.k === 'seen') {
      if (idOf(message.senderId) !== me().profileId) return;
      store.seen(ref);
      await changeSaved(peer, { id, tempId: message.tempId }, { isSeen: true });
      deliver('seenMessage', { ...message, _id: id, messageId: id, isSeen: true });
    }
  };

  // ------------------------------------------------------------- the moment

  const liveTargets = (event: string, data: any): string[] => {
    if (event === 'typing') return [String(data?.receiverId || '')];
    if (event === 'update_type') return [String(data?.room || '').split('_').find((id) => id !== me().profileId) || ''];
    if (event === 'speak_message') return [String(data?.connectId || '')];
    if (event === 'emotion_change') {
      if (Array.isArray(data?.connectIds) && data.connectIds.length) return data.connectIds.map(String);
      if (data?.connectId && data.connectId !== 'all') return [String(data.connectId)];
      return hub.people().map((one) => one.profileId);
    }
    return [String(data?.to || '')];
  };
  const sendLive = async (event: string, data: any, peer: string) => {
    if (event === 'speak_message') {
      const id = idOf(data?.msgId);
      const message = await findMessage({ id, tempId: id }, peer);
      if (!message || message.secure) return;
      const ref = refOf(message);
      void send(peer, { k: 'live', ev: event, p: ref });
    } else void send(peer, { k: 'live', ev: event, p: data });
  };
  const receiveLive = async (peer: string, event: string, p: any) => {
    const from = peer;
    const to = me().profileId;
    if (!p || typeof p !== 'object') return;
    if (event === 'typing') {
      deliver('typing', { receiverId: to, senderId: from, isTyping: p.isTyping === true, type: text(p.type, 500) });
    } else if (event === 'update_type') deliver('update_type', { type: text(p.type, 500) });
    else if (event === 'emotion_change') {
      deliver('emotion_change', {
        profileId: from,
        emotion: text(p.emotion, 60),
        emotionText: text(p.emotionText, 60),
        emoji: text(p.emoji, 16),
        expression: text(p.expression, 60) || undefined,
        ...(Number.isFinite(p.confidence) ? { confidence: p.confidence } : {}),
      });
    } else if (event === 'speak_message') {
      const ref = { id: text(p.id, 200), tempId: text(p.tempId, 200) };
      const message = store.get(ref) || (await findMessage(ref, peer));
      if (!message || message.secure || peerOf(message) !== peer) return;
      const audio = message.messageType === 'audio';
      deliver('speak_message', {
        type: 'speak_message',
        messageType: audio ? 'audio' : 'text',
        message: text(message.message, 1000),
        attachment: audio ? message.attachment : '',
        senderId: from,
        targetProfileId: to,
      });
    } else if (event === 'call-transcript' && calls.peerOf(text(p.channelName, 200)) === peer) {
      deliver('call-transcript', { senderId: from, channelName: p.channelName, text: text(p.text, 500), isFinal: p.isFinal === true });
    } else if (event === 'filter-video' && calls.peerOf(text(p.channelName, 200)) === peer) {
      deliver('apply-video-filter', { friendId: from, filter: text(p.filter, 64) });
    }
  };

  // ------------------------------------------------------------- the server

  const ask = (event: string, data: any) =>
    new Promise<any>((resolve) => {
      const timer = setTimeout(() => resolve(null), SERVER_WAIT_MS);
      toServer(event, data, (response) => {
        clearTimeout(timer);
        resolve(response || null);
      });
    });

  /** The server is there: it gets what only the phones had. */
  const sync = async () => {
    await store.loaded;
    let sent = 0;
    for (const m of store.forServer()) {
      sent += 1;
      if (sent > SYNC_AT_ONCE) await new Promise((resolve) => setTimeout(resolve, SYNC_PAUSE_MS));
      if (stopped || !serverOnline()) return;
      try {
        let attachment = m.attachment;
        if (isLocalFile(attachment)) attachment = await upload(attachment, m);
        const parentRef = m.parent ? refOf(m.parent) : null;
        const response = await ask('sendMessage', {
          room: roomWith(m.receiverId),
          senderId: m.senderId,
          receiverId: m.receiverId,
          message: m.message,
          attachment: attachment || false,
          parent: parentRef && isServerId(parentRef.id) ? parentRef.id : false,
          messageType: m.messageType,
          duration: m.duration,
          tempId: m.tempId,
          timestamp: m.timestamp,
          // When it was written, and whether their phone has it: no second notification.
          sentAt: m.timestamp,
          received: store.isThere(m.tempId),
        });
        if (!response) return; // no answer: next time
        if (response.ok === false) store.refused(m.tempId, response.blocked === true);
        else learn(response.updatedMessage || { _id: '', tempId: m.tempId });
      } catch {
        // The file could not go up; next time. Without the server that says nothing about the file.
        if (serverOnline()) store.refused(m.tempId, false);
      }
    }
    settleLater();
  };
  const settleLater = () => {
    if (!serverOnline()) return;
    store.laters().forEach((action) => {
      const id = isServerId(action.id) ? action.id : store.serverIdOf(action.tempId);
      if (!id) return; // the server does not have the message yet
      store.doneLater(action);
      if (action.event === 'deleteMessage') toServer('deleteMessage', id);
      else if (action.event === 'seenMessage') toServer('seenMessage', { _id: id });
      else toServer(action.event, { messageId: id, reactType: action.type });
    });
  };
  /** A message of the server passes by: is it one the phones had already? */
  const learn = (message: any) => {
    const id = idOf(message?._id);
    if (store.learn(message?.tempId, id)) settleLater();
  };

  // ------------------------------------------------------------- the ends

  const api = {
    calls,
    walkie,
    viaLan,
    learn,
    /** What a screen wants to send. True when it is done here; false when the server gets it, as always. */
    emit(event: string, data: any, ack?: Ack): boolean {
      if (stopped) return false;
      if (event.startsWith('walkie:')) return walkie.handle(event, data);
      if (/^(audio|video)-call|^answer-call$|call-status/.test(event)) return calls.handle(event, data);
      if (event === 'sendMessage') {
        const peer = String(data?.receiverId || '');
        // A file that is only on this phone waits here when they just left the network.
        if (data?.secure || data?.isAi || !(viaLan(peer) || (peer && isLocalFile(data?.attachment)))) return false;
        if (/^drive-chat:/.test(data?.attachment || '')) return false;
        if (!serverOnline() || isLocalFile(data.attachment)) {
          // With the server there (they are the one without it), it hears it next.
          void sendMessage(data, ack).then(() => api.serverChanged());
          return true;
        }
        // The server has it, but cannot reach them: it goes both ways.
        const m = { ...data, _id: String(data.tempId), tempId: String(data.tempId), reacts: [], isSeen: false, timestamp: data.timestamp || new Date(now()).toISOString() };
        void findMessage({ id: idOf(data.parent || '') }, peer)
          .then((parent) => hand(peer, { ...m, attachment: data.attachment || undefined, parent: data.parent ? quote(parent) : null } as LanMessage))
          .catch(() => false);
        return false;
      }
      if (LATER.includes(event)) {
        // Nobody near, and a message the phones never had to themselves: as it always was.
        const id = event === 'seenMessage' ? idOf(data?._id) : event === 'deleteMessage' ? idOf(data) : idOf(data?.messageId);
        const near = hub.people().some((one) => viaLan(one.profileId));
        if (!near && !store.get({ id, tempId: id })) return false;
        void actOn(event, data, ack);
        return true;
      }
      if (LIVE.includes(event)) {
        const targets = liveTargets(event, data).filter(viaLan);
        targets.forEach((peer) => void sendLive(event, data, peer));
        return !serverOnline() && targets.length > 0;
      }
      if (event === 'is_active' && viaLan(String(data?.profileId || ''))) {
        deliver('is_active', true, new Date(now()).toISOString(), String(data.profileId));
        return true;
      }
      return false;
    },
    /** What a linked phone sent. */
    receive(from: LanPerson, raw: any) {
      const peer = from.profileId;
      if (stopped || isBlocked(peer) || !raw || typeof raw.k !== 'string') return;
      if (raw.k === 'msg') void store.loaded.then(() => receiveMessage(peer, raw.m)).catch(() => {});
      else if (raw.k === 'got') store.got(text(raw.tempId, 200));
      else if (raw.k === 'react' || raw.k === 'del' || raw.k === 'seen') void theyActOn(peer, raw).catch(() => {});
      else if (raw.k === 'live') void receiveLive(peer, text(raw.ev, 40), raw.p).catch(() => {});
      else if (raw.k === 'call') calls.receive(peer, raw);
      else if (raw.k === 'file') files.receive(peer, raw);
      else if (raw.k === 'rtc') {
        // Only about a call the two of us are in.
        const ch = text(raw.ch, 200);
        if (calls.peerOf(ch) === peer) options.deliver('lan:rtc', { from: peer, channelName: ch, data: raw.data, ip: hub.addressOf?.(peer) });
      }
      else if (raw.k[0] === 'w') walkie.receive(peer, raw);
    },
    /** The phones found or lost each other. */
    link(who: LanPerson, linked: boolean) {
      const peer = who.profileId;
      calls.link(peer, linked);
      walkie.link(peer, linked);
      if (!linked) files.drop(peer);
      if (linked) online.add(peer);
      else online.delete(peer);
      // While the server is there it knows better who is online.
      if (!serverOnline() || (linked && hub.needsLan(peer))) deliver('presence_update', { profileId: peer, isActive: linked, lastSeen: new Date(now()).toISOString() });
      if (!linked) return;
      void store.loaded.then(async () => {
        // What was written before the phones met, then what they did not confirm.
        const waiting = store.waitingFor(peer);
        takeWaiting(peer).forEach(({ event, data, ack }) => {
          if (event === 'sendMessage') void sendMessage(data, ack).then(() => api.serverChanged());
        });
        for (const m of waiting) await hand(peer, m).catch(() => false);
      });
    },
    /** The server came or went. */
    serverChanged(): Promise<void> {
      if (serverOnline()) {
        // One at a time; what was written meanwhile goes in the next round.
        syncAgain = true;
        syncing ??= (async () => {
          while (syncAgain && !stopped && serverOnline()) {
            syncAgain = false;
            await sync().catch(() => {});
          }
          syncing = null;
        })();
        return syncing;
      }
      online.forEach((peer) => deliver('presence_update', { profileId: peer, isActive: true }));
      return Promise.resolve();
    },
    rtc: (peer: string, channelName: string, data: unknown) => send(peer, { k: 'rtc', ch: channelName, data }),
    stop() {
      stopped = true;
      calls.stop();
      walkie.stop();
    },
  };
  return api;
};
export type LanRelay = ReturnType<typeof createLanRelay>;
