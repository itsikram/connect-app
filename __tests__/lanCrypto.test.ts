/** The local network link's cryptography, against Node's OpenSSL. */
import { concat, fromBase64, fromUtf8, hkdf2, hmac, publicKeyOf, same, seal, sha256, toBase64, unseal, utf8, x25519 } from '../src/lib/lan/crypto';

const crypto = require('crypto');
const random = (n: number) => Uint8Array.from(crypto.randomBytes(n));
const hex = (bytes: Uint8Array | null) => (bytes ? [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('') : null);
const unhex = (text: string) => Uint8Array.from(text.match(/../g)!.map((b) => parseInt(b, 16)));
const LENGTHS = [0, 1, 15, 16, 17, 55, 56, 63, 64, 65, 119, 120, 128, 1000, 5003];

test('text and base64', () => {
  const buffer = (global as any).Buffer;
  ['', 'plain', 'é ü ñ', 'আমি বাংলায়', '😀👩‍👩‍👧', 'x'.repeat(9001) + '😀'].forEach((text) => {
    expect(hex(utf8(text))).toBe(buffer.from(text, 'utf8').toString('hex'));
    expect(fromUtf8(utf8(text))).toBe(text);
  });
  expect(fromUtf8(utf8('a\ud800b'))).toBe('a\ufffdb');
  LENGTHS.forEach((n) => {
    const bytes = random(n);
    expect(toBase64(bytes)).toBe(buffer.from(bytes).toString('base64'));
    expect(hex(fromBase64(toBase64(bytes)))).toBe(hex(bytes));
  });
  expect(fromBase64('ab*d')).toBeNull();
  expect(fromBase64('abcde')).toBeNull();
  expect(same(Uint8Array.of(1, 2), Uint8Array.of(1, 2))).toBe(true);
  expect(same(Uint8Array.of(1, 2), Uint8Array.of(1, 3))).toBe(false);
});

test('SHA-256, HMAC and HKDF', () => {
  LENGTHS.forEach((n) => {
    const bytes = random(n);
    expect(hex(sha256(bytes))).toBe(crypto.createHash('sha256').update(bytes).digest('hex'));
    const key = random(n % 90);
    expect(hex(hmac(key, bytes))).toBe(crypto.createHmac('sha256', key).update(bytes).digest('hex'));
  });
  const chain = random(32);
  const material = random(32);
  const both = Uint8Array.from((global as any).Buffer.from(crypto.hkdfSync('sha256', material, chain, new Uint8Array(0), 64)));
  expect(hex(concat(...hkdf2(chain, material)))).toBe(hex(both));
});

test('ChaCha20-Poly1305', () => {
  for (let round = 0; round < 12; round += 1) {
    LENGTHS.forEach((n) => {
      const key = random(32);
      const extra = random((n * 7) % 40);
      const plain = round === 0 ? new Uint8Array(n).fill(255) : random(n);
      const count = round * 1234567890123;
      const nonce = new Uint8Array(12);
      new DataView(nonce.buffer).setBigUint64(4, BigInt(count), true);
      const cipher = crypto.createCipheriv('chacha20-poly1305', key, nonce, { authTagLength: 16 });
      cipher.setAAD(extra, { plaintextLength: n });
      const theirs = concat(Uint8Array.from(cipher.update(plain)), Uint8Array.from(cipher.final()), Uint8Array.from(cipher.getAuthTag()));
      const mine = seal(key, count, extra, plain);
      expect(hex(mine)).toBe(hex(theirs));
      expect(hex(unseal(key, count, extra, mine))).toBe(hex(plain));
      expect(unseal(key, count + 1, extra, mine)).toBeNull();
      expect(unseal(key, count, concat(extra, Uint8Array.of(0)), mine)).toBeNull();
      mine[Math.floor(Math.random() * mine.length)] ^= 1;
      expect(unseal(key, count, extra, mine)).toBeNull();
    });
  }
  expect(unseal(random(32), 0, random(0), random(15))).toBeNull();
});

test('X25519', () => {
  // RFC 7748, section 5.2, and a key that gives nothing.
  expect(hex(x25519(unhex('a546e36bf0527c9d3b16154b82465edd62144c0ac1fc5a18506a2244ba449ac4'), unhex('e6db6867583030db3594c1a424b15f7c726624ec26b3353b10a903a6d0ab1c4c')))).toBe(
    'c3da55379de9c6908e94ea4df28d084f32eccf03491c71f754b4075577a28552',
  );
  expect(x25519(random(32), new Uint8Array(32))).toBeNull();
  const wrap = (raw: Uint8Array, secret: boolean) =>
    secret
      ? crypto.createPrivateKey({ key: concat(unhex('302e020100300506032b656e04220420'), raw), format: 'der', type: 'pkcs8' })
      : crypto.createPublicKey({ key: concat(unhex('302a300506032b656e032100'), raw), format: 'der', type: 'spki' });
  for (let i = 0; i < 25; i += 1) {
    const [a, b] = [random(32), random(32)];
    const theirPublic = Uint8Array.from(crypto.createPublicKey(wrap(a, true)).export({ format: 'der', type: 'spki' })).slice(-32);
    expect(hex(publicKeyOf(a))).toBe(hex(theirPublic));
    const shared = crypto.diffieHellman({ privateKey: wrap(b, true), publicKey: wrap(publicKeyOf(a), false) });
    expect(hex(x25519(b, publicKeyOf(a)))).toBe(hex(Uint8Array.from(shared)));
    expect(hex(x25519(a, publicKeyOf(b)))).toBe(hex(Uint8Array.from(shared)));
  }
});
