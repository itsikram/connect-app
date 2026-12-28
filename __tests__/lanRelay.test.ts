/**
 * Two phones on one network without the Connect server, from what the screens
 * send to what the other phone's screens get: chat, calls, walkie-talkie, and
 * everything reaching the server later (lib/lan/relay.ts on the real hub).
 */
import { randomBytes } from 'crypto';
import { createLanHub, type LanPerson } from '../src/lib/lan/hub';
import { createLanFiles } from '../src/lib/lan/files';
import { createLanRelay } from '../src/lib/lan/relay';
import { newKeyPair } from '../src/lib/lan/secureLink';
import { createLanStore, mergeLanMessages } from '../src/lib/lan/store';
import { toBase64 } from '../src/lib/lan/crypto';
import { createLanNet } from './helpers/lanNet';

const random = (n: number) => new Uint8Array(randomBytes(n));
const ID = (n: number) => `64b000000000000000000${String(n).padStart(3, '0')}`;
const settle = (ms = 30) => jest.advanceTimersByTimeAsync(ms);
const roomOf = (a: string, b: string) => [a, b].sort().join('_');

type Phone = ReturnType<typeof make>;

const make = (network: ReturnType<typeof createLanNet>, n: number, name: string, disk = new Map<string, string>()) => {
  const native = network.phone(`192.168.43.${n}`);
  const me: LanPerson = { profileId: ID(n), name, pic: '' };
  const account = { me, keys: newKeyPair(random)!, known: new Map<string, LanPerson>() };
  const events: [string, any][] = [];
  const server: { event: string; data: any; ack?: (r: any) => void }[] = [];
  const files = new Map<string, Uint8Array>();
  const saved = new Map<string, any[]>(); // peer -> what the chat screen saved
  const waiting: any[] = [];
  const blocked = new Set<string>();
  const phone = { online: false, me, account, events, server, files, saved, waiting, blocked, native, disk } as any;
  const store = createLanStore({
    storage: { getItem: async (k) => disk.get(k) ?? null, setItem: async (k, v) => void disk.set(k, v) },
    profileId: me.profileId,
  });
  const hub = createLanHub({
    native,
    addresses: async () => (network.isCut(native.ip) ? [] : [{ ip: native.ip, prefix: 24 } as any]),
    random,
    onKnown: () => {},
    onMessage: (from, message) => relay.receive(from, message),
    onLink: (who, on) => relay.link(who, on),
  });
  const all = (peer: string) => mergeLanMessages(saved.get(peer) || [], store.of(peer));
  const relay = createLanRelay({
    me: () => me,
    hub,
    store,
    files: createLanFiles({
      fs: {
        size: async (uri) => files.get(uri)?.length || 0,
        read: async (uri, at, length) => files.get(uri)!.slice(at, at + length),
        create: async (part) => (files.set(`file:///lan/${part}`, new Uint8Array(0)), `file:///lan/${part}`),
        append: async (uri, bytes) => void files.set(uri, new Uint8Array([...files.get(uri)!, ...bytes])),
        rename: async (uri, to) => (files.set(`file:///lan/${to}`, files.get(uri)!), files.delete(uri), `file:///lan/${to}`),
        remove: async (uri) => void files.delete(uri),
      },
      send: hub.send,
      newId: () => Buffer.from(random(9)).toString('hex'),
    }),
    serverOnline: () => phone.online,
    deliver: (event, ...payload) => events.push([event, payload.length > 1 ? payload : payload[0]]),
    toServer: (event, data, ack) => server.push({ event, data, ack }),
    findMessage: async ({ id, tempId }, peer) => {
      const lists = peer ? [all(peer)] : [...new Set([...saved.keys(), ...[2, 3, 4].map(ID)])].map(all);
      return lists.flat().find((m: any) => (id && m._id === id) || (tempId && m.tempId === tempId)) || null;
    },
    changeSaved: async (peer, ref, change) => {
      const list = saved.get(peer) || [];
      const is = (m: any) => (ref.id && m._id === ref.id) || (ref.tempId && m.tempId === ref.tempId);
      saved.set(peer, change ? list.map((m) => (is(m) ? { ...m, ...change } : m)) : list.filter((m) => !is(m)));
    },
    upload: async (uri) => (await phone.uploading, `https://files.test/${uri.split('/').pop()}`),
    isBlocked: (id) => blocked.has(id),
    takeWaiting: () => waiting.splice(0),
  });
  const got = (event: string) => events.filter(([one]) => one === event).map(([, payload]) => payload);
  const goOnline = (on: boolean) => {
    phone.online = on;
    hub.setServerOnline(on);
    return relay.serverChanged();
  };
  return Object.assign(phone, { hub, relay, store, got, goOnline, clear: () => void events.splice(0) }) as {
    me: LanPerson; events: [string, any][]; server: any[]; files: Map<string, Uint8Array>; saved: Map<string, any[]>; waiting: any[];
    blocked: Set<string>; native: any; disk: Map<string, string>; account: any; hub: typeof hub; relay: typeof relay; store: typeof store;
    got: typeof got; goOnline: typeof goOnline; clear: () => void; online: boolean; uploading?: Promise<void>;
  };
};

const know = (a: Phone, b: Phone) => {
  a.account.known.set(toBase64(b.account.keys.open), b.me);
  b.account.known.set(toBase64(a.account.keys.open), a.me);
};
const write = (from: Phone, to: Phone, message: string, extra: object = {}) => {
  const tempId = `temp-${Math.random()}`;
  const ack = jest.fn();
  const handled = from.relay.emit(
    'sendMessage',
    { room: roomOf(from.me.profileId, to.me.profileId), senderId: from.me.profileId, receiverId: to.me.profileId, message, messageType: 'text', attachment: false, parent: false, tempId, ...extra },
    ack,
  );
  return { tempId, ack, handled };
};

describe('Connect between two phones without the server', () => {
  let phones: Phone[] = [];
  let network: ReturnType<typeof createLanNet>;
  const pair = async () => {
    network = createLanNet();
    const ana = make(network, 2, 'Ana');
    const ben = make(network, 3, 'Ben');
    know(ana, ben);
    phones = [ana, ben];
    await ana.hub.start(ana.account);
    await ben.hub.start(ben.account);
    await settle(3000);
    expect(ana.hub.isLinked(ID(3))).toBe(true);
    ana.clear();
    ben.clear();
    return [ana, ben];
  };
  beforeEach(() => jest.useFakeTimers());
  afterEach(async () => {
    phones.forEach((one) => (one.relay.stop(), one.hub.stop()));
    await settle(200);
    jest.useRealTimers();
  });

  test('a message arrives, is confirmed, seen, and shown as from a connect', async () => {
    const [ana, ben] = await pair();
    const sent = write(ana, ben, 'আমার কথা শুনতে পাচ্ছ?');
    expect(sent.handled).toBe(true);
    await settle();
    expect(sent.ack).toHaveBeenCalledWith(expect.objectContaining({ ok: true, updatedMessage: expect.objectContaining({ tempId: sent.tempId }) }));
    const [toast] = ben.got('newMessageToUser');
    expect(toast).toMatchObject({ senderName: 'Ana', connectProfile: { _id: ID(2), fullName: 'Ana' }, updatedMessage: { senderId: ID(2), receiverId: ID(3), message: 'আমার কথা শুনতে পাচ্ছ?' } });
    expect(ben.got('newMessage')).toHaveLength(1);
    expect(ana.store.waitingFor(ID(3))).toHaveLength(0);
    // Ben's chat shows it: Ana sees "seen".
    ben.relay.emit('seenMessage', toast.updatedMessage);
    await settle();
    expect(ana.got('seenMessage')).toEqual([expect.objectContaining({ _id: sent.tempId, senderId: ID(2) })]);
    expect(ana.store.of(ID(3))[0].isSeen).toBe(true);
    expect(ana.server).toEqual([]);
  });

  test('reply, reaction, taking it back, and deleting', async () => {
    const [ana, ben] = await pair();
    const one = write(ana, ben, 'first');
    await settle();
    write(ben, ana, 'second', { parent: one.tempId });
    await settle();
    expect(ana.got('newMessage')[1].updatedMessage.parent).toMatchObject({ message: 'first', senderId: ID(2) });
    const ack = jest.fn();
    ben.relay.emit('reactMessage', { messageId: one.tempId, reactType: '❤️' }, ack);
    await settle();
    expect(ack).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
    expect(ana.got('messageReactionUpdated')[0]).toMatchObject({ message: { _id: one.tempId }, reactions: [{ profile: ID(3), type: '❤️' }] });
    ben.relay.emit('removeReactMessage', { messageId: one.tempId });
    await settle();
    expect(ana.got('messageReactionUpdated')[1].reactions).toEqual([]);
    // Only the sender can delete.
    ben.relay.emit('deleteMessage', one.tempId);
    await settle();
    expect(ana.got('deleteMessage')).toEqual([]);
    expect(ana.store.of(ID(3))).toHaveLength(2);
    ana.relay.emit('deleteMessage', one.tempId);
    await settle();
    expect(ben.got('deleteMessage')).toEqual([one.tempId]);
    expect(ben.store.of(ID(2)).map((m) => m.message)).toEqual(['second']);
  });

  test('a photo and a voice note arrive whole', async () => {
    const [ana, ben] = await pair();
    const photo = random(130000);
    ana.files.set('file:///photos/cat.JPG', photo);
    write(ana, ben, '', { attachment: 'file:///photos/cat.JPG' });
    await settle(500);
    const { attachment } = ben.got('newMessage')[0].updatedMessage;
    expect(attachment).toMatch(/^file:\/\/\/lan\/\w+\.jpg$/);
    expect(Buffer.from(ben.files.get(attachment)!).equals(Buffer.from(photo))).toBe(true);
    ben.files.set('file:///voice.m4a', random(5000));
    write(ben, ana, '', { attachment: 'file:///voice.m4a', messageType: 'audio', duration: 3 });
    await settle(300);
    expect(ana.got('newMessage')[1].updatedMessage).toMatchObject({ messageType: 'audio', duration: 3, attachment: expect.stringMatching(/\.m4a$/) });
    expect([...ben.files.keys()].filter((name) => name.endsWith('.part'))).toEqual([]);
  });

  test('what was written while the phones were apart arrives once when they meet', async () => {
    const [ana, ben] = await pair();
    network.cut(ben.native.ip, true); // the Wi-Fi drops, and nobody knows yet
    const sent = write(ana, ben, 'are you there?');
    await settle(20000);
    expect(ana.hub.isLinked(ID(3))).toBe(false);
    expect(ana.store.waitingFor(ID(3))).toHaveLength(1);
    // Now that it is known: the app keeps it for the server, until the phone is back.
    ana.waiting.push({ event: 'sendMessage', data: { receiverId: ID(3), message: 'hello?', tempId: 'temp-later', messageType: 'text' } });
    network.cut(ben.native.ip, false);
    ben.hub.networkChanged();
    ana.hub.networkChanged();
    await settle(20000);
    expect(ben.got('newMessage').map((e: any) => e.updatedMessage.message).sort()).toEqual(['are you there?', 'hello?']);
    expect(ana.store.waitingFor(ID(3))).toHaveLength(0);
    void sent;
  });

  test('what went into a dead connection goes again, also when nobody noticed that it was dead', async () => {
    const [ana, ben] = await pair();
    await settle(5000);
    network.cut(ben.native.ip, true);
    write(ana, ben, 'Into nothing');
    await settle(1000);
    expect(ben.got('newMessage')).toHaveLength(0);
    // Ben's phone drops the line and is back before Ana's phone misses it.
    [...ben.native.conns.keys()].forEach((id: any) => ben.native.close(id));
    await settle(100);
    network.cut(ben.native.ip, false);
    ben.hub.networkChanged();
    await settle(4000);
    expect(ana.got('presence_update').filter((one: any) => !one.isActive)).toHaveLength(0); // never gone for Ana
    expect(ben.got('newMessage').map((one: any) => one.updatedMessage.message)).toEqual(['Into nothing']);
    expect(ana.store.waitingFor(ID(3))).toHaveLength(0);
  });

  test('the server hears when it was written and whether they have it; a long chat goes up in peace', async () => {
    const [ana, ben] = await pair();
    const { tempId } = write(ana, ben, 'They have this');
    await settle(100);
    network.cut(ben.native.ip, true);
    await settle(20000);
    for (let i = 0; i < 50; i += 1) ana.store.add(ID(3), { _id: `x${i}`, tempId: `x${i}`, senderId: ID(2), receiverId: ID(3), message: `${i}`, messageType: 'text', timestamp: new Date().toISOString(), reacts: [], isSeen: false } as any, { mine: true });
    const begun = Date.now();
    void ana.goOnline(true);
    for (let i = 0; i < 51; i += 1) {
      while (!ana.server[i]) await settle(100);
      ana.server[i].ack({ ok: true, updatedMessage: { _id: `64c0000000000000000000${10 + i}`, tempId: ana.server[i].data.tempId } });
    }
    expect(ana.server[0].data).toMatchObject({ tempId, received: true, sentAt: ana.server[0].data.timestamp });
    expect(ana.server[1].data).toMatchObject({ tempId: 'x0', received: false });
    expect(Date.now() - begun).toBeGreaterThan(10000);
    await settle(100);
    expect(ana.store.forServer()).toHaveLength(0);
  });

  test('a photo sent while another one still goes up reaches the server too', async () => {
    const [ana, ben] = await pair();
    await ana.goOnline(true);
    await settle(100);
    let done = () => {};
    ana.uploading = new Promise<void>((resolve) => (done = resolve));
    ['one', 'two'].forEach((name) => ana.files.set(`file:///${name}.jpg`, random(2000)));
    expect(write(ana, ben, '', { attachment: 'file:///one.jpg' }).handled).toBe(true);
    await settle(100);
    expect(write(ana, ben, '', { attachment: 'file:///two.jpg' }).handled).toBe(true);
    await settle(100);
    expect(ana.server).toHaveLength(0); // the first one is still going up
    done();
    for (let i = 0; i < 2; i += 1) {
      await settle(100);
      const { data, ack } = ana.server[i];
      ack({ ok: true, updatedMessage: { _id: `64c00000000000000000000${i}`, tempId: data.tempId } });
    }
    await settle(100);
    expect(ana.server.map((one) => one.data.attachment)).toEqual(['https://files.test/one.jpg', 'https://files.test/two.jpg']);
    expect(ben.got('newMessage')).toHaveLength(2);
  });

  test('nobody near: what I do to a message of the server waits where it always did', async () => {
    network = createLanNet();
    const ana = make(network, 2, 'Ana');
    phones = [ana];
    await ana.hub.start(ana.account);
    const message = { _id: '64c000000000000000000001', senderId: ID(3), receiverId: ID(2), message: 'x' };
    ana.saved.set(ID(3), [message]);
    expect(ana.relay.emit('seenMessage', message)).toBe(false);
    expect(ana.relay.emit('reactMessage', { messageId: message._id, reactType: '👍' })).toBe(false);
    expect(ana.relay.emit('deleteMessage', message._id)).toBe(false);
    expect(ana.store.laters()).toHaveLength(0);
  });

  test('a message is still there after the app was closed', async () => {
    const [ana, ben] = await pair();
    write(ana, ben, 'keep me');
    await settle(300);
    const again = createLanStore({ storage: { getItem: async (k) => ben.disk.get(k) ?? null, setItem: async () => {} }, profileId: ID(3) });
    await again.loaded;
    expect(again.of(ID(2)).map((m) => m.message)).toEqual(['keep me']);
    // The chat screen puts it among what the server sent, by time.
    const old = { _id: 'a'.repeat(24), message: 'old', timestamp: new Date(Date.now() - 1e6) };
    expect(mergeLanMessages([old] as any[], again.of(ID(2))).map((m: any) => m.message)).toEqual(['old', 'keep me']);
  });

  test('back on the internet the server gets everything once, with what happened to it', async () => {
    const [ana, ben] = await pair();
    ana.files.set('file:///p.png', random(100));
    const one = write(ana, ben, 'one', { attachment: 'file:///p.png' });
    await settle(100);
    const reply = write(ben, ana, 'two', { parent: one.tempId });
    await settle();
    ben.relay.emit('reactMessage', { messageId: one.tempId, reactType: '👍' });
    ben.relay.emit('seenMessage', ben.got('newMessage')[0].updatedMessage);
    await settle();

    void ana.goOnline(true);
    await settle();
    const S1 = 'a1'.repeat(12);
    expect(ana.server).toHaveLength(1);
    expect(ana.server[0]).toMatchObject({ event: 'sendMessage', data: { tempId: one.tempId, message: 'one', attachment: 'https://files.test/p.png' } });
    ana.server[0].ack({ ok: true, updatedMessage: { _id: S1, tempId: one.tempId } });
    await settle();
    void ana.relay.serverChanged(); // a second connect sends nothing again
    await settle();
    expect(ana.server).toHaveLength(1);

    void ben.goOnline(true);
    await settle();
    expect(ben.server.map((s) => s.event)).toEqual(['sendMessage']);
    // Ben's phone learns the server's name for Ana's message from the chat history.
    ben.relay.learn({ _id: S1, tempId: one.tempId });
    ben.server[0].ack({ ok: true, updatedMessage: { _id: 'b2'.repeat(12), tempId: reply.tempId } });
    await settle();
    expect(ben.server.slice(1).map((s) => [s.event, s.data])).toEqual([
      ['reactMessage', { messageId: S1, reactType: '👍' }],
      ['seenMessage', { _id: S1 }],
    ]);
    expect(ana.store.of(ID(3)).length + ben.store.of(ID(2)).length).toBeLessThanOrEqual(2);
    ana.relay.learn({ _id: 'b2'.repeat(12), tempId: reply.tempId });
    expect(ana.store.of(ID(3))).toEqual([]);
  });

  test('only one of the two has internet: messages go both ways, the server is not left out', async () => {
    const [ana, ben] = await pair();
    void ana.goOnline(true);
    await settle();
    const fromAna = write(ana, ben, 'from the one with internet');
    expect(fromAna.handled).toBe(false); // the app also sends it to the server
    const fromBen = write(ben, ana, 'from the one without');
    expect(fromBen.handled).toBe(true);
    await settle();
    expect(ben.got('newMessage').map((e: any) => e.updatedMessage.message)).toContain('from the one with internet');
    expect(ana.got('newMessage').map((e: any) => e.updatedMessage.message)).toContain('from the one without');
    // Both with internet: nothing goes from phone to phone.
    void ben.goOnline(true);
    await settle();
    ben.clear();
    expect(write(ana, ben, 'normal').handled).toBe(false);
    await settle();
    expect(ben.got('newMessage')).toEqual([]);
  });

  test('typing and moods show; a blocked person gets nothing through', async () => {
    const [ana, ben] = await pair();
    expect(ana.relay.emit('typing', { room: 'x', isTyping: true, type: 'hel', receiverId: ID(3), senderId: ID(2) })).toBe(true);
    ana.relay.emit('emotion_change', { profileId: ID(2), connectId: ID(3), emotion: '😊 Happy', emoji: '😊' });
    await settle();
    expect(ben.got('typing')).toEqual([{ receiverId: ID(3), senderId: ID(2), isTyping: true, type: 'hel' }]);
    expect(ben.got('emotion_change')[0]).toMatchObject({ profileId: ID(2), emoji: '😊' });
    ben.blocked.add(ID(2));
    ben.clear();
    write(ana, ben, 'hi');
    ana.relay.emit('audio-call', { to: ID(3), channelName: `${ID(2)}-${ID(3)}-1`, isAudio: true });
    await settle();
    expect(ben.events).toEqual([]);
  });

  test('secure messages, Drive files and people who are not here are left to the server', async () => {
    const [ana, ben] = await pair();
    expect(write(ana, ben, 'secret', { secure: true }).handled).toBe(false);
    expect(write(ana, ben, '', { attachment: 'drive-chat:abc' }).handled).toBe(false);
    expect(ana.relay.emit('sendMessage', { receiverId: ID(4), message: 'x', tempId: 't' })).toBe(false);
    expect(ana.relay.emit('audio-call', { to: ID(4), channelName: `${ID(2)}-${ID(4)}-1` })).toBe(false);
    expect(ana.relay.emit('ludo:roll', {})).toBe(false);
  });

  describe('calls', () => {
    const ch = `${ID(2)}-${ID(3)}-1000`;
    test('ring, answer, talk, hang up: the same events as with the server', async () => {
      const [ana, ben] = await pair();
      expect(ana.relay.emit('audio-call', { to: ID(3), channelName: ch, isAudio: true })).toBe(true);
      await settle();
      expect(ben.got('incoming-audio-call')).toEqual([expect.objectContaining({ from: ID(2), channelName: ch, isAudio: true, callerName: 'Ana' })]);
      ben.relay.emit('update-call-status', { to: ID(2), status: 'Ringing...', channelName: ch });
      await settle();
      expect(ana.got('updated-call-status')).toEqual([{ from: ID(3), status: 'Ringing...', channelName: ch }]);
      ben.relay.emit('answer-call', { to: ID(2), channelName: ch, isAudio: true });
      await settle();
      expect(ana.got('call-accepted')).toEqual([expect.objectContaining({ callerId: ID(3), callerName: 'Ben', channelName: ch })]);
      expect(ben.got('call-accepted')).toEqual([expect.objectContaining({ callerId: ID(2), callerName: 'Ana' })]);
      expect(ana.relay.calls.isLanCall(ch)).toBe(true);
      ana.relay.rtc(ID(3), ch, { sdp: 1 });
      await settle();
      // With the address it came from: the call page connects straight to it.
      expect(ben.got('lan:rtc')).toEqual([{ from: ID(2), channelName: ch, data: { sdp: 1 }, ip: expect.stringMatching(/^192[.]168[.]43[.]/) }]);
      ana.relay.rtc(ID(3), `${ID(2)}-${ID(3)}-other`, { sdp: 2 });
      await settle();
      expect(ben.got('lan:rtc')).toHaveLength(1); // nothing about a call they are not in
      await settle(65000);
      ana.relay.emit('audio-call-end', { to: ID(3), channelName: ch });
      await settle();
      expect(ben.got('audio-call-ended')).toEqual([{ from: ID(2), channelName: ch }]);
      ben.relay.emit('audio-call-end', { to: ID(2), channelName: ch }); // both apps say it: once is enough
      await settle();
      expect(ana.got('audio-call-ended')).toEqual([]);
      const line = (phone: Phone) => phone.got('newMessage').map((e: any) => [e.updatedMessage.message, e.updatedMessage.senderId, e.updatedMessage.duration]);
      expect(line(ana)).toEqual([['Audio call ended', ID(2), expect.any(Number)]]);
      expect(line(ben)[0].slice(0, 2)).toEqual(line(ana)[0].slice(0, 2));
      expect(ana.store.forServer()).toEqual([]); // the server cannot take a call as a message
    });

    test('decline, cancel, no answer, busy', async () => {
      const [ana, ben] = await pair();
      const call = (n: number) => `${ID(2)}-${ID(3)}-${n}`;
      ana.relay.emit('video-call', { to: ID(3), channelName: call(1) });
      await settle();
      expect(ben.got('incoming-video-call')).toHaveLength(1);
      ben.relay.emit('video-call-reject', { to: ID(2), channelName: call(1) });
      await settle();
      expect(ana.got('video-call-rejected')).toEqual([expect.objectContaining({ connectId: ID(3), reason: 'declined' })]);

      ana.relay.emit('audio-call', { to: ID(3), channelName: call(2) });
      await settle();
      ana.relay.emit('audio-call-cancel', { to: ID(3), channelName: call(2) });
      await settle();
      expect(ben.got('audio-call-cancelled')).toEqual([expect.objectContaining({ connectId: ID(2), channelName: call(2) })]);
      ben.clear();
      ben.relay.emit('answer-call', { to: ID(2), channelName: call(2), isAudio: true }); // too late
      expect(ben.got('audio-call-cancelled')).toEqual([expect.objectContaining({ reason: 'ended' })]);
      expect(ben.got('call-accepted')).toEqual([]);

      ana.relay.emit('audio-call', { to: ID(3), channelName: call(3) });
      await settle(61000);
      expect(ana.got('call-not-accepted')).toEqual([expect.objectContaining({ channelName: call(3) })]);
      expect(ben.got('audio-call-cancelled').pop()).toMatchObject({ reason: 'timeout' });
      expect(ben.got('newMessage').pop().updatedMessage).toMatchObject({ callEvent: 'missed', senderId: ID(2) });
    });

    test('both call each other at the same moment: one call, and it can be answered by itself', async () => {
      const [ana, ben] = await pair();
      const a = `${ID(2)}-${ID(3)}-7`;
      const b = `${ID(3)}-${ID(2)}-7`;
      ana.relay.emit('audio-call', { to: ID(3), channelName: a });
      ben.relay.emit('audio-call', { to: ID(2), channelName: b });
      await settle(1000);
      expect(ana.got('incoming-audio-call')).toEqual([]);
      expect(ben.got('audio-call-cancelled')).toEqual([expect.objectContaining({ channelName: b, reason: 'crossed' })]);
      expect(ben.got('incoming-audio-call')).toEqual([expect.objectContaining({ channelName: a, crossed: true })]);
      ben.relay.emit('answer-call', { to: ID(2), channelName: a, isAudio: true });
      await settle();
      expect(ana.got('call-accepted')).toHaveLength(1);
      expect([ana, ben].map((one) => one.relay.calls.isLanCall(b))).toEqual([false, false]);
    });

    test('a call survives a short loss of the network and ends after a long one', async () => {
      const [ana, ben] = await pair();
      ana.relay.emit('audio-call', { to: ID(3), channelName: ch });
      await settle();
      ben.relay.emit('answer-call', { to: ID(2), channelName: ch, isAudio: true });
      await settle();
      network.cut(ben.native.ip, true);
      await settle(16000); // noticed
      expect(ana.got('audio-call-ended')).toEqual([]);
      network.cut(ben.native.ip, false);
      ana.hub.networkChanged();
      ben.hub.networkChanged();
      await settle(30000);
      expect(ana.got('audio-call-ended')).toEqual([]);
      expect(ana.relay.calls.isLanCall(ch)).toBe(true);
      network.cut(ben.native.ip, true);
      await settle(60000);
      expect(ana.got('audio-call-ended')).toHaveLength(1);
      expect(ben.got('audio-call-ended')).toHaveLength(1);
    });
  });

  describe('walkie-talkie', () => {
    test.each([[0, 1], [1, 0]])('invite, join, one talker at a time, leave (starter %i)', async (s, o) => {
      const both = await pair();
      const [ana, ben] = [both[s], both[o]];
      const [A, B] = [ana.me.profileId, ben.me.profileId];
      expect(ana.relay.emit('walkie:join', { peerId: B })).toBe(true);
      await settle();
      expect(ana.got('walkie:joined')).toHaveLength(1);
      expect(ben.got('walkie:invite')).toEqual([expect.objectContaining({ from: A, fromName: ana.me.name, autoJoin: false })]);
      // Said before the other one is in: kept for them.
      ana.relay.emit('walkie:talk', { talking: true });
      await settle();
      ana.relay.emit('walkie:audio', { to: [], seq: 1, data: 'AAAA', early: true });
      await settle();
      ben.relay.emit('walkie:join', { peerId: A });
      await settle();
      expect(ben.got('walkie:joined')[0].members).toHaveLength(1);
      expect(ben.got('walkie:audio')).toEqual([expect.objectContaining({ data: 'AAAA', backlog: true })]);
      expect(ana.got('walkie:peer-joined')).toHaveLength(1);
      // The voice links are made through the same events.
      const to = ben.got('walkie:joined')[0].members[0].socketId;
      ben.relay.emit('walkie:signal', { to, data: { offer: 1 } });
      await settle();
      expect(ana.got('walkie:signal')).toEqual([expect.objectContaining({ data: { offer: 1 }, profileId: B })]);
      ben.relay.emit('walkie:talk', { talking: true });
      await settle();
      expect(ben.got('walkie:floor-denied')).toHaveLength(1);
      ana.relay.emit('walkie:talk', { talking: false });
      await settle();
      ben.relay.emit('walkie:talk', { talking: true });
      await settle();
      expect(ana.got('walkie:floor').pop().holderProfileId).toBe(B);
      ben.relay.emit('walkie:leave', {});
      await settle();
      expect(ana.got('walkie:peer-left')).toHaveLength(1);
      ana.relay.emit('walkie:leave', {});
      await settle();
      // Next time Ben's phone joins by itself, as with the server.
      ben.clear();
      await settle(16000);
      ana.relay.emit('walkie:join', { peerId: B });
      await settle();
      expect(ben.got('walkie:invite')).toEqual([expect.objectContaining({ autoJoin: true })]);
      ben.relay.emit('walkie:join', { peerId: A, auto: true });
      await settle();
      expect(ben.got('walkie:joined')).toHaveLength(1);
      expect(ben.got('walkie:auto-denied')).toEqual([]);
    });

    test('decline, and an automatic join into nothing', async () => {
      const [ana, ben] = await pair();
      ana.relay.emit('walkie:join', { peerId: ID(3) });
      await settle();
      ben.relay.emit('walkie:decline', { to: ID(2) });
      await settle();
      expect(ana.got('walkie:declined')).toEqual([{ from: ID(3) }]);
      ana.relay.emit('walkie:leave', {});
      await settle();
      expect(ben.got('walkie:invite-cancel')).toHaveLength(1);
      ben.relay.emit('walkie:join', { peerId: ID(2), auto: true });
      expect(ben.got('walkie:auto-denied')).toEqual([{ peerId: ID(2), reason: 'off' }]);
      ben.relay.emit('walkie:auto-join', { peerId: ID(2), on: true });
      ben.relay.emit('walkie:join', { peerId: ID(2), auto: true });
      expect(ben.got('walkie:auto-denied').pop()).toEqual({ peerId: ID(2), reason: 'ended' });
    });
  });
});
