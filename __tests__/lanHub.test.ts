/**
 * Phones on one network without the Connect server: finding each other, the
 * private line, and becoming known to each other with a code (lib/lan/hub.ts).
 * The network is an in-memory stand-in for the phones' TCP sockets.
 */
import { randomBytes } from 'crypto';
import { createLanHub, type HubAccount, type LanHub, type LanPerson } from '../src/lib/lan/hub';
import { callSecurely, HALF, newKeyPair, promiseOf } from '../src/lib/lan/secureLink';
import { toBase64 } from '../src/lib/lan/crypto';
import { createLanNet, type LanPhone } from './helpers/lanNet';

const random = (n: number) => new Uint8Array(randomBytes(n));
const ID = (n: number) => `64b000000000000000000${String(n).padStart(3, '0')}`;

const person = (n: number, name: string): LanPerson => ({ profileId: ID(n), name, pic: '' });
type Someone = { hub: LanHub; native: LanPhone; account: HubAccount; known: jest.Mock; got: any[]; links: string[] };

const net = () => createLanNet();
const settle = (ms = 0) => jest.advanceTimersByTimeAsync(ms);

const make = (network: ReturnType<typeof net>, n: number, name: string): Someone => {
  const native = network.phone(`192.168.43.${n}`);
  const account: HubAccount = { me: person(n, name), keys: newKeyPair(random)!, known: new Map() };
  const got: any[] = [];
  const links: string[] = [];
  const known = jest.fn();
  const hub = createLanHub({
    native,
    addresses: async () => (network.isCut(native.ip) ? [] : [{ ip: native.ip, prefix: 24 } as any]),
    random,
    onKnown: known,
    onMessage: (from, message) => got.push([from.name, message]),
    onLink: (who, on) => links.push(`${on ? '+' : '-'}${who.name}`),
  });
  return { hub, native, account, known, got, links };
};
const know = (a: Someone, b: Someone) => {
  a.account.known.set(toBase64(b.account.keys.open), b.account.me);
  b.account.known.set(toBase64(a.account.keys.open), a.account.me);
};
const start = async (...people: Someone[]) => {
  for (const one of people) await one.hub.start(one.account);
};
const only = (one: Someone) => {
  expect(one.hub.getStatus().remotes).toHaveLength(1);
  return one.hub.getStatus().remotes[0];
};

describe('phones on one network without internet', () => {
  let all: Someone[] = [];
  const track = (...people: Someone[]) => {
    all.push(...people);
    return people;
  };
  beforeEach(() => jest.useFakeTimers());
  afterEach(async () => {
    all.forEach((one) => one.hub.stop());
    all = [];
    await settle(50);
    jest.useRealTimers();
  });

  test('two people who know each other are linked by themselves and can send', async () => {
    const network = net();
    const [ana, ben] = track(make(network, 2, 'Ana'), make(network, 3, 'Ben'));
    know(ana, ben);
    await start(ana, ben);
    await settle(3000);
    expect(only(ana)).toMatchObject({ linked: true, online: false, person: { name: 'Ben' } });
    expect(only(ben)).toMatchObject({ linked: true, person: { name: 'Ana' } });
    expect(ana.hub.isLinked(ID(3))).toBe(true);
    await expect(ana.hub.send(ID(3), { hello: 'বাংলা' })).resolves.toBe(true);
    await ben.hub.send(ID(2), { back: 1 });
    await settle(20);
    expect(ben.got).toEqual([['Ana', { t: 'm', hello: 'বাংলা' }]]);
    expect(ana.got).toEqual([['Ben', { t: 'm', back: 1 }]]);
    expect(ana.links).toEqual(['+Ben']);
    // Nothing readable went over the Wi-Fi.
    const wire = network.wire.join('\n');
    expect(wire).not.toContain('Ana');
    expect(wire).not.toContain('hello":"');
    expect(wire).not.toContain(ID(2));
  });

  test('strangers become known once both say the codes are the same', async () => {
    const network = net();
    const [ana, ben] = track(make(network, 2, 'Ana'), make(network, 3, 'Ben'));
    await start(ana, ben);
    await settle(3000);
    const ben1 = only(ana);
    const ana1 = only(ben);
    expect(ben1).toMatchObject({ linked: false, person: { name: 'Ben' }, pairing: null });
    expect([ben1.code, ana1.code]).toEqual(['', '']); // made only when somebody asks
    await expect(ana.hub.send(ID(3), { no: 1 })).resolves.toBe(false);

    expect(ana.hub.ask(ben1.key)).toBe(true);
    await settle(20);
    expect(only(ben).pairing).toBe('asked');
    expect(only(ana).code).toMatch(/^\d{4}$/);
    expect(only(ben).code).toBe(only(ana).code);
    ana.hub.answer(ben1.key, true);
    await settle(20);
    expect(only(ana)).toMatchObject({ linked: false, pairing: 'confirmed' });
    expect(ana.known).not.toHaveBeenCalled(); // one yes is not enough
    ben.hub.answer(ana1.key, true);
    await settle(20);
    expect(only(ana).linked).toBe(true);
    expect(only(ben).linked).toBe(true);
    expect(ana.known).toHaveBeenCalledWith(ben1.key, ben.account.me);
    expect(ben.known).toHaveBeenCalledWith(ana1.key, ana.account.me);
    await ana.hub.send(ID(3), { now: 1 });
    await settle(20);
    expect(ben.got).toHaveLength(1);
  });

  test('a yes nobody asked for, and a different code, change nothing', async () => {
    const network = net();
    const [ana, ben] = track(make(network, 2, 'Ana'), make(network, 3, 'Ben'));
    await start(ana, ben);
    await settle(3000);
    const { key } = only(ana);
    ana.hub.answer(key, true); // nobody asked
    await settle(20);
    expect(only(ana).pairing).toBeNull();
    ana.hub.ask(key);
    await settle(20);
    ben.hub.answer(only(ben).key, false);
    await settle(20);
    expect(only(ana).pairing).toBeNull();
    ana.hub.answer(key, true);
    await settle(20);
    expect(only(ana).linked).toBe(false);
    expect(ana.known).not.toHaveBeenCalled();
  });

  test('both tap Connect at the same moment: one question, one code', async () => {
    const network = net();
    const [ana, ben] = track(make(network, 2, 'Ana'), make(network, 3, 'Ben'));
    await start(ana, ben);
    await settle(3000);
    ana.hub.ask(only(ana).key);
    ben.hub.ask(only(ben).key);
    await settle(20);
    expect(only(ana).code).toMatch(/^\d{4}$/);
    expect(only(ben).code).toBe(only(ana).code);
    expect([only(ana).pairing, only(ben).pairing].sort()).toEqual(['asked', 'asking']);
    ana.hub.answer(only(ana).key, true);
    ben.hub.answer(only(ben).key, true);
    await settle(20);
    expect(only(ana).linked && only(ben).linked).toBe(true);
  });

  /** A phone that says whatever it likes inside a real private line. */
  const cheat = async (network: ReturnType<typeof net>, ip: string, me: LanPerson) => {
    const native = network.phone(ip);
    const call = callSecurely(newKeyPair(random)!, random)!;
    const heard: any[] = [];
    let line: any = null;
    let closed = false;
    native.onEvent((event: any) => {
      if (event.type === 'close') closed = true;
      if (event.type !== 'line') return;
      const message = JSON.parse(event.text);
      if (message.t !== 'k2') return void heard.push(line.open(message));
      const { reply, channel } = call.next(message);
      line = channel;
      void native.send(id, reply);
    });
    const id = await native.connect('192.168.43.2', 53360);
    await native.send(id, call.first);
    await settle(20);
    const say = async (message: object) => {
      await native.send(id, line.seal(message));
      await settle(20);
    };
    await say({ t: 'hi', known: false, net: false, inst: ip, me });
    return { say, heard: (step: string) => heard.filter((one) => one?.step === step), closed: () => closed };
  };

  test('somebody in between cannot try codes until two are equal', async () => {
    const network = net();
    const [ana] = track(make(network, 2, 'Ana'));
    await start(ana);
    const eve = await cheat(network, '192.168.43.9', person(3, 'Ben'));
    // The half that follows must be the promised one.
    await eve.say({ t: 'pair', step: 'ask', c: toBase64(promiseOf(random(HALF))) });
    expect(eve.heard('num')).toHaveLength(1);
    expect(only(ana)).toMatchObject({ pairing: 'asked', code: '' }); // nothing to compare yet
    await eve.say({ t: 'pair', step: 'yes' });
    ana.hub.answer(only(ana).key, true); // no code was shown: does not count
    await settle(20);
    expect(only(ana)).toMatchObject({ pairing: 'asked', linked: false });
    await eve.say({ t: 'pair', step: 'open', n: toBase64(random(HALF)) });
    expect(eve.closed()).toBe(true);
    expect(ana.hub.getStatus().remotes).toEqual([]);
    // And only a few questions are answered, whoever asks.
    await settle(20000);
    const mallory = await cheat(network, '192.168.43.10', person(4, 'Mallory'));
    for (let i = 0; i < 8; i += 1) {
      await mallory.say({ t: 'pair', step: 'ask', c: toBase64(promiseOf(random(HALF))) });
      await mallory.say({ t: 'pair', step: 'no' });
    }
    expect(mallory.heard('num')).toHaveLength(4);
    expect(mallory.heard('no')).toHaveLength(4);
    expect(ana.known).not.toHaveBeenCalled();
  });

  test('who they said they were when it began is who gets known', async () => {
    const network = net();
    const [ana] = track(make(network, 2, 'Ana'));
    await start(ana);
    const eve = await cheat(network, '192.168.43.9', person(4, 'Eve'));
    const half = random(HALF);
    const ask = async () => {
      await eve.say({ t: 'pair', step: 'ask', c: toBase64(promiseOf(half)) });
      await eve.say({ t: 'pair', step: 'open', n: toBase64(half) });
      expect(only(ana)).toMatchObject({ pairing: 'asked', person: { name: 'Eve' }, code: expect.stringMatching(/^\d{4}$/) });
    };
    await ask();
    await eve.say({ t: 'hi', known: false, net: false, inst: 'e', me: person(3, 'Ben') });
    expect(only(ana).pairing).toBeNull(); // somebody else now: it is over
    await eve.say({ t: 'hi', known: false, net: false, inst: 'e', me: person(4, 'Eve') });
    await ask();
    await eve.say({ t: 'hi', known: true, net: false, inst: 'e', me: { ...person(4, 'Your bank'), pic: 'https://x.test/y.png' } });
    ana.hub.answer(only(ana).key, true);
    await eve.say({ t: 'pair', step: 'yes' });
    expect(ana.known).toHaveBeenCalledWith(only(ana).key, person(4, 'Eve'));
    // Nobody is me.
    const copy = await cheat(network, '192.168.43.11', ana.account.me);
    expect(ana.hub.getStatus().remotes.some((one) => one.person?.name === 'Ana')).toBe(false);
    await copy.say({ t: 'pair', step: 'ask', c: toBase64(promiseOf(half)) });
    expect(copy.heard('num')).toHaveLength(0);
  });

  test('a phone with the server stays hidden from strangers, not from known people', async () => {
    const network = net();
    const [ana, ben, cat] = track(make(network, 2, 'Ana'), make(network, 3, 'Ben'), make(network, 4, 'Cat'));
    know(ana, ben);
    ben.hub.setServerOnline(true);
    await start(ana, ben, cat);
    await settle(4000);
    const seenByCat = cat.hub.getStatus().remotes;
    expect(seenByCat.map((r) => r.person?.name).sort()).toEqual(['Ana', undefined]);
    const ben1 = seenByCat.find((r) => !r.person)!;
    expect(cat.hub.ask(ben1.key)).toBe(false);
    expect(ana.hub.getStatus().remotes.find((r) => r.linked)).toMatchObject({ person: { name: 'Ben' }, online: true });
    expect(ana.hub.needsLan(ID(3))).toBe(false);
    expect(ben.hub.needsLan(ID(2))).toBe(true);
    // Ben opens the list of nearby phones: now he shows himself.
    ben.hub.setBrowsing(true);
    await settle(100);
    expect(cat.hub.getStatus().remotes.map((r) => r.person?.name).sort()).toEqual(['Ana', 'Ben']);
  });

  test('somebody with a key that is not theirs is not linked', async () => {
    const network = net();
    const [ana, ben, eve] = track(make(network, 2, 'Ana'), make(network, 3, 'Ben'), make(network, 4, 'Eve'));
    know(ana, ben);
    eve.account.me = { ...ben.account.me }; // says it is Ben
    eve.account.known.set(toBase64(ana.account.keys.open), ana.account.me);
    await start(ana, eve);
    await settle(4000);
    expect(only(ana).linked).toBe(false);
    expect(ana.hub.isLinked(ID(3))).toBe(false);
    // And a known key cannot start speaking as another person either.
    ana.account.known.set(toBase64(eve.account.keys.open), person(4, 'Eve'));
    ana.hub.knownChanged();
    await settle(20);
    expect(ana.hub.isLinked(ID(3))).toBe(false);
    expect(ana.hub.isLinked(ID(4))).toBe(false);
    void eve;
  });

  test('both looking at the same moment leaves one line', async () => {
    const network = net();
    const [ana, ben] = track(make(network, 2, 'Ana'), make(network, 3, 'Ben'));
    know(ana, ben);
    await Promise.all([ana.hub.start(ana.account), ben.hub.start(ben.account)]);
    await settle(5000);
    expect(only(ana).linked).toBe(true);
    expect(only(ben).linked).toBe(true);
    expect(network.open()).toBe(1);
    await settle(60000);
    expect(network.open()).toBe(1);
    expect(ana.links).toEqual(['+Ben']);
    expect(ben.links).toEqual(['+Ana']);
  });

  test('a phone that leaves the network is noticed, and linked again when it is back', async () => {
    const network = net();
    const [ana, ben] = track(make(network, 2, 'Ana'), make(network, 3, 'Ben'));
    know(ana, ben);
    await start(ana, ben);
    await settle(3000);
    network.cut(ben.native.ip, true);
    await settle(20000);
    expect(ana.hub.isLinked(ID(3))).toBe(false);
    expect(ben.hub.isLinked(ID(2))).toBe(false);
    network.cut(ben.native.ip, false);
    ben.hub.networkChanged();
    await settle(15000);
    expect(ana.hub.isLinked(ID(3))).toBe(true);
    await ben.hub.send(ID(2), { again: 1 });
    await settle(20);
    expect(ana.got).toHaveLength(1);
    // Closing the app says so at once.
    ben.hub.stop();
    await settle(20);
    expect(ana.hub.getStatus().remotes).toEqual([]);
  });

  test('a phone with the server does not search, and searches when the server is gone', async () => {
    const network = net();
    const [ana] = track(make(network, 2, 'Ana'));
    ana.hub.setServerOnline(true);
    await start(ana);
    await settle(60000);
    expect(ana.native.scans).toBe(0);
    ana.hub.setServerOnline(false);
    await settle(2000);
    expect(ana.native.scans).toBe(1);
    ana.hub.setServerOnline(true);
    await settle(60000);
    expect(ana.native.scans).toBe(1);
  });

  test('rubbish and broken lines close the connection and nothing else', async () => {
    const network = net();
    const [ana] = track(make(network, 2, 'Ana'));
    await start(ana);
    await settle(100);
    const stranger = network.phone('192.168.43.9');
    const heard: any[] = [];
    stranger.onEvent((event) => heard.push(event));
    const conn = await stranger.connect('192.168.43.2', 53360);
    await stranger.send(conn, 'not json');
    await stranger.send(conn, JSON.stringify({ t: 'm', from: 'x' }));
    await stranger.send(conn, JSON.stringify({ t: 'hello', app: 'connect-lan', v: 1 }));
    await settle(20);
    expect(heard).toHaveLength(1);
    expect(JSON.parse(heard[0].text)).toMatchObject({ t: 'here', app: 'connect-lan' });
    expect(heard[0].text).not.toContain('Ana');
    await stranger.send(conn, JSON.stringify({ t: 'x', d: 'AAAA' }));
    await settle(20);
    expect(heard[heard.length - 1].type).toBe('close');
    const other = await stranger.connect('192.168.43.2', 53360);
    await stranger.send(other, JSON.stringify({ t: 'k1', app: 'connect-lan', v: 1, e: 'zz', c: '' }));
    await settle(20);
    expect(ana.hub.getStatus().remotes).toEqual([]);
    expect(ana.got).toEqual([]);
  });
});
