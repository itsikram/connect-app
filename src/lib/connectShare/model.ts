/**
 * Connect Share data shapes and the pure rules behind them (tested in
 * __tests__/connectShareModel.test.ts). engine.ts holds the live state.
 */

export type Person = {
  profileId: string;
  name: string;
  profilePic?: string;
  username?: string;
  verified?: boolean;
};

export type LanInfo = { ips: string[]; port: number; key: string };

export type Source = 'server' | 'lan' | 'nfc';

/** A phone near this one with Connect Share open. */
export type NearbyDevice = Person & {
  /** The receiver's key: the same phone found by the server, the Wi-Fi and NFC. */
  key: string;
  /** Socket id on the server, when the server knows it. */
  deviceId?: string;
  deviceName: string;
  platform: string;
  own: boolean;
  connect: boolean;
  sameSubnet: boolean;
  lan: LanInfo | null;
  sources: Source[];
  /** checking, yes (can send over the local network now) or no (another network). */
  reach: 'checking' | 'yes' | 'no';
  ip?: string;
};

export type ServerDevice = Person & {
  deviceId: string;
  deviceName: string;
  platform: string;
  own: boolean;
  connect: boolean;
  sameSubnet: boolean;
  lan: LanInfo | null;
};

export type LanPeer = Person & {
  ip: string;
  port: number;
  key: string;
  deviceName: string;
  platform: string;
  instance: string;
  seenAt: number;
};

export type NfcPeer = Person & { deviceName: string; lan: LanInfo; seenAt: number };

export type ProbeResult = { reach: 'yes' | 'no'; ip?: string; at: number };

export type FileKind = 'image' | 'video' | 'audio' | 'pdf' | 'apk' | 'archive' | 'doc' | 'other';

export type ShareFile = { id: string; uri: string; name: string; size: number; mime: string };

export type TransferStatus =
  | 'waiting'
  | 'transferring'
  | 'delivering'
  | 'done'
  | 'declined'
  | 'failed'
  | 'cancelled'
  | 'expired';

export type TransferFile = { name: string; size: number; mime: string; uri?: string | null; done?: number };

export type Transfer = {
  tid: string;
  direction: 'send' | 'receive';
  via: 'lan' | 'live';
  peer: Person & { deviceName?: string };
  files: TransferFile[];
  total: number;
  bytes: number;
  speed: number;
  status: TransferStatus;
  error?: string;
  byPeer?: boolean;
  nfc?: boolean;
  startedAt: number;
  endedAt?: number;
};

export type Incoming = {
  tid: string;
  via: 'lan' | 'live';
  from: Person & { deviceName?: string };
  files: TransferFile[];
  total: number;
  nfc?: boolean;
  /** null while the server is asked; false when it could not vouch for the sender. */
  verified: boolean | null;
  /** The address the offer came from (nearby only). */
  ip?: string;
  at: number;
};

export const LAN_PEER_TTL_MS = 9000;
export const NFC_PEER_TTL_MS = 3 * 60 * 1000;

export const isFinished = (status: TransferStatus) =>
  status === 'done' || status === 'declined' || status === 'failed' || status === 'cancelled' || status === 'expired';

const KIB = 1024;

export function formatBytes(bytes: number): string {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < KIB) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let n = value / KIB;
  let unit = 0;
  while (n >= KIB && unit < units.length - 1) {
    n /= KIB;
    unit += 1;
  }
  return `${n >= 100 || unit === 0 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')} ${units[unit]}`;
}

export const formatSpeed = (bytesPerSecond: number) => `${formatBytes(bytesPerSecond)}/s`;

/** "12 s left", "3 min left", or '' when it cannot be told yet. */
export function formatEta(remaining: number, bytesPerSecond: number): string {
  if (!(bytesPerSecond > 0) || !(remaining > 0)) return '';
  const seconds = Math.ceil(remaining / bytesPerSecond);
  if (seconds < 60) return `${seconds} s left`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min left`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min left`;
}

export function fileKind(mime: string, name = ''): FileKind {
  const type = String(mime || '').toLowerCase();
  const ext = String(name).toLowerCase().split('.').pop() || '';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (type === 'application/vnd.android.package-archive' || ext === 'apk') return 'apk';
  if (/zip|rar|7z|tar|gzip/.test(type) || ['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archive';
  if (/word|excel|sheet|presentation|powerpoint|text|document|csv|json/.test(type)) return 'doc';
  if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'odt', 'rtf'].includes(ext)) return 'doc';
  return 'other';
}

export function summarizeFiles(files: { mime: string; name: string }[]): string {
  if (!files.length) return 'No files';
  const kinds = new Set(files.map((f) => fileKind(f.mime, f.name)));
  const noun =
    kinds.size === 1 && kinds.has('image')
      ? 'photo'
      : kinds.size === 1 && kinds.has('video')
        ? 'video'
        : kinds.size === 2 && kinds.has('image') && kinds.has('video')
          ? 'item'
          : 'file';
  return files.length === 1 ? files[0].name : `${files.length} ${noun}s`;
}

const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** Random letters and digits, from the system's secure source where JavaScript has one. */
export function randomText(length: number): string {
  const source = (globalThis as any).crypto;
  const bytes = new Uint8Array(length);
  let out = '';
  while (out.length < length) {
    if (source?.getRandomValues) source.getRandomValues(bytes);
    else for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    for (const byte of bytes) {
      // Bytes past the last full round of letters would make some letters likelier.
      if (byte < 256 - (256 % ID_CHARS.length) && out.length < length) out += ID_CHARS[byte % ID_CHARS.length];
    }
  }
  return out;
}

export const newTid = (random: (length: number) => string = randomText) => `cs${random(18)}`;

export const newKey = (length = 16, random: (length: number) => string = randomText) => random(length);

export const APP_FILE_MIME = 'application/vnd.android.package-archive';

/** An Android app, by its name or its type: either one makes a phone offer to install it. */
export const isAppFile = (name: string, mime: string) =>
  /\.apk$/i.test(String(name).trim()) || /android\.package-archive/i.test(String(mime));

/** Offers waiting for an answer at once; more are declined. */
export const MAX_INCOMING = 5;
const MAX_OFFER_FILES = 500;
const MAX_FILE_BYTES = 2 ** 40;

/**
 * A word from another phone, made safe to show: not too long, and without the
 * characters that turn text around ("photo_gpj.apk" would read "photo_kpa.jpg").
 */
export const plainText = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.slice(0, 2000).replace(/[\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '';

/** The file list of an offer; an app always ends in .apk. Null when it is not a list of files. */
export function offeredFiles(raw: unknown): TransferFile[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_OFFER_FILES) return null;
  const files: TransferFile[] = [];
  for (const item of raw) {
    const size = Number(item?.size) || 0;
    if (size < 0 || size > MAX_FILE_BYTES) return null;
    const mime = plainText(item?.mime, 120);
    const name = plainText(item?.name, 2000);
    if (isAppFile(name, mime)) {
      files.push({ name: `${name.replace(/\.apk$/i, '').slice(0, 200) || 'app'}.apk`, size, mime: APP_FILE_MIME });
    } else files.push({ name: name.slice(0, 200) || 'file', size, mime });
  }
  return files;
}

export const firstName = (name: string) => String(name || '').trim().split(/\s+/)[0] || 'Someone';

/** The short NFC card this phone hands out while it can receive. */
export function makeTicket(input: { profileId: string; name: string; deviceName: string; ips: string[]; port: number; key: string }) {
  return JSON.stringify({
    v: 1,
    p: input.profileId,
    n: String(input.name || '').slice(0, 24),
    d: String(input.deviceName || '').slice(0, 24),
    i: input.ips.slice(0, 3),
    o: input.port,
    k: input.key,
  });
}

export function parseTicket(ticket: any): NfcPeer | null {
  if (!ticket || ticket.v !== 1 || typeof ticket.k !== 'string' || !Array.isArray(ticket.i)) return null;
  const port = Number(ticket.o);
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || !ticket.k || ticket.k.length > 64) return null;
  return {
    profileId: plainText(ticket.p, 64),
    name: plainText(ticket.n, 80) || 'Someone',
    deviceName: plainText(ticket.d, 48) || 'Phone',
    lan: { ips: ticket.i.map(String).slice(0, 3), port, key: ticket.k },
    seenAt: Date.now(),
  };
}

/** The server knows whose phone this is. The Wi-Fi and NFC only repeat what a phone says about itself. */
export const isVouched = (device: Pick<NearbyDevice, 'sources'>) => device.sources.includes('server');

/** The same phone again: one of its known addresses goes first. False when the claim names another address. */
function confirmAddress(device: NearbyDevice, claim: LanInfo, source: Source): boolean {
  const known = device.lan;
  const ip = known && known.port === claim.port ? claim.ips.find((one) => known.ips.includes(one)) : undefined;
  if (!known || !ip) return false;
  device.lan = { ...known, ips: [ip, ...known.ips.filter((one) => one !== ip)] };
  if (!device.sources.includes(source)) device.sources.push(source);
  return true;
}

/**
 * One list from the three ways phones find each other. The same phone (same
 * receiver key) found twice is one entry. Anyone on the Wi-Fi can read a key
 * and repeat it, so a broadcast never adds an address to a phone the server
 * or a tap told us about: from another address it is an entry of its own,
 * known only by what it says about itself.
 */
export function mergeNearby(input: {
  myProfileId: string;
  server: ServerDevice[];
  lan: LanPeer[];
  nfc: NfcPeer[];
  probes: Map<string, ProbeResult> | Record<string, ProbeResult>;
  now?: number;
}): NearbyDevice[] {
  const now = input.now ?? Date.now();
  const probeOf = (key: string): ProbeResult | undefined =>
    input.probes instanceof Map ? input.probes.get(key) : (input.probes as Record<string, ProbeResult>)[key];
  const byKey = new Map<string, NearbyDevice>();
  for (const d of input.server) {
    const key = d.lan?.key || `server:${d.deviceId}`;
    byKey.set(key, {
      profileId: d.profileId,
      name: d.name,
      profilePic: d.profilePic,
      username: d.username,
      verified: d.verified,
      key,
      deviceId: d.deviceId,
      deviceName: d.deviceName || 'Phone',
      platform: d.platform || '',
      own: Boolean(d.own),
      connect: Boolean(d.connect),
      sameSubnet: Boolean(d.sameSubnet),
      lan: d.lan,
      sources: ['server'],
      reach: 'checking',
    });
  }
  // The tapped phone before the broadcasts: its address came from the phone itself.
  for (const n of input.nfc) {
    if (now - n.seenAt > NFC_PEER_TTL_MS) continue;
    const existing = byKey.get(n.lan.key);
    if (existing && confirmAddress(existing, n.lan, 'nfc')) continue;
    const key = existing ? `${n.lan.key}@nfc` : n.lan.key;
    byKey.set(key, {
      profileId: n.profileId,
      name: n.name,
      profilePic: n.profilePic,
      key,
      deviceName: n.deviceName,
      platform: 'android',
      own: false,
      connect: false,
      sameSubnet: false,
      lan: n.lan,
      sources: ['nfc'],
      reach: 'checking',
    });
  }
  for (const p of input.lan) {
    if (now - p.seenAt > LAN_PEER_TTL_MS || !p.key) continue;
    const claim: LanInfo = { ips: [p.ip], port: p.port, key: p.key };
    const tapped = byKey.get(`${p.key}@nfc`);
    if (tapped && confirmAddress(tapped, claim, 'lan')) continue;
    const existing = byKey.get(p.key);
    if (existing && confirmAddress(existing, claim, 'lan')) {
      existing.sameSubnet = true;
      continue;
    }
    const key = existing ? `${p.key}@${p.ip}:${p.port}` : p.key;
    byKey.set(key, {
      profileId: p.profileId,
      name: p.name || 'Someone',
      profilePic: p.profilePic,
      key,
      deviceName: p.deviceName || 'Phone',
      platform: p.platform || '',
      own: false,
      connect: false,
      sameSubnet: true,
      lan: claim,
      sources: ['lan'],
      reach: 'checking',
    });
  }
  const list = [...byKey.values()].map((device) => {
    const probe = probeOf(device.key);
    if (!device.lan) return { ...device, reach: 'no' as const };
    if (!probe) return device;
    return { ...device, reach: probe.reach, ip: probe.ip };
  });
  const rank = (d: NearbyDevice) => (d.reach === 'yes' ? 0 : d.reach === 'checking' ? 1 : 2);
  return list.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Number(b.own) - Number(a.own) ||
      Number(b.connect) - Number(a.connect) ||
      Number(isVouched(b)) - Number(isVouched(a)) ||
      a.name.localeCompare(b.name),
  );
}

/** The order to try a phone's addresses: one in our own subnet first. */
export function orderAddresses(ips: string[], mine: { ip: string; prefix: number }[]): string[] {
  const toInt = (ip: string) => ip.split('.').reduce((n, part) => n * 256 + (Number(part) || 0), 0);
  const inMine = (ip: string) =>
    mine.some(({ ip: own, prefix }) => {
      const size = 2 ** (32 - Math.min(32, Math.max(8, prefix || 24)));
      return Math.floor(toInt(ip) / size) === Math.floor(toInt(own) / size);
    });
  return [...ips].sort((a, b) => Number(inMine(b)) - Number(inMine(a)));
}

/** What went wrong, in words for people. */
export function statusText(t: Pick<Transfer, 'status' | 'direction' | 'via' | 'error' | 'byPeer'>): string {
  const sending = t.direction === 'send';
  switch (t.status) {
    case 'waiting':
      return sending ? 'Waiting for them to accept' : 'Starting';
    case 'transferring':
      return sending ? 'Sending' : 'Receiving';
    case 'delivering':
      return 'Delivering';
    case 'done':
      return sending ? 'Sent' : 'Received';
    case 'declined':
      return t.error === 'busy' ? 'They are busy right now' : 'Declined';
    case 'expired':
      return sending ? 'No answer' : 'Missed';
    case 'cancelled':
      return t.byPeer ? (sending ? 'Stopped by them' : 'Stopped by the sender') : 'Cancelled';
    case 'failed':
      if (t.error === 'unreachable') return 'Not on the same network';
      if (t.error === 'storage') return 'Not enough storage';
      if (t.error === 'key') return 'Their Share screen restarted';
      if (t.error === 'offline') return 'They went offline';
      if (t.error === 'not_connected') return 'Only connects can get live shares';
      if (t.error === 'too_big') return 'Too big to send live';
      if (t.error === 'source') return 'A file could not be read';
      return t.via === 'live' ? 'Connection to the server was lost' : 'Wi-Fi connection was lost';
    default:
      return '';
  }
}
