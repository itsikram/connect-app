// "Tap phones to join" for the two screens that use it: the Nearby sheet
// (a phone looking for a game) and the waiting room (the phone hosting one).
// What the phones say to each other is in ./tap.ts, the NFC itself in
// ./native.ts (tapNative).
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { tapNative, type TapState } from './native';
import { lanAddresses } from './network';
import { LUDO_LAN, type LanAddress, type LanIdentity, type LanRoom, type LanStatus } from './session';
import { guestCard, hostCard, joinFromCard, readCard, tapErrorText, tapOutcome, tapProblem, type TapGame } from './tap';

/**
 * What the screen offers:
 *  - 'ready': Android with NFC on. Nothing to press, the phones just touch.
 *  - 'off':   Android with NFC switched off (offer `openSettings`).
 *  - 'scan':  iPhone. A button starts Apple's NFC sheet (`scan` / `invite`).
 *  - null:    no tap on this phone or in this build.
 */
export type TapMode = 'ready' | 'off' | 'scan' | null;

/** This phone's NFC, read again whenever the app comes back (it may have been switched on meanwhile). */
export const useTapState = (active: boolean): TapState | null => {
  const [state, setState] = useState<TapState | null>(null);
  useEffect(() => {
    if (!active || tapNative.kind === 'none') return undefined;
    let alive = true;
    const read = () => {
      tapNative.state().then((next) => {
        if (alive) setState((old) => (old && old.supported === next.supported && old.enabled === next.enabled && old.hce === next.hce ? old : next));
      });
    };
    read();
    const sub = AppState.addEventListener('change', (now) => {
      if (now === 'active') read();
    });
    // The quick NFC panel on Android does not always send the app to the background.
    const timer = tapNative.kind === 'android' ? setInterval(read, 4000) : null;
    return () => {
      alive = false;
      sub.remove();
      if (timer) clearInterval(timer);
    };
  }, [active]);
  return active ? state : null;
};

const modeFor = (state: TapState | null, needCard: boolean): TapMode => {
  if (tapNative.kind === 'ios') return state?.supported ? 'scan' : null;
  if (tapNative.kind !== 'android' || !state?.supported) return null;
  if (needCard && !state.hce) return null;
  return state.enabled ? 'ready' : 'off';
};

type Joiner = {
  findAt(me: LanIdentity | null, ips: string[], port: number): Promise<LanRoom[]>;
  joinRoom(me: LanIdentity, room: Pick<LanRoom, 'ip' | 'port' | 'gameId'>): Promise<{ ok: boolean; gameId?: string; message?: string }>;
};

interface GuestTapOptions {
  /** The Join tab is on screen. */
  active: boolean;
  me: LanIdentity;
  lan: Joiner;
  onJoined: (gameId: string, take: boolean) => void;
  onMessage: (text: string) => void;
  /** A join started by a tap is in flight. */
  onBusy?: (busy: boolean) => void;
  game?: TapGame;
}

/** A phone looking for a game: joins the host it is tapped against. */
export const useGuestTap = ({ active, me, lan, onJoined, onMessage, onBusy, game = LUDO_LAN }: GuestTapOptions) => {
  const state = useTapState(active);
  const mode = modeFor(state, false);
  const [scanning, setScanning] = useState(false);
  const live = useRef({ me, lan, onJoined, onMessage, onBusy, game });
  live.current = { me, lan, onJoined, onMessage, onBusy, game };
  const joining = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** The other phone's card arrived, read by this phone or written to it. */
  const handle = useCallback(async (text: string) => {
    if (joining.current) return;
    const now = live.current;
    const outcome = tapOutcome('guest', readCard(text, now.game));
    if (outcome.kind !== 'join') {
      now.onMessage(tapProblem(outcome, now.game.title));
      return;
    }
    joining.current = true;
    now.onBusy?.(true);
    const result = await joinFromCard(now.lan, now.me, outcome.card);
    joining.current = false;
    if (!mounted.current) return;
    live.current.onBusy?.(false);
    if (result.ok === true) live.current.onJoined(result.gameId, result.take);
    else live.current.onMessage((result as { message: string }).message);
  }, []);

  // Android: read phones held against this one, and be readable for an iPhone host.
  const name = me.name;
  const hce = Boolean(state?.hce);
  useEffect(() => {
    if (!active || tapNative.kind !== 'android' || mode !== 'ready') return undefined;
    const mine = guestCard({ name }, live.current.game);
    if (hce) tapNative.setCard(mine);
    tapNative.setReader(true, mine, hce);
    const off = tapNative.onEvent((event) => {
      if (event.type === 'error') {
        const text = tapErrorText(event.code, live.current.game.title);
        if (text && !joining.current) live.current.onMessage(text);
        return;
      }
      handle(event.text);
    });
    return () => {
      off();
      tapNative.setReader(false, null, false);
      tapNative.setCard(null);
    };
  }, [active, mode, name, hce, handle]);

  // iPhone: one scan under Apple's sheet.
  const scan = useCallback(async () => {
    if (tapNative.kind !== 'ios' || scanning || joining.current) return;
    setScanning(true);
    const result = await tapNative.scan(
      guestCard({ name: live.current.me.name }, live.current.game),
      "Hold the top of your iPhone against the back of the host's phone.",
      'Found the game',
    );
    if (mounted.current) setScanning(false);
    if (result.card) {
      handle(result.card);
      return;
    }
    const text = tapErrorText(result.error, live.current.game.title);
    if (text && mounted.current) live.current.onMessage(text);
  }, [scanning, handle]);

  useEffect(
    () => () => {
      if (tapNative.kind === 'ios') tapNative.cancelScan();
    },
    [],
  );

  return { mode, scanning, scan, openSettings: tapNative.openSettings, sideload: tapNative.sideload };
};

interface HostTapOptions {
  /** The waiting room of a nearby game this phone hosts is on screen. */
  active: boolean;
  name?: string;
  status: Pick<LanStatus, 'role' | 'gameId' | 'port' | 'hostIp'>;
  /** A short line for the person: who tapped, or why it did not work. */
  onNote: (text: string) => void;
  addresses?: () => Promise<LanAddress[]>;
  game?: TapGame;
}

/** The hosting phone: friends tap it to get the room. */
export const useHostTap = ({ active, name, status, onNote, addresses = lanAddresses, game = LUDO_LAN }: HostTapOptions) => {
  const state = useTapState(active);
  const mode = modeFor(state, true);
  const [scanning, setScanning] = useState(false);
  const live = useRef({ onNote, addresses, status, name, game });
  live.current = { onNote, addresses, status, name, game };
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Android: answer as a card that holds the room.
  const { role, gameId, port, hostIp } = status;
  useEffect(() => {
    if (!active || tapNative.kind !== 'android' || mode !== 'ready') return undefined;
    let alive = true;
    live.current
      .addresses()
      .catch(() => [] as LanAddress[])
      .then((own) => {
        if (alive) tapNative.setCard(hostCard({ name }, { role, gameId, port, hostIp }, own, live.current.game));
      });
    const off = tapNative.onEvent((event) => {
      if (event.type !== 'tapped') return;
      const outcome = tapOutcome('host', readCard(event.text, live.current.game));
      live.current.onNote(outcome.kind === 'sent' ? `${outcome.name} tapped your phone and is joining.` : tapProblem(outcome, live.current.game.title));
    });
    return () => {
      alive = false;
      off();
      tapNative.setCard(null);
    };
  }, [active, mode, name, role, gameId, port, hostIp]);

  // iPhone: read the friend's phone and write the room to it.
  const invite = useCallback(async () => {
    if (tapNative.kind !== 'ios' || scanning) return;
    const now = live.current;
    const own = await now.addresses().catch(() => [] as LanAddress[]);
    const card = hostCard({ name: now.name }, now.status, own, now.game);
    if (!card) {
      now.onNote("This iPhone isn't on Wi-Fi or a hotspot yet, so there is no room to hand over.");
      return;
    }
    setScanning(true);
    const result = await tapNative.scan(card, "Hold the top of your iPhone against the back of your friend's phone.", 'Room sent');
    if (!mounted.current) return;
    setScanning(false);
    if (!result.card) {
      const text = tapErrorText(result.error, live.current.game.title);
      if (text) live.current.onNote(text);
      return;
    }
    const outcome = tapOutcome('host', readCard(result.card, live.current.game));
    if (outcome.kind !== 'sent') live.current.onNote(tapProblem(outcome, live.current.game.title));
    else if (result.written) live.current.onNote(`Room sent to ${outcome.name}. They join in a moment.`);
    else live.current.onNote(`Couldn't hand the room to ${outcome.name}. Tap again and hold a little longer.`);
  }, [scanning]);

  useEffect(
    () => () => {
      if (tapNative.kind === 'ios') tapNative.cancelScan();
    },
    [],
  );

  return { mode, scanning, invite, openSettings: tapNative.openSettings };
};
