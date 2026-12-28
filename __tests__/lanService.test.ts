/**
 * Two whole apps on one Wi-Fi without internet: the real `lan` object and the
 * app's real live events (services/socketService), each phone with its own
 * copy of the code, joined by a network in memory.
 */
import { createLanNet } from './helpers/lanNet';

const ANA = { profileId: '64b0000000000000000000a1', name: 'Ana', pic: '' };
const BEN = { profileId: '64b0000000000000000000b2', name: 'Ben', pic: '' };
const settle = (ms = 40) => jest.advanceTimersByTimeAsync(ms);

const phoneOn = (network: ReturnType<typeof createLanNet>, ip: string) => {
  const secure = new Map<string, string>();
  const disk = new Map<string, string>();
  const state = { online: false, sent: [] as any[], keepAlive: [] as any[] };
  let app: any;
  jest.isolateModules(() => {
    jest.doMock('../src/lib/lan/native', () => ({ lanLinkNative: { ...network.phone(ip), keepAlive: (...args: any[]) => state.keepAlive.push(args) } }));
    jest.doMock('@react-native-async-storage/async-storage', () => ({
      __esModule: true,
      default: { getItem: async (k: string) => disk.get(k) ?? null, setItem: async (k: string, v: string) => void disk.set(k, v), removeItem: async (k: string) => void disk.delete(k) },
    }));
    jest.doMock('../src/socket/socket', () => ({ initializeSocket: jest.fn(), getSocket: () => null, disconnectSocket: jest.fn() }));
    jest.doMock('../src/lib/pushTokenStorage', () => ({ thisPhonesPushToken: async () => '' }));
    jest.doMock('../src/lib/api', () => ({ __esModule: true, default: { post: jest.fn() } }));
    jest.doMock('../src/lib/activeChat', () => ({ getActiveChat: () => null }));
    jest.doMock('../src/lib/chatUpload', () => ({ uploadChatFile: jest.fn(async () => 'https://files.test/x') }));
    jest.doMock('../src/lib/chatRowActions', () => ({ onChatForgotten: jest.fn() }));
    jest.doMock('../src/lib/connectShare/native', () => ({ native: { randomText: (n: number) => 'x'.repeat(n) } }));
    jest.doMock('../src/lib/ludo/lan/network', () => ({ lanAddresses: async () => [{ ip, prefix: 24 }] }));
    jest.doMock('../src/lib/lan/phoneFiles', () => ({ phoneFiles: {}, placeNow: (uri: string) => uri }));
    jest.doMock('expo-secure-store', () => ({
      AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
      getItemAsync: async (k: string) => secure.get(k) ?? null,
      setItemAsync: async (k: string, v: string) => void secure.set(k, v),
    }));
    const { lan } = require('../src/lib/lan/service');
    const socket = require('../src/services/socketService').default;
    const line = require('../src/lib/lan/line');
    const join = require('../src/lib/agoraJoin');
    app = { lan, socket, line, join };
  });
  const got: [string, any][] = [];
  ['newMessage', 'messageSent', 'messageDelivered', 'typing', 'incoming-audio-call', 'call-accepted', 'audio-call-ended', 'walkie:invite', 'walkie:joined'].forEach((event) =>
    app.socket.on(event, (data: any) => got.push([event, data])),
  );
  return { ...app, state, got: (event: string) => got.filter(([one]) => one === event).map(([, data]) => data) };
};

const link = async (ana: any, ben: any) => {
  await Promise.all([ana.lan.start(ANA), ben.lan.start(BEN)]);
  [ana, ben].forEach((one) => (one.lan.setServerOnline(false), one.lan.setShown(true), one.lan.setBrowsing(true)));
  await settle(12000);
};

jest.setTimeout(60000); // two copies of the app's code are loaded
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('compare once, then chat, call and walkie-talkie; known again after a restart', async () => {
  const network = createLanNet();
  const ana = phoneOn(network, '192.168.1.2');
  const ben = phoneOn(network, '192.168.1.3');
  await link(ana, ben);
  const seen = ana.lan.getStatus().remotes[0];
  expect(seen).toMatchObject({ person: { name: 'Ben' }, linked: false });
  expect(ana.lan.viaLan(BEN.profileId)).toBe(false); // seeing somebody is not knowing them

  ana.lan.ask(seen.key);
  await settle();
  const [mine, theirs] = [ana, ben].map((one) => one.lan.getStatus().remotes[0]);
  expect(mine.pairing).toBe('asking');
  expect(theirs.pairing).toBe('asked');
  expect(mine.code).toMatch(/^\d{4}$/);
  expect(theirs.code).toBe(mine.code);
  ana.lan.answer(mine.key, true);
  ben.lan.answer(theirs.key, true);
  await settle(200);
  expect(ana.lan.viaLan(BEN.profileId)).toBe(true);
  expect(ben.line.viaLan(ANA.profileId)).toBe(true); // what the walkie-talkie and the calls ask

  // Chat, as the chat screen sends it.
  ana.socket.emit('sendMessage', { senderId: ANA.profileId, receiverId: BEN.profileId, message: 'Hi without internet', tempId: 't1' });
  await settle(100);
  expect(ben.got('newMessage')).toHaveLength(1);
  expect(JSON.stringify(ben.got('newMessage'))).toContain('Hi without internet');
  expect(ben.lan.had('t1')).toBe(true);
  expect(await ben.lan.messagesWith(ANA.profileId)).toHaveLength(1);

  // A call: local from the moment it is placed, nothing asked of the server.
  const ch = `${ANA.profileId}-${BEN.profileId}-7`;
  expect(ana.line.isLocalCall(ch)).toBe(false); // could still be one of the server
  ana.socket.startAudioCall(BEN.profileId, ch);
  expect(ana.line.isLocalCall(ch)).toBe(true);
  await expect(ana.join.prefetchAgoraJoin(ch, 5)).resolves.toEqual({ appId: 'local', token: '', channelName: ch, uid: 5 });
  await settle(100);
  expect(ben.line.isLocalCall(ch)).toBe(true); // it rings: he knows it as well
  expect(ben.got('incoming-audio-call')).toEqual([expect.objectContaining({ from: ANA.profileId, channelName: ch, callerName: 'Ana' })]);
  ben.socket.answerAudioCall(ANA.profileId, ch);
  await settle(100);
  expect(ana.got('call-accepted')).toHaveLength(1);
  const signals: any[] = [];
  const off = ben.line.onCallSignal((signal: any) => signals.push(signal));
  ana.line.sendCallSignal(ch, { t: 'hello' });
  await settle(50);
  expect(signals).toEqual([{ from: ANA.profileId, channelName: ch, data: { t: 'hello' }, ip: '192.168.1.2' }]);
  off();
  ana.line.sendCallSignal(ch, { t: 'hello' });
  await settle(50);
  expect(signals).toHaveLength(1);
  ana.socket.emit('audio-call-end', { to: BEN.profileId, channelName: ch });
  await settle(100);
  expect(ben.got('audio-call-ended')).toHaveLength(1);

  // Walkie-talkie.
  ana.socket.emit('walkie:join', { peerId: BEN.profileId });
  await settle(100);
  expect(ben.got('walkie:invite')).toEqual([expect.objectContaining({ from: ANA.profileId, channel: 'nearby' })]);

  // The server is back, too briefly gone for the app to see it: it gets the chat at once.
  const emit = jest.fn();
  ana.socket.socket = { connected: true, emit, on: jest.fn(), off: jest.fn() };
  ana.socket.deliver('connect');
  await settle(100);
  expect(emit).toHaveBeenCalledWith('sendMessage', expect.objectContaining({ tempId: 't1' }), expect.any(Function));
  ana.socket.socket = null;

  // Nothing readable went over the air.
  expect(network.wire.join('')).not.toContain('without internet');

  // Closed and opened again: they know each other.
  ana.lan.stop();
  await settle(500);
  expect(ana.lan.viaLan(BEN.profileId)).toBe(false);
  expect(ana.line.isLocalCall(ch)).toBe(false);
  await ana.lan.start(ANA);
  ana.lan.setServerOnline(false);
  ana.lan.setShown(true);
  await settle(15000);
  expect(ana.lan.viaLan(BEN.profileId)).toBe(true);
  expect(ana.lan.knownPeople()).toEqual([expect.objectContaining({ profileId: BEN.profileId })]);
  ana.lan.stop();
  ben.lan.stop();
});

test('a "no" on either phone leaves them strangers, and another account knows nobody', async () => {
  const network = createLanNet();
  const ana = phoneOn(network, '192.168.1.2');
  const ben = phoneOn(network, '192.168.1.3');
  await link(ana, ben);
  ana.lan.ask(ana.lan.getStatus().remotes[0].key);
  await settle();
  ana.lan.answer(ana.lan.getStatus().remotes[0].key, true);
  ben.lan.answer(ben.lan.getStatus().remotes[0].key, false);
  await settle(200);
  expect(ana.lan.viaLan(BEN.profileId) || ben.lan.viaLan(ANA.profileId)).toBe(false);
  ana.socket.emit('sendMessage', { senderId: ANA.profileId, receiverId: BEN.profileId, message: 'Hi', tempId: 't2' });
  await settle(100);
  expect(ben.got('newMessage')).toHaveLength(0);
  expect(ana.lan.knownPeople()).toEqual([]);
  ana.lan.stop();
  ben.lan.stop();
});
