// The cryptography of the local network link (secureLink.ts): SHA-256, HMAC,
// ChaCha20-Poly1305 (RFC 8439) and X25519 (RFC 7748). Plain JavaScript: the app
// carries no crypto library, and the local network must work without a download.
// __tests__/lanCrypto.test.ts checks all of it against Node's OpenSSL.

// ------------------------------------------------------------------- bytes

export const utf8 = (text: string): Uint8Array => {
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next < 0xe000) {
        c = 0x10000 + ((c - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (c >= 0xd800 && c < 0xe000) c = 0xfffd; // half a pair
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
};

/** The text of bytes that utf8() made. */
export const fromUtf8 = (bytes: Uint8Array): string => {
  let out = '';
  const units: number[] = [];
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    let c: number;
    if (b < 0x80) {
      c = b;
      i += 1;
    } else if (b < 0xe0) {
      c = ((b & 31) << 6) | (bytes[i + 1] & 63);
      i += 2;
    } else if (b < 0xf0) {
      c = ((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63);
      i += 3;
    } else {
      c = ((b & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63);
      i += 4;
    }
    if (c > 0xffff) units.push(0xd800 + ((c - 0x10000) >> 10), 0xdc00 + ((c - 0x10000) & 1023));
    else units.push(c);
    if (units.length > 4096) out += String.fromCharCode(...units.splice(0));
  }
  return out + String.fromCharCode(...units);
};

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_AT = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i += 1) B64_AT[B64.charCodeAt(i)] = i;

export const toBase64 = (bytes: Uint8Array): string => {
  const parts: string[] = [];
  let part = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    part += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
    if (part.length > 8000) {
      parts.push(part);
      part = '';
    }
  }
  return parts.join('') + part;
};

/** The bytes, or null when the text is not base64. */
export const fromBase64 = (text: string): Uint8Array | null => {
  let length = text.length;
  while (length && text.charCodeAt(length - 1) === 61) length -= 1;
  if (length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((length * 3) / 4));
  let at = 0;
  let bits = 0;
  let have = 0;
  for (let i = 0; i < length; i += 1) {
    const code = text.charCodeAt(i);
    const value = code < 128 ? B64_AT[code] : -1;
    if (value < 0) return null;
    bits = ((bits << 6) | value) & 0xffffff;
    have += 6;
    if (have >= 8) {
      have -= 8;
      out[at] = (bits >> have) & 255;
      at += 1;
    }
  }
  return out;
};

export const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  parts.forEach((part) => {
    out.set(part, at);
    at += part.length;
  });
  return out;
};

/** Compares without telling, by the time it takes, where the two differ. */
export const same = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
};

// ----------------------------------------------------------------- SHA-256

const K = new Uint32Array(64);
const H0 = new Uint32Array(8);
{
  // The first 32 bits of the fractions of the cube and square roots of the first primes.
  let found = 0;
  for (let n = 2; found < 64; n += 1) {
    let prime = true;
    for (let d = 2; d * d <= n; d += 1) if (n % d === 0) prime = false;
    if (!prime) continue;
    if (found < 8) H0[found] = (Math.sqrt(n) % 1) * 0x100000000;
    K[found] = (Math.cbrt(n) % 1) * 0x100000000;
    found += 1;
  }
}

export const sha256 = (message: Uint8Array): Uint8Array => {
  const h = Uint32Array.from(H0);
  const total = ((message.length + 72) >> 6) << 6;
  const data = new Uint8Array(total);
  data.set(message);
  data[message.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(total - 8, Math.floor(message.length / 0x20000000));
  view.setUint32(total - 4, (message.length << 3) >>> 0);
  const w = new Uint32Array(64);
  for (let at = 0; at < total; at += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(at + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const a = w[i - 15];
      const b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, i7] = h;
    for (let i = 0; i < 64; i += 1) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (i7 + s1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      i7 = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, i7].forEach((value, i) => (h[i] = (h[i] + value) | 0));
  }
  const out = new Uint8Array(32);
  const result = new DataView(out.buffer);
  h.forEach((value, i) => result.setUint32(i * 4, value));
  return out;
};

export const hmac = (key: Uint8Array, message: Uint8Array): Uint8Array => {
  const block = new Uint8Array(64);
  block.set(key.length > 64 ? sha256(key) : key);
  return sha256(concat(block.map((b) => b ^ 0x5c), sha256(concat(block.map((b) => b ^ 0x36), message))));
};

/** Two 32-byte keys out of a chaining key and new secret material (Noise's HKDF). */
export const hkdf2 = (chain: Uint8Array, material: Uint8Array): [Uint8Array, Uint8Array] => {
  const temp = hmac(chain, material);
  const one = hmac(temp, Uint8Array.of(1));
  return [one, hmac(temp, concat(one, Uint8Array.of(2)))];
};

// ------------------------------------------------------- ChaCha20-Poly1305

const chachaBlock = (state: Uint32Array, out: Uint32Array) => {
  let [x0, x1, x2, x3, x4, x5, x6, x7, x8, x9, x10, x11, x12, x13, x14, x15] = state;
  for (let i = 0; i < 10; i += 1) {
    x0 = (x0 + x4) | 0; x12 ^= x0; x12 = (x12 << 16) | (x12 >>> 16);
    x8 = (x8 + x12) | 0; x4 ^= x8; x4 = (x4 << 12) | (x4 >>> 20);
    x0 = (x0 + x4) | 0; x12 ^= x0; x12 = (x12 << 8) | (x12 >>> 24);
    x8 = (x8 + x12) | 0; x4 ^= x8; x4 = (x4 << 7) | (x4 >>> 25);
    x1 = (x1 + x5) | 0; x13 ^= x1; x13 = (x13 << 16) | (x13 >>> 16);
    x9 = (x9 + x13) | 0; x5 ^= x9; x5 = (x5 << 12) | (x5 >>> 20);
    x1 = (x1 + x5) | 0; x13 ^= x1; x13 = (x13 << 8) | (x13 >>> 24);
    x9 = (x9 + x13) | 0; x5 ^= x9; x5 = (x5 << 7) | (x5 >>> 25);
    x2 = (x2 + x6) | 0; x14 ^= x2; x14 = (x14 << 16) | (x14 >>> 16);
    x10 = (x10 + x14) | 0; x6 ^= x10; x6 = (x6 << 12) | (x6 >>> 20);
    x2 = (x2 + x6) | 0; x14 ^= x2; x14 = (x14 << 8) | (x14 >>> 24);
    x10 = (x10 + x14) | 0; x6 ^= x10; x6 = (x6 << 7) | (x6 >>> 25);
    x3 = (x3 + x7) | 0; x15 ^= x3; x15 = (x15 << 16) | (x15 >>> 16);
    x11 = (x11 + x15) | 0; x7 ^= x11; x7 = (x7 << 12) | (x7 >>> 20);
    x3 = (x3 + x7) | 0; x15 ^= x3; x15 = (x15 << 8) | (x15 >>> 24);
    x11 = (x11 + x15) | 0; x7 ^= x11; x7 = (x7 << 7) | (x7 >>> 25);
    x0 = (x0 + x5) | 0; x15 ^= x0; x15 = (x15 << 16) | (x15 >>> 16);
    x10 = (x10 + x15) | 0; x5 ^= x10; x5 = (x5 << 12) | (x5 >>> 20);
    x0 = (x0 + x5) | 0; x15 ^= x0; x15 = (x15 << 8) | (x15 >>> 24);
    x10 = (x10 + x15) | 0; x5 ^= x10; x5 = (x5 << 7) | (x5 >>> 25);
    x1 = (x1 + x6) | 0; x12 ^= x1; x12 = (x12 << 16) | (x12 >>> 16);
    x11 = (x11 + x12) | 0; x6 ^= x11; x6 = (x6 << 12) | (x6 >>> 20);
    x1 = (x1 + x6) | 0; x12 ^= x1; x12 = (x12 << 8) | (x12 >>> 24);
    x11 = (x11 + x12) | 0; x6 ^= x11; x6 = (x6 << 7) | (x6 >>> 25);
    x2 = (x2 + x7) | 0; x13 ^= x2; x13 = (x13 << 16) | (x13 >>> 16);
    x8 = (x8 + x13) | 0; x7 ^= x8; x7 = (x7 << 12) | (x7 >>> 20);
    x2 = (x2 + x7) | 0; x13 ^= x2; x13 = (x13 << 8) | (x13 >>> 24);
    x8 = (x8 + x13) | 0; x7 ^= x8; x7 = (x7 << 7) | (x7 >>> 25);
    x3 = (x3 + x4) | 0; x14 ^= x3; x14 = (x14 << 16) | (x14 >>> 16);
    x9 = (x9 + x14) | 0; x4 ^= x9; x4 = (x4 << 12) | (x4 >>> 20);
    x3 = (x3 + x4) | 0; x14 ^= x3; x14 = (x14 << 8) | (x14 >>> 24);
    x9 = (x9 + x14) | 0; x4 ^= x9; x4 = (x4 << 7) | (x4 >>> 25);
  }
  out[0] = x0 + state[0]; out[1] = x1 + state[1]; out[2] = x2 + state[2]; out[3] = x3 + state[3];
  out[4] = x4 + state[4]; out[5] = x5 + state[5]; out[6] = x6 + state[6]; out[7] = x7 + state[7];
  out[8] = x8 + state[8]; out[9] = x9 + state[9]; out[10] = x10 + state[10]; out[11] = x11 + state[11];
  out[12] = x12 + state[12]; out[13] = x13 + state[13]; out[14] = x14 + state[14]; out[15] = x15 + state[15];
};

const word = (bytes: Uint8Array, at: number) => (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

const chacha20 = (key: Uint8Array, nonce: Uint8Array, counter: number, data: Uint8Array): Uint8Array => {
  const state = new Uint32Array(16);
  state.set([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]);
  for (let i = 0; i < 8; i += 1) state[4 + i] = word(key, i * 4);
  state[12] = counter;
  for (let i = 0; i < 3; i += 1) state[13 + i] = word(nonce, i * 4);
  const block = new Uint32Array(16);
  const out = new Uint8Array(data.length);
  for (let at = 0; at < data.length; at += 64) {
    chachaBlock(state, block);
    state[12] += 1;
    const end = Math.min(64, data.length - at);
    for (let i = 0; i < end; i += 1) out[at + i] = data[at + i] ^ ((block[i >> 2] >>> ((i & 3) << 3)) & 255);
  }
  return out;
};

/** Poly1305 in 13-bit parts, so every product fits a number exactly. */
const poly1305 = (key: Uint8Array, message: Uint8Array): Uint8Array => {
  // Little-endian limbs: ten of 13 bits.
  const limbs = (bytes: Uint8Array, top: number) => {
    const out = new Float64Array(10);
    for (let bit = 0; bit < 130; bit += 1) {
      const byte = bit >> 3;
      const value = byte < 16 ? bytes[byte] : byte === 16 ? top : 0;
      if ((value >> (bit & 7)) & 1) out[Math.floor(bit / 13)] += 1 << bit % 13;
    }
    return out;
  };
  const r = Uint8Array.from(key.subarray(0, 16));
  [3, 7, 11, 15].forEach((i) => (r[i] &= 15));
  [4, 8, 12].forEach((i) => (r[i] &= 252));
  const rl = limbs(r, 0);
  const h = new Float64Array(10);
  const m = new Uint8Array(17);
  const product = new Float64Array(10);
  for (let at = 0; at < message.length; at += 16) {
    const size = Math.min(16, message.length - at);
    m.fill(0);
    m.set(message.subarray(at, at + size));
    m[size] = 1;
    // The block's 130 bits, thirteen at a time.
    for (let i = 0; i < 10; i += 1) {
      const bit = i * 13;
      const byte = bit >> 3;
      const three = m[byte] | ((m[byte + 1] || 0) << 8) | ((m[byte + 2] || 0) << 16);
      h[i] += (three >> (bit & 7)) & 8191;
    }
    for (let i = 0; i < 10; i += 1) {
      let sum = 0;
      for (let j = 0; j < 10; j += 1) sum += j <= i ? h[j] * rl[i - j] : 5 * h[j] * rl[i + 10 - j];
      product[i] = sum;
    }
    let carry = 0;
    for (let i = 0; i < 10; i += 1) {
      const value = product[i] + carry;
      carry = (value / 8192) | 0;
      h[i] = value - carry * 8192;
    }
    h[0] += carry * 5;
    carry = (h[0] / 8192) | 0;
    h[0] -= carry * 8192;
    h[1] += carry;
  }
  // Fully reduced: carry, then take the prime away once if it fits.
  for (let round = 0; round < 2; round += 1) {
    let carry = 0;
    for (let i = 0; i < 10; i += 1) {
      const value = h[i] + carry;
      carry = (value / 8192) | 0;
      h[i] = value - carry * 8192;
    }
    h[0] += carry * 5;
  }
  const g = new Float64Array(10);
  let carry = 5;
  for (let i = 0; i < 10; i += 1) {
    const value = h[i] + carry;
    carry = (value / 8192) | 0;
    g[i] = value - carry * 8192;
  }
  const over = carry > 0 ? 1 : 0;
  const out = new Uint8Array(16);
  let bits = 0;
  let have = 0;
  let byte = 0;
  for (let i = 0; i < 10 && byte < 16; i += 1) {
    bits += (over ? g[i] : h[i]) * 2 ** have;
    have += 13;
    while (have >= 8 && byte < 16) {
      out[byte] = bits % 256;
      bits = (bits / 256) | 0;
      have -= 8;
      byte += 1;
    }
  }
  let sum = 0;
  for (let i = 0; i < 16; i += 1) {
    sum += out[i] + key[16 + i];
    out[i] = sum & 255;
    sum >>= 8;
  }
  return out;
};

const tagOf = (key: Uint8Array, nonce: Uint8Array, extra: Uint8Array, cipher: Uint8Array) => {
  const pad = (n: number) => new Uint8Array((16 - (n % 16)) % 16);
  const lengths = new Uint8Array(16);
  const view = new DataView(lengths.buffer);
  view.setUint32(0, extra.length, true);
  view.setUint32(8, cipher.length, true);
  return poly1305(chacha20(key, nonce, 0, new Uint8Array(32)), concat(extra, pad(extra.length), cipher, pad(cipher.length), lengths));
};

const nonceOf = (count: number) => {
  const nonce = new Uint8Array(12);
  const view = new DataView(nonce.buffer);
  view.setUint32(4, count >>> 0, true);
  view.setUint32(8, Math.floor(count / 0x100000000), true);
  return nonce;
};

/** Encrypts and signs. `count` must never be used twice with one key. */
export const seal = (key: Uint8Array, count: number, extra: Uint8Array, plain: Uint8Array): Uint8Array => {
  const nonce = nonceOf(count);
  const cipher = chacha20(key, nonce, 1, plain);
  return concat(cipher, tagOf(key, nonce, extra, cipher));
};

/** The plain bytes, or null when anything about them was changed. */
export const unseal = (key: Uint8Array, count: number, extra: Uint8Array, sealed: Uint8Array): Uint8Array | null => {
  if (sealed.length < 16) return null;
  const nonce = nonceOf(count);
  const cipher = sealed.subarray(0, sealed.length - 16);
  if (!same(tagOf(key, nonce, extra, cipher), sealed.subarray(sealed.length - 16))) return null;
  return chacha20(key, nonce, 1, cipher);
};

// ------------------------------------------------------------------ X25519

// Numbers modulo 2^255 - 19 in sixteen parts of 16 bits, as TweetNaCl does it.
type Field = Float64Array;
const field = () => new Float64Array(16);

const carry = (o: Field) => {
  let c = 0;
  for (let i = 0; i < 16; i += 1) {
    const v = o[i] + c;
    // Rounded down, also below zero. Much quicker than Math.floor on a phone.
    c = ((v / 65536 + 0x40000000) | 0) - 0x40000000;
    o[i] = v - c * 65536;
  }
  o[0] += 38 * c;
};
const swapIf = (p: Field, q: Field, bit: number) => {
  const mask = ~(bit - 1);
  for (let i = 0; i < 16; i += 1) {
    const t = mask & (p[i] ^ q[i]);
    p[i] ^= t;
    q[i] ^= t;
  }
};
const add = (o: Field, a: Field, b: Field) => {
  for (let i = 0; i < 16; i += 1) o[i] = a[i] + b[i];
};
const sub = (o: Field, a: Field, b: Field) => {
  for (let i = 0; i < 16; i += 1) o[i] = a[i] - b[i];
};
const t = new Float64Array(31); // used by every multiplication
const mul = (o: Field, a: Field, b: Field) => {
  const b0 = b[0];
  const b1 = b[1];
  const b2 = b[2];
  const b3 = b[3];
  const b4 = b[4];
  const b5 = b[5];
  const b6 = b[6];
  const b7 = b[7];
  const b8 = b[8];
  const b9 = b[9];
  const b10 = b[10];
  const b11 = b[11];
  const b12 = b[12];
  const b13 = b[13];
  const b14 = b[14];
  const b15 = b[15];
  for (let i = 0; i < 31; i += 1) t[i] = 0;
  for (let i = 0; i < 16; i += 1) {
    const v = a[i];
    t[i] += v * b0;
    t[i + 1] += v * b1;
    t[i + 2] += v * b2;
    t[i + 3] += v * b3;
    t[i + 4] += v * b4;
    t[i + 5] += v * b5;
    t[i + 6] += v * b6;
    t[i + 7] += v * b7;
    t[i + 8] += v * b8;
    t[i + 9] += v * b9;
    t[i + 10] += v * b10;
    t[i + 11] += v * b11;
    t[i + 12] += v * b12;
    t[i + 13] += v * b13;
    t[i + 14] += v * b14;
    t[i + 15] += v * b15;
  }
  for (let i = 0; i < 15; i += 1) t[i] += 38 * t[i + 16];
  for (let i = 0; i < 16; i += 1) o[i] = t[i];
  carry(o);
  carry(o);
};
const invert = (o: Field, a: Field) => {
  const c = Float64Array.from(a);
  for (let i = 253; i >= 0; i -= 1) {
    mul(c, c, c);
    if (i !== 2 && i !== 4) mul(c, c, a);
  }
  o.set(c);
};
const pack = (n: Field): Uint8Array => {
  const t = Float64Array.from(n);
  carry(t);
  carry(t);
  carry(t);
  const m = field();
  for (let round = 0; round < 2; round += 1) {
    m[0] = t[0] - 0xffed;
    for (let i = 1; i < 15; i += 1) {
      m[i] = t[i] - 0xffff - ((m[i - 1] >> 16) & 1);
      m[i - 1] &= 0xffff;
    }
    m[15] = t[15] - 0x7fff - ((m[14] >> 16) & 1);
    const under = (m[15] >> 16) & 1;
    m[14] &= 0xffff;
    swapIf(t, m, 1 - under);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 16; i += 1) {
    out[2 * i] = t[i] & 0xff;
    out[2 * i + 1] = t[i] >> 8;
  }
  return out;
};
const unpack = (bytes: Uint8Array): Field => {
  const o = field();
  for (let i = 0; i < 16; i += 1) o[i] = bytes[2 * i] + bytes[2 * i + 1] * 256;
  o[15] %= 0x8000;
  return o;
};
const A24 = field();
A24[0] = 0xdb41;
A24[1] = 1;

type Exchange = (secret: Uint8Array, open: Uint8Array) => Uint8Array | null;
let nativeX25519: Exchange | null = null;
/** The phone's own, much faster, key exchange (lib/lan/native.ts). */
export const useNativeX25519 = (exchange: Exchange | null) => {
  nativeX25519 = exchange;
};

/** The shared secret of a private and a public key, or null for a public key that gives none. */
export const x25519: Exchange = (secret, open) => {
  const quick = nativeX25519?.(secret, open);
  if (quick) return quick.some((byte) => byte) ? quick : null;
  return exchangeKeys(secret, open);
};

const exchangeKeys: Exchange = (secret, open) => {
  const z = Uint8Array.from(secret);
  z[31] = (z[31] & 127) | 64;
  z[0] &= 248;
  const x = unpack(open);
  const a = field();
  const b = Float64Array.from(x);
  const c = field();
  const d = field();
  const e = field();
  const f = field();
  a[0] = 1;
  d[0] = 1;
  for (let i = 254; i >= 0; i -= 1) {
    const bit = (z[i >>> 3] >>> (i & 7)) & 1;
    swapIf(a, b, bit);
    swapIf(c, d, bit);
    add(e, a, c);
    sub(a, a, c);
    add(c, b, d);
    sub(b, b, d);
    mul(d, e, e);
    mul(f, a, a);
    mul(a, c, a);
    mul(c, b, e);
    add(e, a, c);
    sub(a, a, c);
    mul(b, a, a);
    sub(c, d, f);
    mul(a, c, A24);
    add(a, a, d);
    mul(c, c, a);
    mul(a, d, f);
    mul(d, b, x);
    mul(b, e, e);
    swapIf(a, b, bit);
    swapIf(c, d, bit);
  }
  invert(c, c);
  mul(a, a, c);
  const shared = pack(a);
  return shared.every((byte) => byte === 0) ? null : shared;
};

const BASE = new Uint8Array(32);
BASE[0] = 9;
export const publicKeyOf = (secret: Uint8Array): Uint8Array => x25519(secret, BASE)!;
