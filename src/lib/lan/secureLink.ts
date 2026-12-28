// A private line between two phones on one network. The connection itself is
// plain text lines over TCP (native.ts); this makes sure nobody else on the
// Wi-Fi can read it, change it, replay it, or pass for somebody else.
//
// It is the Noise XX handshake (Noise_XX_25519_ChaChaPoly_SHA256): each phone
// has a lasting key of its own, both show it inside the encryption, and fresh
// keys are made for every connection.
//
//   caller -> {t:'k1', app, v, e}   its fresh key
//   other  -> {t:'k2', d}           fresh key, lasting key
//   caller -> {t:'k3', d}           lasting key
//   both      {t:'x', d}            messages
//
// Two phones that do not know each other's key yet show a four digit code that
// both people compare (`pairingCode`). It is made only once somebody asks to
// connect, from a new random half of each phone: the asking phone promises its
// half (`promiseOf`) before it sees the other one. Somebody in between gets one
// guess in 10000 for each time a person taps Connect, and cannot collect codes
// beforehand until two of them happen to be equal.
import { concat, fromBase64, fromUtf8, hkdf2, publicKeyOf, seal, sha256, toBase64, unseal, utf8, x25519 } from './crypto';

export const LAN_LINK_APP = 'connect-lan';
export const LAN_LINK_VERSION = 1;

const NAME = utf8('Noise_XX_25519_ChaChaPoly_SHA256');
const PROLOGUE = utf8(`${LAN_LINK_APP}:${LAN_LINK_VERSION}`);
const NONE = new Uint8Array(0);

export interface KeyPair {
  secret: Uint8Array;
  open: Uint8Array;
}
/** `random` gives secure random bytes, or null when this phone has none. */
export type RandomBytes = (length: number) => Uint8Array | null;

export const newKeyPair = (random: RandomBytes): KeyPair | null => {
  const secret = random(32);
  if (!secret || secret.length !== 32) return null;
  return { secret, open: publicKeyOf(secret) };
};

export interface SecureChannel {
  /** The other phone's lasting key (base64). */
  peerKey: string;
  /** The same on both phones, and only when nobody is in between: names this one connection. */
  binding: Uint8Array;
  /** One message as a line. */
  seal(message: unknown): string;
  /** A received line as the message, or undefined when it is not the next one of this line. */
  open(line: any): any;
}

/** Noise's running state: the key everything so far leads to, and a hash of all that was said. */
const symmetric = () => {
  let h = NAME; // exactly 32 bytes
  let ck = h;
  let key: Uint8Array | null = null;
  let count = 0;
  const mix = (data: Uint8Array) => {
    h = sha256(concat(h, data));
  };
  mix(PROLOGUE);
  return {
    mix,
    mixKey(secret: Uint8Array | null) {
      if (!secret) throw new Error('bad key');
      [ck, key] = hkdf2(ck, secret);
      count = 0;
    },
    seal(plain: Uint8Array) {
      const sealed = seal(key!, count, h, plain);
      count += 1;
      mix(sealed);
      return sealed;
    },
    open(sealed: Uint8Array) {
      const plain = unseal(key!, count, h, sealed);
      if (!plain) throw new Error('not theirs');
      count += 1;
      mix(sealed);
      return plain;
    },
    split: () => hkdf2(ck, NONE),
    hash: () => h,
  };
};

export const HALF = 16;
export const promiseOf = (half: Uint8Array) => sha256(concat(utf8('connect-lan-half'), half));
/** Four digits that are the same on both phones, and only when nobody is in between. */
export const pairingCode = (binding: Uint8Array, askersHalf: Uint8Array, othersHalf: Uint8Array) => {
  const digest = sha256(concat(utf8('connect-lan-code'), binding, askersHalf, othersHalf));
  // 32 bits against 10000: no code is noticeably likelier than another.
  const n = digest[0] * 0x1000000 + digest[1] * 0x10000 + digest[2] * 0x100 + digest[3];
  return String(n % 10000).padStart(4, '0');
};

const channel = (sending: Uint8Array, receiving: Uint8Array, peer: Uint8Array, binding: Uint8Array): SecureChannel => {
  let sent = 0;
  let received = 0;
  return {
    peerKey: toBase64(peer),
    binding,
    seal(message) {
      const line = JSON.stringify({ t: 'x', d: toBase64(seal(sending, sent, NONE, utf8(JSON.stringify(message)))) });
      sent += 1;
      return line;
    },
    open(line) {
      const sealed = typeof line?.d === 'string' ? fromBase64(line.d) : null;
      const plain = sealed && unseal(receiving, received, NONE, sealed);
      if (!plain) return undefined;
      received += 1;
      try {
        return JSON.parse(fromUtf8(plain));
      } catch {
        return undefined;
      }
    },
  };
};

const bytes = (value: any, length?: number): Uint8Array => {
  const out = typeof value === 'string' && value.length < 4096 ? fromBase64(value) : null;
  if (!out || (length != null && out.length !== length)) throw new Error('bad line');
  return out;
};

/** The calling side. `first` goes out at once; the answer to k2 is given by `next`. */
export const callSecurely = (me: KeyPair, random: RandomBytes) => {
  const fresh = newKeyPair(random);
  if (!fresh) return null;
  const noise = symmetric();
  noise.mix(fresh.open);
  noise.mix(NONE); // the first message says nothing more
  return {
    first: JSON.stringify({ t: 'k1', app: LAN_LINK_APP, v: LAN_LINK_VERSION, e: toBase64(fresh.open) }),
    /** Throws when the answer is not right: close the connection. */
    next(line: any): { reply: string; channel: SecureChannel } {
      const d = bytes(line?.d, 32 + 48 + 16);
      const theirFresh = d.slice(0, 32);
      noise.mix(theirFresh);
      noise.mixKey(x25519(fresh.secret, theirFresh));
      const theirs = noise.open(d.slice(32, 80));
      noise.mixKey(x25519(fresh.secret, theirs));
      noise.open(d.slice(80));
      const mine = noise.seal(me.open);
      noise.mixKey(x25519(me.secret, theirFresh));
      const end = noise.seal(NONE);
      const [out, back] = noise.split();
      return { reply: JSON.stringify({ t: 'k3', d: toBase64(concat(mine, end)) }), channel: channel(out, back, theirs, noise.hash()) };
    },
  };
};

/** The side that is called, given the k1 line. Throws when a line is not right. */
export const answerSecurely = (me: KeyPair, random: RandomBytes, line: any) => {
  const fresh = newKeyPair(random);
  if (!fresh) return null;
  if (line?.app !== LAN_LINK_APP || line.v !== LAN_LINK_VERSION) throw new Error('not ours');
  const noise = symmetric();
  const theirFresh = bytes(line.e, 32);
  noise.mix(theirFresh);
  noise.mix(NONE);
  noise.mix(fresh.open);
  noise.mixKey(x25519(fresh.secret, theirFresh));
  const mine = noise.seal(me.open);
  noise.mixKey(x25519(me.secret, theirFresh));
  const end = noise.seal(NONE);
  return {
    reply: JSON.stringify({ t: 'k2', d: toBase64(concat(fresh.open, mine, end)) }),
    finish(last: any): SecureChannel {
      const d = bytes(last?.d, 48 + 16);
      const theirs = noise.open(d.slice(0, 48));
      noise.mixKey(x25519(fresh.secret, theirs));
      noise.open(d.slice(48));
      const [back, out] = noise.split();
      return channel(out, back, theirs, noise.hash());
    },
  };
};
