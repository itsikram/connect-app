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
  isVouched,
  makeTicket,
  mergeNearby,
  newKey,
  newTid,
  offeredFiles,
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
  // The phone's own secure random source is used when it is handed in.
  expect(newTid((n) => 'z'.repeat(n))).toBe(`cs${'z'.repeat(18)}`);
  expect(newKey(16, (n) => 'y'.repeat(n))).toBe('y'.repeat(16));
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
  expect(parseTicket({ v: 1, k: 'x', i: [], o: 70000 })).toBeNull();
  expect(parseTicket({ v: 1, k: 'x'.repeat(65), i: [], o: 1 })).toBeNull();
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
  const both = server({ connect: true, lan: { ips: ['192.168.1.20', '192.168.1.21'], port: 53317, key: 'key2' } });
  const list = mergeNearby({ myProfileId: 'me', server: [both], lan: [lan()], nfc: [], probes: {}, now: 2000 });
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ key: 'key2', connect: true, sources: ['server', 'lan'], reach: 'checking' });
  // The address the broadcast came from is tried first.
  expect(list[0].lan?.ips).toEqual(['192.168.1.21', '192.168.1.20']);
});

test('a broadcast that repeats a friend\'s key from another address does not get their files', () => {
  const list = mergeNearby({
    myProfileId: 'me',
    server: [server({ connect: true })],
    lan: [lan({ ip: '192.168.1.66' }), lan({ ip: '192.168.1.20', port: 4444 })],
    nfc: [],
    probes: {},
    now: 2000,
  });
  // Bina as the server knows her, at her own address only.
  expect(list[0]).toMatchObject({ key: 'key2', connect: true, sources: ['server'], lan: { ips: ['192.168.1.20'], port: 53317 } });
  // The others are phones of their own that nobody vouches for.
  expect(list.slice(1).map((d) => [d.lan?.ips, d.lan?.port, d.connect, isVouched(d)])).toEqual([
    [['192.168.1.66'], 53317, false, false],
    [['192.168.1.20'], 4444, false, false],
  ]);
  expect(new Set(list.map((d) => d.key)).size).toBe(3);
});

test('a phone that only says it is mine is not "your other phone"', () => {
  const nfc = { profileId: 'me', name: 'Me', deviceName: 'Fake', lan: { ips: ['10.0.0.3'], port: 1, key: 'key3' }, seenAt: 1000 };
  const list = mergeNearby({ myProfileId: 'me', server: [], lan: [lan({ profileId: 'me', name: 'Me' })], nfc: [nfc], probes: {}, now: 2000 });
  expect(list.map((d) => [d.own, d.connect, isVouched(d)])).toEqual([
    [false, false, false],
    [false, false, false],
  ]);
});

test('a tapped phone keeps the address it gave, whatever is broadcast', () => {
  const nfc = { profileId: 'p2', name: 'Bina', deviceName: 'Galaxy', lan: { ips: ['192.168.1.20'], port: 53317, key: 'key2' }, seenAt: 1000 };
  const at = (input: { server?: ServerDevice[]; lan: LanPeer[] }) =>
    mergeNearby({ myProfileId: 'me', server: [], nfc: [nfc], probes: {}, now: 2000, ...input }).find((d) => d.sources.includes('nfc'));
  expect(at({ lan: [lan({ ip: '192.168.1.66' })] })).toMatchObject({ key: 'key2', sources: ['nfc'], lan: { ips: ['192.168.1.20'] } });
  expect(at({ lan: [lan({ ip: '192.168.1.20' })] })).toMatchObject({ sources: ['nfc', 'lan'], lan: { ips: ['192.168.1.20'] } });
  expect(at({ server: [server()], lan: [] })).toMatchObject({ key: 'key2', sources: ['server', 'nfc'] });
  // The server still has the address of the network they left.
  const moved = at({ server: [server({ lan: { ips: ['10.9.9.9'], port: 53317, key: 'key2' } })], lan: [lan({ ip: '192.168.1.20' })] });
  expect(moved).toMatchObject({ key: 'key2@nfc', sources: ['nfc', 'lan'], lan: { ips: ['192.168.1.20'], key: 'key2' } });
});

test('an app cannot be dressed up as a photo in an offer', () => {
  const apk = 'application/vnd.android.package-archive';
  expect(offeredFiles([{ name: 'beach.jpg', size: 5, mime: apk }])).toEqual([{ name: 'beach.jpg.apk', size: 5, mime: apk }]);
  expect(offeredFiles([{ name: 'beach.APK ', size: 5, mime: 'image/jpeg' }])).toEqual([{ name: 'beach.apk', size: 5, mime: apk }]);
  // Right-to-left override: shown as "photo_kpa.jpg" without the cleaning.
  expect(offeredFiles([{ name: 'photo_\u202egpj.apk', size: 5, mime: 'image/jpeg' }])).toEqual([{ name: 'photo_gpj.apk', size: 5, mime: apk }]);
  const long = offeredFiles([{ name: `${'a'.repeat(500)}.apk`, size: 5, mime: 'image/jpeg' }]);
  expect(long?.[0].name).toMatch(/^a{200}\.apk$/);
  // Ordinary files stay as they are, also in Bangla and Arabic.
  const normal = [
    { name: 'notes.pdf', size: 5000, mime: 'application/pdf' },
    { name: '\u099b\u09ac\u09bf \u09e7.jpg', size: 0, mime: 'image/jpeg' },
    { name: '\u0635\u0648\u0631\u0629.png', size: 7, mime: 'image/png' },
  ];
  expect(offeredFiles(normal)).toEqual(normal);
});

test('an offer that is not a sane list of files is refused', () => {
  const file = { name: 'a.jpg', size: 1, mime: 'image/jpeg' };
  expect(offeredFiles(undefined)).toBeNull();
  expect(offeredFiles([])).toBeNull();
  expect(offeredFiles({ length: 1, 0: file })).toBeNull();
  expect(offeredFiles(Array(501).fill(file))).toBeNull();
  expect(offeredFiles([{ ...file, size: -1 }])).toBeNull();
  expect(offeredFiles([{ ...file, size: 9e18 }])).toBeNull();
  expect(offeredFiles([null, { name: 7, size: 'x', mime: {} }])).toEqual([
    { name: 'file', size: 0, mime: '' },
    { name: 'file', size: 0, mime: '' },
  ]);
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
