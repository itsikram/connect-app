/** The private line between two phones, also against a second Noise XX made of Node's own crypto. */
import { answerSecurely, callSecurely, HALF, newKeyPair, pairingCode, promiseOf } from '../src/lib/lan/secureLink';
import { concat, fromBase64, toBase64 } from '../src/lib/lan/crypto';

const crypto = require('crypto');
const NodeBuffer = (global as any).Buffer;
const random = (n: number) => Uint8Array.from(crypto.randomBytes(n));
const parse = (line: string) => JSON.parse(line);
const ada = newKeyPair(random)!;
const bo = newKeyPair(random)!;
const eve = newKeyPair(random)!;

const link = (a = ada, b = bo) => {
  const call = callSecurely(a, random)!;
  const answer = answerSecurely(b, random, parse(call.first))!;
  const { reply, channel } = call.next(parse(answer.reply));
  return { a: channel, b: answer.finish(parse(reply)) };
};

test('both know who the other one is, and read each other', () => {
  const { a, b } = link();
  expect(a.peerKey).toBe(toBase64(bo.open));
  expect(b.peerKey).toBe(toBase64(ada.open));
  expect(toBase64(a.binding)).toBe(toBase64(b.binding));
  const [mine, yours] = [random(HALF), random(HALF)];
  expect(pairingCode(a.binding, mine, yours)).toMatch(/^\d{4}$/);
  expect(pairingCode(a.binding, mine, yours)).toBe(pairingCode(b.binding, mine, yours));
  const line = a.seal({ hello: 'সালাম 😀', n: [1, 2] });
  expect(line).not.toContain('hello');
  expect(b.open(parse(line))).toEqual({ hello: 'সালাম 😀', n: [1, 2] });
  expect(a.open(parse(b.seal('back')))).toBe('back');
});

test('a changed, repeated, skipped or mirrored line is not taken', () => {
  const { a, b } = link();
  const first = a.seal('one');
  const second = a.seal('two');
  expect(b.open(parse(second))).toBeUndefined();
  expect(b.open(parse(first))).toBe('one');
  expect(b.open(parse(first))).toBeUndefined();
  const changed = parse(second);
  changed.d = `${changed.d[0] === 'A' ? 'B' : 'A'}${changed.d.slice(1)}`;
  expect(b.open(changed)).toBeUndefined();
  expect(a.open(parse(a.seal('to myself')))).toBeUndefined();
  expect(b.open(null)).toBeUndefined();
  expect(b.open({ d: 7 })).toBeUndefined();
});

test('somebody in between shows two different codes and cannot fake a key', () => {
  let equal = 0;
  for (let i = 0; i < 8; i += 1) {
    // Eve answers Ada and calls Bo, and passes on what each says about the code.
    const [mine, yours] = [random(HALF), random(HALF)];
    if (pairingCode(link(ada, eve).a.binding, mine, yours) === pairingCode(link(eve, bo).b.binding, mine, yours)) equal += 1;
  }
  expect(equal).toBeLessThan(3);
  // Bo's answer passed on after Eve swapped the fresh key: Ada refuses.
  const call = callSecurely(ada, random)!;
  const answer = parse(answerSecurely(bo, random, parse(call.first))!.reply);
  const d = fromBase64(answer.d)!;
  d.set(newKeyPair(random)!.open);
  expect(() => call.next({ d: toBase64(d) })).toThrow();
});

test('a promise fits one half only, and a wrong first line is refused', () => {
  const half = random(HALF);
  expect(toBase64(promiseOf(half))).toBe(toBase64(promiseOf(Uint8Array.from(half))));
  expect(toBase64(promiseOf(half))).not.toBe(toBase64(promiseOf(random(HALF))));
  const first = parse(callSecurely(ada, random)!.first);
  for (const line of [{}, { app: 'connect-lan', v: 1, e: 'AA' }, { ...first, e: toBase64(new Uint8Array(32)) }, { ...first, v: 2 }]) {
    expect(() => answerSecurely(bo, random, line)).toThrow();
  }
});

test('no secure random numbers, no line', () => {
  expect(callSecurely(ada, () => null)).toBeNull();
  expect(answerSecurely(bo, () => null, {})).toBeNull();
});

test('it is Noise XX: a caller written with Node’s crypto gets through', () => {
  const der = (raw: Uint8Array, secret: boolean) =>
    secret
      ? crypto.createPrivateKey({ key: concat(Uint8Array.from(NodeBuffer.from('302e020100300506032b656e04220420', 'hex')), raw), format: 'der', type: 'pkcs8' })
      : crypto.createPublicKey({ key: concat(Uint8Array.from(NodeBuffer.from('302a300506032b656e032100', 'hex')), raw), format: 'der', type: 'spki' });
  const dh = (secret: Uint8Array, open: Uint8Array) => crypto.diffieHellman({ privateKey: der(secret, true), publicKey: der(open, false) });
  const H = (...parts: any[]) => crypto.createHash('sha256').update(NodeBuffer.concat(parts.map((p) => NodeBuffer.from(p)))).digest();
  let h = NodeBuffer.from('Noise_XX_25519_ChaChaPoly_SHA256');
  let ck = h;
  let k: any;
  let n = 0;
  const mix = (data: any) => (h = H(h, data));
  const mixKey = (secret: any) => {
    const both = NodeBuffer.from(crypto.hkdfSync('sha256', secret, ck, NodeBuffer.alloc(0), 64));
    [ck, k, n] = [both.subarray(0, 32), both.subarray(32), 0];
  };
  const nonce = (count: number) => {
    const out = NodeBuffer.alloc(12);
    out.writeBigUInt64LE(BigInt(count), 4);
    return out;
  };
  const enc = (key: any, count: number, aad: any, plain: any) => {
    const c = crypto.createCipheriv('chacha20-poly1305', key, nonce(count), { authTagLength: 16 });
    c.setAAD(aad, { plaintextLength: plain.length });
    return NodeBuffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
  };
  const dec = (key: any, count: number, aad: any, sealed: any) => {
    const c = crypto.createDecipheriv('chacha20-poly1305', key, nonce(count), { authTagLength: 16 });
    c.setAuthTag(sealed.subarray(-16));
    c.setAAD(aad, { plaintextLength: sealed.length - 16 });
    return NodeBuffer.concat([c.update(sealed.subarray(0, -16)), c.final()]);
  };
  const e = newKeyPair(random)!;
  const nothing = NodeBuffer.alloc(0);
  mix(NodeBuffer.from('connect-lan:1'));
  mix(e.open);
  mix(nothing);
  const answer = answerSecurely(bo, random, { t: 'k1', app: 'connect-lan', v: 1, e: toBase64(e.open) })!;
  const d = NodeBuffer.from(parse(answer.reply).d, 'base64');
  mix(d.subarray(0, 32));
  mixKey(dh(e.secret, d.subarray(0, 32)));
  const theirs = dec(k, n++, h, d.subarray(32, 80));
  mix(d.subarray(32, 80));
  mixKey(dh(e.secret, theirs));
  dec(k, n++, h, d.subarray(80));
  mix(d.subarray(80));
  const s = enc(k, n++, h, NodeBuffer.from(ada.open));
  mix(s);
  mixKey(dh(ada.secret, d.subarray(0, 32)));
  const p = enc(k, n++, h, nothing);
  mix(p);
  const keys = NodeBuffer.from(crypto.hkdfSync('sha256', NodeBuffer.alloc(0), ck, NodeBuffer.alloc(0), 64));
  const b = answer.finish({ d: NodeBuffer.concat([s, p]).toString('base64') });
  expect(b.peerKey).toBe(toBase64(ada.open));
  expect(toBase64(b.binding)).toBe(h.toString('base64'));
  expect(b.open({ d: enc(keys.subarray(0, 32), 0, NodeBuffer.alloc(0), NodeBuffer.from('"from Node"')).toString('base64') })).toBe('from Node');
  expect(dec(keys.subarray(32), 0, NodeBuffer.alloc(0), NodeBuffer.from(parse(b.seal('to Node')).d, 'base64')).toString()).toBe('"to Node"');
});
