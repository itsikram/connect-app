// Connect Share's pure rules (src/lib/connectShare/model.ts): sizes and
// times in words, file kinds, the NFC card, and one nearby list from the
// server, the Wi-Fi broadcast and NFC.
import {
  LAN_PEER_TTL_MS,
  NFC_PEER_TTL_MS,
  fileKind,
  firstName,
  formatBytes,
  formatEta,
  formatSpeed,
  isFinished,
  makeTicket,
  mergeNearby,
  newKey,
  newTid,
  orderAddresses,
  parseTicket,
  statusText,
  summarizeFiles,
  type LanPeer,
  type ServerDevice,
} from '../src/lib/connectShare/model';

test('sizes, speeds and time left in words', () => {
  expect(formatBytes(0)).toBe('0 B');
  expect(formatBytes(512)).toBe('512 B');
  expect(formatBytes(1536)).toBe('2 KB'); // whole KB, decimals from MB up
  expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
  expect(formatBytes(10 * 1024 * 1024)).toBe('10 MB');
  expect(formatBytes(150 * 1024 * 1024)).toBe('150 MB');
  expect(formatBytes(2.25 * 1024 ** 3)).toBe('2.3 GB');
  expect(formatBytes(-5)).toBe('0 B');
  expect(formatSpeed(3 * 1024 * 1024)).toBe('3 MB/s');
  expect(formatEta(10 * 1024 * 1024, 1024 * 1024)).toBe('10 s left');
  expect(formatEta(300 * 1024 * 1024, 1024 * 1024)).toBe('5 min left');
  expect(formatEta(5000 * 1024 * 1024, 1024 * 1024)).toBe('1 h 23 min left');
  expect(formatEta(100, 0)).toBe('');
  expect(formatEta(0, 100)).toBe('');
});

test('file kinds from the type or the name', () => {
  expect(fileKind('image/jpeg', 'a.jpg')).toBe('image');
  expect(fileKind('video/mp4')).toBe('video');
  expect(fileKind('audio/mpeg')).toBe('audio');
  expect(fileKind('application/octet-stream', 'report.PDF')).toBe('pdf');
  expect(fileKind('', 'app.apk')).toBe('apk');
  expect(fileKind('application/zip', 'x')).toBe('archive');
  expect(fileKind('', 'notes.docx')).toBe('doc');
  expect(fileKind('', 'thing.bin')).toBe('other');
});

test('summaries name one file or count them', () => {
  const photo = { mime: 'image/png', name: 'a.png' };
  const video = { mime: 'video/mp4', name: 'b.mp4' };
  const pdf = { mime: 'application/pdf', name: 'c.pdf' };
  expect(summarizeFiles([])).toBe('No files');
  expect(summarizeFiles([pdf])).toBe('c.pdf');
  expect(summarizeFiles([photo, photo])).toBe('2 photos');
  expect(summarizeFiles([video, video, video])).toBe('3 videos');
  expect(summarizeFiles([photo, video])).toBe('2 items');
  expect(summarizeFiles([photo, pdf])).toBe('2 files');
});

test('ids, keys and first names', () => {
  const tid = newTid();
  expect(tid).toMatch(/^cs[A-Za-z0-9]{18}$/);
  expect(newTid()).not.toBe(tid);
  expect(newKey(16)).toHaveLength(16);
  expect(firstName('  Md Ikram ')).toBe('Md');
  expect(firstName('')).toBe('Someone');
});

test('the NFC card goes there and back, and junk is refused', () => {
  const ticket = makeTicket({
    profileId: 'p1',
    name: 'A very long name that will not fit on a card',
    deviceName: 'Pixel 9',
    ips: ['192.168.1.5', '10.0.0.2', '172.16.0.9', '192.168.43.1'],
    port: 53317,
    key: 'k'.repeat(16),
  });
  expect(ticket.length).toBeLessThan(230);
  const peer = parseTicket(JSON.parse(ticket));
  expect(peer).toMatchObject({
    profileId: 'p1',
    name: 'A very long name that wi',
    deviceName: 'Pixel 9',
    lan: { ips: ['192.168.1.5', '10.0.0.2', '172.16.0.9'], port: 53317, key: 'k'.repeat(16) },
  });
  expect(parseTicket(null)).toBeNull();
  expect(parseTicket({ v: 2, k: 'x', i: [], o: 1 })).toBeNull();
  expect(parseTicket({ v: 1, k: 'x', i: [], o: 0 })).toBeNull();
  expect(parseTicket({ v: 1, k: 'x', i: 'nope', o: 1 })).toBeNull();
});

const server = (over: Partial<ServerDevice> = {}): ServerDevice => ({
  profileId: 'p2',
  name: 'Bina',
  deviceId: 'sock2',
  deviceName: 'Galaxy',
  platform: 'android',
  own: false,
  connect: false,
  sameSubnet: true,
  lan: { ips: ['192.168.1.20'], port: 53317, key: 'key2' },
  ...over,
});
const lan = (over: Partial<LanPeer> = {}): LanPeer => ({
  profileId: 'p2',
  name: 'Bina',
  ip: '192.168.1.21',
  port: 53317,
  key: 'key2',
  deviceName: 'Galaxy',
  platform: 'android',
  instance: 'i2',
  seenAt: 1000,
  ...over,
});

test('the same phone found by the server and the Wi-Fi is one entry', () => {
  const list = mergeNearby({ myProfileId: 'me', server: [server({ connect: true })], lan: [lan()], nfc: [], probes: {}, now: 2000 });
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ key: 'key2', connect: true, sources: ['server', 'lan'], reach: 'checking' });
  // The address the broadcast came from is tried first.
  expect(list[0].lan?.ips).toEqual(['192.168.1.21', '192.168.1.20']);
});

test('old broadcasts and NFC taps are dropped', () => {
  const now = 1000 + LAN_PEER_TTL_MS + 1;
  expect(mergeNearby({ myProfileId: 'me', server: [], lan: [lan()], nfc: [], probes: {}, now })).toEqual([]);
  const nfc = { profileId: 'p3', name: 'Chand', deviceName: 'Redmi', lan: { ips: ['10.0.0.3'], port: 1, key: 'key3' }, seenAt: 0 };
  expect(mergeNearby({ myProfileId: 'me', server: [], lan: [], nfc: [nfc], probes: {}, now: NFC_PEER_TTL_MS - 1 })).toHaveLength(1);
  expect(mergeNearby({ myProfileId: 'me', server: [], lan: [], nfc: [nfc], probes: {}, now: NFC_PEER_TTL_MS + 1 })).toEqual([]);
});

test('reachable phones come first, then my own, then connects', () => {
  const list = mergeNearby({
    myProfileId: 'me',
    server: [
      server({ profileId: 'a', name: 'Zed', deviceId: 's1', lan: { ips: ['192.168.1.2'], port: 1, key: 'ka' } }),
      server({ profileId: 'b', name: 'Amy', deviceId: 's2', connect: true, lan: { ips: ['192.168.1.3'], port: 1, key: 'kb' } }),
      server({ profileId: 'me', name: 'Me', deviceId: 's3', own: true, lan: { ips: ['192.168.1.4'], port: 1, key: 'kc' } }),
      server({ profileId: 'd', name: 'Dee', deviceId: 's4', lan: null }),
    ],
    lan: [],
    nfc: [],
    probes: new Map([
      ['ka', { reach: 'yes' as const, ip: '192.168.1.2', at: 1 }],
      ['kb', { reach: 'no' as const, at: 1 }],
    ]),
    now: 2000,
  });
  expect(list.map((d) => [d.name, d.reach])).toEqual([
    ['Zed', 'yes'],
    ['Me', 'checking'],
    ['Amy', 'no'],
    ['Dee', 'no'],
  ]);
  expect(list[0].ip).toBe('192.168.1.2');
});

test('an address in my own subnet is tried first', () => {
  expect(orderAddresses(['10.0.0.5', '192.168.43.7', '192.168.1.9'], [{ ip: '192.168.43.1', prefix: 24 }])).toEqual([
    '192.168.43.7',
    '10.0.0.5',
    '192.168.1.9',
  ]);
});

test('statuses in words for people', () => {
  const t = (over: any) => statusText({ status: 'failed', direction: 'send', via: 'lan', ...over });
  expect(t({ status: 'waiting' })).toBe('Waiting for them to accept');
  expect(t({ status: 'done', direction: 'receive' })).toBe('Received');
  expect(t({ status: 'cancelled', byPeer: true })).toBe('Stopped by them');
  expect(t({ error: 'unreachable' })).toBe('Not on the same network');
  expect(t({ error: 'source' })).toBe('A file could not be read');
  expect(t({ via: 'live' })).toBe('Connection to the server was lost');
  expect(isFinished('delivering')).toBe(false);
  expect(isFinished('expired')).toBe(true);
});
