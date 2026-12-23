/**
 * Tap to join, as the two screens use it (useGuestTap in the Nearby sheet,
 * useHostTap in the waiting room), against a stand-in for the phone's NFC.
 */
import React from 'react';

const mockTap: any = {
  kind: 'android',
  sideload: false,
  nfc: { supported: true, enabled: true, hce: true },
  card: undefined as string | null | undefined,
  reader: null as null | { hello: string | null; breaks: boolean },
  listeners: new Set<(event: any) => void>(),
  scans: [] as any[],
  scanResult: { error: 'cancelled' } as any,
  settings: 0,
  cancels: 0,
};

jest.mock('../src/lib/ludo/lan/native', () => ({
  lanNative: { supported: true },
  tapNative: {
    get kind() {
      return mockTap.kind;
    },
    get sideload() {
      return mockTap.sideload;
    },
    state: async () => mockTap.nfc,
    setCard: (card: string | null) => {
      mockTap.card = card;
    },
    setReader: async (on: boolean, hello: string | null, breaks: boolean) => {
      mockTap.reader = on ? { hello, breaks } : null;
      return on;
    },
    scan: async (hello: string, prompt: string, doneText: string) => {
      mockTap.scans.push({ hello, prompt, doneText });
      return mockTap.scanResult;
    },
    cancelScan: () => {
      mockTap.cancels += 1;
    },
    openSettings: () => {
      mockTap.settings += 1;
    },
    onEvent: (listener: (event: any) => void) => {
      mockTap.listeners.add(listener);
      return () => mockTap.listeners.delete(listener);
    },
  },
}));
jest.mock('../src/lib/ludo/lan/network', () => ({
  lanAddresses: async () => [{ ip: '192.168.43.1', prefix: 24 }],
  lanNetwork: async () => ({ type: 'wifi', ssid: null, hotspot: false, ips: [{ ip: '192.168.43.1', prefix: 24 }] }),
}));

const { act, create } = require('react-test-renderer');
const { useGuestTap, useHostTap } = require('../src/lib/ludo/lan/useTap');
const { guestCard, hostCard, readCard } = require('../src/lib/ludo/lan/tap');

const ME = { profileId: 'me1', name: 'Ana' };
const HOST_CARD = JSON.stringify({ a: 'connect-ludo', v: 1, r: 'h', n: 'Rafi', i: ['192.168.43.1'], p: 53330, g: 'lan-game1' });
const ROOM = { ip: '192.168.43.1', port: 53330, gameId: 'lan-game1', status: 'lobby', playerCount: 2, joined: 1, open: 1, hostName: 'Rafi', hostAvatar: null, member: false, players: [] };

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await act(async () => { await Promise.resolve(); });
};
const fire = async (event: any) => {
  await act(async () => {
    [...mockTap.listeners].forEach((listener: any) => listener(event));
  });
  await settle();
};

const mountGuest = async (props: { active?: boolean; lan?: any } = {}) => {
  const seen: any = { joined: [], messages: [], busy: [], api: null };
  const lan = props.lan || { findAt: jest.fn(async () => [ROOM]), joinRoom: jest.fn(async () => ({ ok: true, gameId: 'lan-game1' })) };
  const Probe = ({ active }: { active: boolean }) => {
    seen.api = useGuestTap({
      active,
      me: ME,
      lan,
      onJoined: (gameId: string, take: boolean) => seen.joined.push({ gameId, take }),
      onMessage: (text: string) => seen.messages.push(text),
      onBusy: (busy: boolean) => seen.busy.push(busy),
    });
    return null;
  };
  let tree: any;
  await act(async () => {
    tree = create(<Probe active={props.active !== false} />);
  });
  await settle();
  return { seen, lan, tree, setActive: async (active: boolean) => { await act(async () => tree.update(<Probe active={active} />)); await settle(); } };
};

const mountHost = async (status: any) => {
  const seen: any = { notes: [], api: null };
  const Probe = ({ active }: { active: boolean }) => {
    seen.api = useHostTap({ active, name: 'Rafi', status, onNote: (text: string) => seen.notes.push(text) });
    return null;
  };
  let tree: any;
  await act(async () => {
    tree = create(<Probe active />);
  });
  await settle();
  return { seen, tree };
};

beforeEach(() => {
  Object.assign(mockTap, { kind: 'android', sideload: false, nfc: { supported: true, enabled: true, hce: true }, card: undefined, reader: null, scans: [], scanResult: { error: 'cancelled' }, settings: 0, cancels: 0 });
  mockTap.listeners.clear();
  jest.useRealTimers();
});

describe('Android phone looking for a game', () => {
  it('reads phones held against it and can be read by an iPhone host', async () => {
    const { seen, tree } = await mountGuest();
    expect(seen.api.mode).toBe('ready');
    expect(readCard(mockTap.card)).toEqual({ role: 'guest', name: 'Ana' });
    expect(mockTap.reader).toEqual({ hello: guestCard(ME), breaks: true });
    await act(async () => tree.unmount());
    expect(mockTap.reader).toBeNull();
    expect(mockTap.card).toBeNull();
    expect(mockTap.listeners.size).toBe(0);
  });

  it('joins the host it read', async () => {
    const { seen, lan, tree } = await mountGuest();
    await fire({ type: 'card', text: HOST_CARD });
    expect(lan.findAt).toHaveBeenCalledWith(ME, ['192.168.43.1'], 53330);
    expect(lan.joinRoom).toHaveBeenCalledWith(ME, ROOM);
    expect(seen.joined).toEqual([{ gameId: 'lan-game1', take: true }]);
    expect(seen.busy).toEqual([true, false]);
    expect(seen.messages).toEqual([]);
    await act(async () => tree.unmount());
  });

  it('joins when an iPhone host read this phone and wrote its room to it', async () => {
    const { seen, tree } = await mountGuest();
    await fire({ type: 'tapped', text: HOST_CARD });
    expect(seen.joined).toEqual([{ gameId: 'lan-game1', take: true }]);
    await act(async () => tree.unmount());
  });

  it('says why when the other phone is not hosting, or the tap failed', async () => {
    const { seen, lan, tree } = await mountGuest();
    await fire({ type: 'card', text: guestCard({ name: 'Bela' }) });
    await fire({ type: 'error', code: 'not_ready' });
    await fire({ type: 'card', text: '{"a":"something else"}' });
    expect(lan.joinRoom).not.toHaveBeenCalled();
    expect(seen.joined).toEqual([]);
    expect(seen.messages[0]).toMatch(/Bela isn't hosting/);
    expect(seen.messages[1]).toMatch(/Nearby/);
    expect(seen.messages[2]).toMatch(/different version/);
    await act(async () => tree.unmount());
  });

  it('says so when the host is on another network', async () => {
    const lan = { findAt: jest.fn(async () => []), joinRoom: jest.fn() };
    const { seen, tree } = await mountGuest({ lan });
    jest.useFakeTimers();
    await act(async () => {
      [...mockTap.listeners].forEach((listener: any) => listener({ type: 'card', text: HOST_CARD }));
    });
    for (let i = 0; i < 6; i += 1) {
      await act(async () => {
        jest.advanceTimersByTime(400);
        await Promise.resolve();
      });
    }
    jest.useRealTimers();
    await settle();
    expect(lan.findAt).toHaveBeenCalledTimes(2);
    expect(lan.joinRoom).not.toHaveBeenCalled();
    expect(seen.messages[0]).toMatch(/can't reach it/);
    expect(seen.busy).toEqual([true, false]);
    await act(async () => tree.unmount());
  });

  it('a second tap while the first join is under way is ignored', async () => {
    let release: (value: any) => void = () => {};
    const lan = { findAt: jest.fn(async () => [ROOM]), joinRoom: jest.fn(() => new Promise((resolve) => (release = resolve))) };
    const { seen, tree } = await mountGuest({ lan });
    await fire({ type: 'card', text: HOST_CARD });
    await fire({ type: 'card', text: HOST_CARD });
    await fire({ type: 'error', code: 'lost' });
    expect(lan.joinRoom).toHaveBeenCalledTimes(1);
    await act(async () => release({ ok: true, gameId: 'lan-game1' }));
    await settle();
    expect(seen.joined).toHaveLength(1);
    expect(seen.messages).toEqual([]);
    await act(async () => tree.unmount());
  });

  it('with NFC switched off it offers the switch and reads nothing', async () => {
    mockTap.nfc = { supported: true, enabled: false, hce: true };
    const { seen, tree } = await mountGuest();
    expect(seen.api.mode).toBe('off');
    expect(mockTap.reader).toBeNull();
    seen.api.openSettings();
    expect(mockTap.settings).toBe(1);
    await act(async () => tree.unmount());
  });

  it('a phone without NFC shows nothing; one that cannot answer as a card still reads', async () => {
    mockTap.nfc = { supported: false, enabled: false, hce: false };
    const none = await mountGuest();
    expect(none.seen.api.mode).toBeNull();
    await act(async () => none.tree.unmount());

    mockTap.nfc = { supported: true, enabled: true, hce: false };
    mockTap.card = undefined;
    const reader = await mountGuest();
    expect(reader.seen.api.mode).toBe('ready');
    expect(mockTap.reader).toEqual({ hello: guestCard(ME), breaks: false });
    expect(mockTap.card).toBeUndefined();
    await act(async () => reader.tree.unmount());
  });

  it('stops reading when the Join tab goes away', async () => {
    const { seen, setActive, tree } = await mountGuest();
    expect(mockTap.reader).not.toBeNull();
    await setActive(false);
    expect(mockTap.reader).toBeNull();
    expect(seen.api.mode).toBeNull();
    await act(async () => tree.unmount());
  });
});

describe('iPhone looking for a game', () => {
  beforeEach(() => {
    mockTap.kind = 'ios';
    mockTap.nfc = { supported: true, enabled: true, hce: false };
  });

  it('scans on the button and joins the Android host it read', async () => {
    const { seen, lan, tree } = await mountGuest();
    expect(seen.api.mode).toBe('scan');
    expect(mockTap.reader).toBeNull();
    mockTap.scanResult = { card: HOST_CARD, written: true };
    await act(async () => {
      await seen.api.scan();
    });
    await settle();
    expect(mockTap.scans).toHaveLength(1);
    expect(readCard(mockTap.scans[0].hello)).toEqual({ role: 'guest', name: 'Ana' });
    expect(lan.joinRoom).toHaveBeenCalledWith(ME, ROOM);
    expect(seen.joined).toEqual([{ gameId: 'lan-game1', take: true }]);
    await act(async () => tree.unmount());
    expect(mockTap.cancels).toBe(1);
  });

  it('closing the sheet says nothing; a real failure says why', async () => {
    const { seen, tree } = await mountGuest();
    await act(async () => {
      await seen.api.scan();
    });
    expect(seen.messages).toEqual([]);
    mockTap.scanResult = { error: 'not_ready' };
    await act(async () => {
      await seen.api.scan();
    });
    expect(seen.messages).toHaveLength(1);
    expect(seen.messages[0]).toMatch(/Nearby/);
    await act(async () => tree.unmount());
  });

  it('a sideloaded iPhone build has no tap', async () => {
    mockTap.kind = 'none';
    mockTap.sideload = true;
    const { seen, tree } = await mountGuest();
    expect(seen.api.mode).toBeNull();
    expect(seen.api.sideload).toBe(true);
    await act(async () => tree.unmount());
  });
});

describe('the hosting phone', () => {
  const STATUS = { role: 'host', gameId: 'lan-game1', port: 53330, hostIp: '192.168.43.1' };

  it('Android answers as a card that holds the room, and stops when the waiting room closes', async () => {
    const { seen, tree } = await mountHost(STATUS);
    expect(seen.api.mode).toBe('ready');
    expect(readCard(mockTap.card)).toEqual({ role: 'host', name: 'Rafi', ips: ['192.168.43.1'], port: 53330, gameId: 'lan-game1' });
    expect(mockTap.reader).toBeNull();
    await fire({ type: 'tapped', text: guestCard({ name: 'Ana' }) });
    expect(seen.notes).toEqual(['Ana tapped your phone and is joining.']);
    await act(async () => tree.unmount());
    expect(mockTap.card).toBeNull();
  });

  it('Android without card support offers no tap for hosting', async () => {
    mockTap.nfc = { supported: true, enabled: true, hce: false };
    const { seen, tree } = await mountHost(STATUS);
    expect(seen.api.mode).toBeNull();
    expect(mockTap.card).toBeUndefined();
    await act(async () => tree.unmount());
  });

  it('iPhone reads the friend\'s Android phone and writes the room to it', async () => {
    mockTap.kind = 'ios';
    mockTap.nfc = { supported: true, enabled: true, hce: false };
    const { seen, tree } = await mountHost(STATUS);
    expect(seen.api.mode).toBe('scan');
    mockTap.scanResult = { card: guestCard({ name: 'Ana' }), written: true };
    await act(async () => {
      await seen.api.invite();
    });
    expect(mockTap.scans[0].hello).toBe(hostCard({ name: 'Rafi' }, STATUS, [{ ip: '192.168.43.1', prefix: 24 }]));
    expect(seen.notes).toEqual(['Room sent to Ana. They join in a moment.']);

    mockTap.scanResult = { card: guestCard({ name: 'Ana' }), written: false };
    await act(async () => {
      await seen.api.invite();
    });
    expect(seen.notes[1]).toMatch(/Couldn't hand the room to Ana/);

    mockTap.scanResult = { card: HOST_CARD, written: true };
    await act(async () => {
      await seen.api.invite();
    });
    expect(seen.notes[2]).toMatch(/Rafi is hosting a game too/);
    await act(async () => tree.unmount());
  });
});
