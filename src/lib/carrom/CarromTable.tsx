import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Share, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ChessSheet, Pair, type SheetContent } from '../chess/ChessSheet';
import { Header } from '../chess/Header';
import { PeoplePicker } from '../chess/pickers';
import { resultCard } from '../chess/resultCard';
import { Banner, LiveInvite, Message, Notice, Paused, Reconnecting, WaitingRoom, useKeepAwake } from '../chess/tableParts';
import { C, shortName } from '../chess/theme';
import { Avatar, Btn, Tool } from '../chess/ui';
import { resolveChessInvite } from '../chess/useChessInvites';
import { useSeatEditor } from '../chess/useSeatEditor';
import { SITE } from '../../config/legalLinks';
import { useHostTap } from '../ludo/lan';
import { LockedRoom, RoomPanel, useGameRoom } from '../gameRoom';
import { useBoardRoom } from '../ludo/useBoardRoom';
import { useConnectSearch } from '../ludo/useConnectSearch';
import { useConnectionHealth } from '../ludo/useConnectionHealth';
import { createAimSender, createAimStore, pinOf, stepAlong, turnWay, wayTo, type Way } from './aim';
import { Board } from './Board';
import { tick } from './feel';
import { howToPlay } from './howToPlay';
import { useCarromLink } from './device';
import { CARROM_LAN, carromLan } from './lan';
import { LEVEL_TEXT } from './pickers';
import { PieceArt } from './PieceArt';
import { PlaceSlider } from './PlaceSlider';
import { PlayerBar } from './PlayerBar';
import { ShotBar } from './ShotBar';
import { StepButton } from './StepButton';
import { TableMenu } from './TableMenu';
import { SIZE, nearestFree } from './physics';
import { POINTS_TO_WIN } from './rules';
import { soundFor } from './sounds';
import { useCarromMatch } from './useCarromMatch';
import { useComputerPlayer } from './useComputerPlayer';
import { usePullBack } from './usePullBack';
import { VARIANT_NAMES, outcomeText, resultText } from './words';
import type { CarromScreenProps } from './CarromMenu';
import type { Aim, AimEvent, CarromAnswer, CarromPlayer, CarromShot, Spot } from './types';

const TURN_KEY = 'carrom.turnBoard'; // "0" when the board should stay still in pass & play
const HINT_KEY = 'carrom.slideHintSeen'; // how to shoot, told once on this phone
const TURN_AFTER_MS = 650;
const RESULT_AFTER_MS = 900;
const SAY_MS = 1600;
const PAGE_END = 8;
const SLIDER = 52;
const SLIDER_SLIM = 46;
const TOOLS = 58;
const TOOLS_SLIM = 48;
const MIDDLE: Spot = [SIZE / 2, SIZE / 2];
/** One tap, held down, and held for longer: degrees, and board units for the striker. */
const TURNS = [0.1, 0.2, 0.6];
const STEPS = [4, 6, 14];
const LONG_COUNT = 14;
const stepOf = (sizes: number[], count: number) => sizes[count === 0 ? 0 : count < LONG_COUNT ? 1 : 2];
type Ask = 'resign' | 'restart';
const ANSWER_TEXT: Record<string, string> = { rematch_declined: "They don't want a rematch now." };
const GONE: Record<string, [string, string]> = {
  not_found: ['Game not found', 'It was finished or deleted, or the link is wrong.'],
  replaced: ['The computer plays for you now', 'You were away and the other player went on without you.'],
  host_left: ['This game was deleted', 'The player who started it removed it.'],
  nearby: ['This nearby game is over', 'It ended, or the other phone is out of reach.'],
  default: ['This game has ended', "It isn't available any more."],
};

interface Said {
  id: number;
  text: string;
  tone: 'good' | 'bad' | 'plain';
}

/** What a shot did, on one line over the board. */
const Saying: React.FC<{ said: Said; still: boolean }> = ({ said, still }) => {
  const time = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    if (!still) Animated.timing(time, { toValue: 1, duration: 200, useNativeDriver: true }).start();
  }, [time, still]);
  return (
    <View style={styles.saying} pointerEvents="none">
      <Animated.View
        testID="carrom-said"
        style={[
          styles.said,
          said.tone === 'good' && styles.saidGood,
          said.tone === 'bad' && styles.saidBad,
          { opacity: time, transform: [{ scale: time.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }] },
        ]}
      >
        <Text style={styles.saidText} numberOfLines={2}>
          {said.text}
        </Text>
      </Animated.View>
    </View>
  );
};

/** One game: the board, both players, the striker's slider, and everything around it. */
export const CarromTable: React.FC<CarromScreenProps & { gameId: string; acceptInvite: boolean }> = ({
  gameId,
  acceptInvite,
  me,
  myProfile,
  sound,
  invites,
  notice,
  setNotice,
  reduceMotion,
  onOpenGame,
  onShowMenu,
  onShareWin,
}) => {
  const room = useBoardRoom();
  const link = useCarromLink(gameId, me);
  const { nearby } = link;
  const [store] = useState(createAimStore);
  const [removed, setRemoved] = useState<string | null>(null);
  const [turnBoard, setTurnBoard] = useState(true);
  const [facing, setFacing] = useState<number | null>(null); // pass & play: the seat the board is turned to
  const [showResult, setShowResult] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [pull, setPull] = usePullBack();
  const [hint, setHint] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [inviting, setInviting] = useState(false);
  const [acceptFailed, setAcceptFailed] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const leavingRef = useRef(false);
  const autoAcceptRef = useRef(false);
  const lastAimRef = useRef<AimEvent | null>(null); // the other player's, also when it comes too early
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const live = useRef<{ onEvent: (kind: string, detail?: any) => void; onAim: () => void; keepsResult?: boolean; canAim?: boolean; aimAgain?: () => void }>({ onEvent: () => {}, onAim: () => {} });

  useEffect(() => {
    const all = timers.current;
    return () => all.forEach((timer) => clearTimeout(timer));
  }, []);
  const later = useCallback((ms: number, fn: () => void) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      fn();
    }, ms);
    timers.current.add(timer);
  }, []);

  const { snapshot, joinInfo, actions } = useCarromMatch({
    link,
    gameId,
    still: reduceMotion,
    onEvent: (kind, detail) => live.current.onEvent(kind, detail),
    onAim: (aim) => {
      lastAimRef.current = aim;
      live.current.onAim();
    },
    onRemoved: (reason) => {
      // The other phone closed a nearby game that was over: its result stays.
      if (!leavingRef.current && !live.current.keepsResult) setRemoved(reason);
    },
  });

  const { state, playing: shot, settled } = snapshot;
  const players = state?.players || [];
  const mySeat = players.findIndex((p) => p.kind === 'human' && String(p.profileId) === String(me));
  const isMember = mySeat >= 0;
  const isHost = Boolean(state && String(state.hostId) === String(me));
  const mode = state?.mode;
  const lobby = state?.status === 'lobby';
  const playing = state?.status === 'playing';
  const ended = state?.status === 'ended';
  const paused = Boolean(state?.paused);
  const other: CarromPlayer | undefined = players[mySeat === 1 ? 0 : 1];
  const withPerson = isMember && other?.kind === 'human';
  const lostNearby = nearby && link.gone && !ended;
  const gone = Boolean(removed) || joinInfo.status === 'not_found' || lostNearby;
  const { room: gameRoom, setPassword } = useGameRoom({ emit: link.emit, game: 'carrom', gameId, open: lobby && isMember && mode === 'online' && !nearby && link.isConnected });
  const turnSeat = state?.turnSeat ?? 0;
  const names = players.map(shortName);
  // Two people at one phone are both called by their names.
  const viewer = mode === 'local' ? -1 : mySeat;

  live.current = {
    keepsResult: nearby && ended,
    onAim: () => {
      const aim = lastAimRef.current;
      if (!aim || !state || !settled || paused || aim.seat === mySeat || aim.seat !== turnSeat || aim.shots !== state.shots) return;
      const { x, dx, dy, power } = aim;
      store.set({ x, aim: dx !== undefined && dy !== undefined && power !== undefined ? { dx, dy, power } : null, mine: false });
    },
    onEvent: (kind, detail) => {
      if (gone) return; // the game goes on without this player, or not at all
      const heard = soundFor(kind, detail, { me: mySeat, withPerson });
      if (heard) sound.play(heard[0], { volume: heard[1] });
      if (kind === 'start') setShowResult(false);
      if (kind === 'shot') {
        setSaid(null);
        store.set({ aim: null }); // the other player's last one
      }
      if (kind === 'outcome') {
        const line = outcomeText({ seat: detail.seat, outcome: detail.outcome, variant: detail.state.variant, names, me: viewer });
        if (line) {
          const next = { ...line, id: Date.now() };
          setSaid(next);
          later(SAY_MS, () => setSaid((now) => (now === next ? null : now)));
        }
        const { status, turnSeat: next } = detail.state;
        const whose = status !== 'playing' ? '' : next === viewer ? 'Your turn.' : `${names[next]} plays.`;
        AccessibilityInfo.announceForAccessibility?.([line?.text && `${line.text}.`, whose].filter(Boolean).join(' '));
      }
      if (kind === 'end') {
        // From a shot this is the result itself, else the action that ended the game.
        const { winner } = detail.end || detail;
        const lost = winner === null || (viewer >= 0 && winner !== viewer);
        later(RESULT_AFTER_MS / 2, () => sound.play(lost ? 'lose' : 'win'));
        later(RESULT_AFTER_MS, () => setShowResult(true));
      }
    },
  };

  const health = useConnectionHealth(!(nearby && link.gone), link.isConnected, link.emit, isMember && !gone ? gameId : null, 'carrom:ping');
  const ready = health === 'ok' && link.isConnected;

  useEffect(() => {
    AsyncStorage.getItem(TURN_KEY)
      .then((stored) => stored === '0' && setTurnBoard(false))
      .catch(() => {});
    AsyncStorage.getItem(HINT_KEY)
      .then((stored) => setHint(stored !== '1'))
      .catch(() => {});
  }, []);
  const closeHint = () => {
    setHint(false);
    AsyncStorage.setItem(HINT_KEY, '1').catch(() => {});
  };

  // Pass & play: the board turns to whoever shoots next, once everything rests.
  const turnsAround = mode === 'local' && isMember && turnBoard;
  useEffect(() => {
    if (!turnsAround || !playing) return undefined;
    const timer = setTimeout(() => setFacing(turnSeat), facing === null || facing === turnSeat ? 0 : TURN_AFTER_MS);
    return () => clearTimeout(timer);
  }, [turnsAround, playing, turnSeat, facing]);
  const turned = (turnsAround ? facing ?? turnSeat : mySeat) === 1;

  const iPlayNow = isMember && (turnSeat === mySeat || (mode === 'local' && isHost));
  const canAim = Boolean(playing && !paused && ready && settled && iPlayNow && (!turnsAround || facing === turnSeat));
  useComputerPlayer({ state, active: isHost && ready && settled && !gone, store, play: actions.shoot });

  // The striker stands ready on the line of whoever plays: where that player
  // had it last, or the nearest free place.
  const placesRef = useRef<Record<number, number>>({});
  const pieces = state?.pieces;
  const boardKey = state && `${state.epoch}.${state.round}.${state.shots}.${turnSeat}`;
  live.current.canAim = canAim;
  useEffect(() => {
    if (!pieces) return;
    store.set({ x: nearestFree(pieces, turnSeat, placesRef.current[turnSeat] ?? SIZE / 2) ?? SIZE / 2, aim: null, pin: null, mine: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardKey, store]);
  // An aim that came while the last shot was still rolling here.
  useEffect(() => {
    if (settled) live.current.onAim();
  }, [settled]);

  // The other person sees where this one aims.
  const watched = canAim && withPerson;
  const { emit } = link;
  const sender = useMemo(() => createAimSender((view) => emit('carrom:aim', { gameId, ...view })), [emit, gameId]);
  useEffect(() => sender.stop, [sender]);
  // After a pause or a lost connection they may still see an old aim.
  useEffect(() => {
    if (watched) sender.push(store.get());
  }, [watched, sender, store]);
  const show = useCallback(
    (view: { x?: number; aim?: Aim | null; pin?: Spot | null; look?: number }) => {
      const before = store.get();
      store.set({ ...view, mine: true });
      // Only what is new: a finger that hardly moves must not use up the turn of the next aim.
      if (watched && store.get() !== before) sender.push(store.get());
    },
    [store, sender, watched],
  );
  const placeAt = useCallback(
    (x: number | null) => {
      if (x === null || !canAim) return;
      placesRef.current[turnSeat] = x;
      const { aim, pin, look } = store.get();
      if (pull || !aim || !pin) {
        show({ x });
        return;
      }
      // The striker goes along its line, and goes on aiming at the same thing.
      show({ x, aim: { ...(wayTo(turnSeat, x, pin) || aim), power: 0 }, look: look + 1 });
    },
    [canAim, turnSeat, show, pull, store],
  );
  /** The aim that stays: a direction, until the bar gives it power. */
  const pointTo = useCallback(
    (way: Way, looking = 1) => {
      const { x, look } = store.get();
      show({ aim: { dx: way.dx, dy: way.dy, power: 0 }, pin: pinOf(pieces || [], turnSeat, x, way), look: look + looking });
    },
    [pieces, turnSeat, show, store],
  );
  const onPoint = useCallback(
    (spot: Spot) => {
      const way = canAim && wayTo(turnSeat, store.get().x, spot);
      if (way) pointTo(way);
    },
    [canAim, turnSeat, pointTo, store],
  );
  const lastRef = useRef<{ key: typeof boardKey; way: Way } | null>(null);
  const onTurn = (degrees: number) => {
    const { aim } = store.get();
    if (canAim && aim) pointTo(turnWay(aim, degrees));
  };
  const onPower = useCallback(
    (power: number) => {
      const { aim } = store.get();
      if (canAim && aim) show({ aim: { ...aim, power } });
    },
    [canAim, show, store],
  );
  const soundOn = sound.enabled;
  const onTick = useCallback(() => {
    if (soundOn) tick(); // switched off together, as with every other touch of a game
  }, [soundOn]);
  // There is always a line to start from: at the middle of the board, or the one
  // of a shot that was refused.
  const startAim = useCallback(() => {
    if (!canAim) return;
    const { x, aim, pin } = store.get();
    if (pull) {
      if (pin) show({ aim: null, pin: null });
    } else if (!aim) pointTo(lastRef.current?.key === boardKey ? lastRef.current.way : wayTo(turnSeat, x, MIDDLE)!, 0);
  }, [canAim, boardKey, pull, turnSeat, pointTo, show, store]);
  live.current.aimAgain = startAim;
  useEffect(startAim, [startAim]);
  const onPlace = useCallback((x: number) => placeAt(nearestFree(pieces || [], turnSeat, x)), [placeAt, pieces, turnSeat]);
  const onStep = useCallback((step: number) => placeAt(stepAlong(pieces || [], turnSeat, store.get().x, step)), [placeAt, pieces, turnSeat, store]);
  const onAim = useCallback((aim: Aim | null) => (canAim ? show({ aim }) : store.set({ aim: null })), [canAim, show, store]);

  const search = useConnectSearch(me, inviting);
  // Nearby host: a friend can also join by holding their phone against this one (NFC).
  const hostTap = useHostTap({ active: nearby && isHost && lobby, name: myProfile?.fullName, status: link.status, onNote: setNotice, game: CARROM_LAN });
  useKeepAwake('carrom');

  // A game that was already over when it was opened shows its result at once.
  const openedRef = useRef(false);
  useEffect(() => {
    if (!state || openedRef.current) return;
    openedRef.current = true;
    if (state.status === 'ended') setShowResult(true);
  }, [state]);

  const report = useCallback(
    (result: CarromAnswer) => {
      if (result && !result.ok && !['stale', 'not_now', 'paused'].includes(String(result.error))) {
        setNotice(result.message || 'Something went wrong.');
      }
      return result;
    },
    [setNotice],
  );
  const run = async (action: () => Promise<CarromAnswer>) => {
    setBusy(true);
    const result = report(await action());
    setBusy(false);
    return result;
  };

  // Tell this player what the other one answered.
  const lastAction = state?.lastAction;
  const toldRef = useRef<string | number | null>(null);
  useEffect(() => {
    if (!lastAction) return;
    const first = toldRef.current === null;
    if (toldRef.current === lastAction.id) return;
    toldRef.current = lastAction.id;
    if (first) return;
    const theirs = lastAction.seat !== mySeat;
    if (ANSWER_TEXT[lastAction.type] && theirs && isMember) setNotice(ANSWER_TEXT[lastAction.type]);
    if (lastAction.type === 'left' && theirs) setNotice('The other player has left.');
    if (lastAction.type === 'declined' && isHost) setNotice('Your invitation was declined.');
  }, [lastAction, mySeat, isMember, isHost, setNotice]);

  // Opened from an invitation, or by joining a nearby game: take the seat.
  useEffect(() => {
    if (!acceptInvite || autoAcceptRef.current || joinInfo.status !== 'ready' || !state) return;
    autoAcceptRef.current = true;
    invites.forget(gameId);
    if (isMember) return;
    if (!joinInfo.canJoin) {
      setNotice(lobby ? 'This seat is kept for someone else.' : nearby ? 'This game has already started.' : 'This game has already started. You can watch it.');
      return;
    }
    if (!nearby) resolveChessInvite(gameId, state.hostId, 'carrom');
    actions.accept().then((result) => setAcceptFailed(!report(result)?.ok));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acceptInvite, joinInfo, state, isMember]);

  const toMenu = () => {
    // A nearby game that is over has nothing left to go back to.
    if (nearby && ended) carromLan().leave();
    onShowMenu();
  };
  const leave = async () => {
    setAsk(null);
    leavingRef.current = true;
    const result = await run(actions.leave);
    if (nearby) carromLan().leave();
    if (nearby || result?.ok || result?.error === 'not_found') onShowMenu();
    else leavingRef.current = false;
  };
  const { play: playSound } = sound;
  const onPlaced = useCallback(() => playSound('place'), [playSound]);
  const shoot = async (next: CarromShot) => {
    setNotice('');
    sender.stop();
    if (hint) closeHint();
    lastRef.current = { key: boardKey, way: next };
    const result = report(await actions.shoot(next));
    if (!result || result.ok) return;
    sound.play('error');
    // Refused before anything was shown: the aim is there again.
    if (live.current.canAim && !store.get().aim) live.current.aimAgain?.();
  };
  const slideShot = () => {
    const { x, aim } = store.get();
    if (!aim) return;
    store.set({ aim: null, pin: null });
    shoot({ x, ...aim });
  };
  const shareLink = async () => {
    const url = `${SITE}/carrom-game/${encodeURIComponent(gameId)}`;
    try {
      await Share.share({ message: `${myProfile?.fullName || 'A connect'} invited you to play carrom on Connect.\n${url}`, url, title: 'Carrom on Connect' });
    } catch {
      setNotice("Couldn't share the link.");
    }
  };

  const seatEditor = useSeatEditor({
    player: editing == null ? null : players[editing] || null,
    me,
    busy,
    game: 'carrom',
    levelTexts: LEVEL_TEXT,
    onClose: () => setEditing(null),
    onSave: async (seat) => {
      const result = await run(() => actions.updateSeat(editing as number, seat));
      if (result?.ok) setEditing(null);
    },
  });

  // ------------------------------------------------------------- screens

  if (gone) {
    const [title, text] = lostNearby || (nearby && removed === 'host_left') ? GONE.nearby : GONE[removed || 'not_found'] || GONE.default;
    return (
      <>
        <Header title="Carrom" onBack={onShowMenu} backLabel="Back to carrom" game="carrom" />
        <Message title={title} text={text} onBack={onShowMenu} testID="carrom-gone" game="carrom" />
      </>
    );
  }
  if (joinInfo.status === 'password') {
    return (
      <>
        <Header title="Carrom" onBack={onShowMenu} backLabel="Back to carrom" game="carrom" />
        <LockedRoom game="carrom" gameId={gameId} onEntered={() => void actions.join()} onBack={onShowMenu} />
      </>
    );
  }
  if (!state) {
    const failed = joinInfo.status === 'error';
    return (
      <>
        <Header title="Carrom" onBack={onShowMenu} backLabel="Back to carrom" game="carrom" />
        <Message
          busy
          title={failed ? 'Still trying to open the game…' : 'Opening the game…'}
          text={failed ? joinInfo.message : ''}
          onBack={onShowMenu}
          testID="carrom-opening"
          game="carrom"
        />
      </>
    );
  }

  const classic = state.variant === 'classic';
  /** How far a player is, for whoever isn't shooting. */
  const standingOf = (player: CarromPlayer) =>
    // The computer's level stands beside this; its colour shows in the tray.
    classic ? `${player.kind === 'bot' ? '' : `${player.colorName} · `}${player.left} left` : `${Math.max(0, POINTS_TO_WIN - player.score)} to go`;
  const statusOf = (player: CarromPlayer) => {
    if (player.kind === 'open') return player.invited ? 'Invited' : 'Waiting for a player';
    if (ended) return state.result?.winner === player.seat ? 'Winner' : standingOf(player);
    if (player.isOffline) return 'Away';
    if (paused) return 'Paused';
    if (lobby || turnSeat !== player.seat) return standingOf(player);
    if (player.seat !== mySeat && mode !== 'local') return 'Aiming';
    if (state.queen.at === 'held' && state.queen.seat === player.seat) return 'Cover the queen';
    if (lastAction?.type === 'shot' && lastAction.seat === player.seat && lastAction.outcome?.again) return 'Shoot again';
    return mode === 'local' ? 'To shoot' : 'Your turn';
  };
  const { wins, draws } = state.score;
  const barFor = (seat: number) => {
    const player = players[seat];
    if (!player) return <PlayerBar status="" active={false} thinking={false} wins={null} />;
    const active = playing && !paused && turnSeat === seat;
    return (
      <PlayerBar
        player={player}
        state={state}
        status={statusOf(player)}
        active={active}
        thinking={active && seat !== mySeat && mode !== 'local' && !player.isOffline}
        wins={state.round > 1 || wins[0] + wins[1] + draws > 0 ? wins[seat] : null}
        onEdit={isHost && ready && (player.kind === 'bot' || player.kind === 'local') ? () => setEditing(seat) : undefined}
        reduceMotion={reduceMotion}
        slim={slim}
      />
    );
  };

  const place = nearby ? 'Nearby' : mode === 'computer' ? 'Computer' : mode === 'local' ? 'Pass & play' : 'Online';
  const outcome = resultText({ result: state.result, variant: state.variant, names, me: viewer });
  const subtitle = ended
    ? outcome.title
    : lobby
      ? 'Waiting for a player'
      : `${isMember ? (state.round > 1 ? `Game ${state.round}` : place) : 'Watching'} · ${VARIANT_NAMES[state.variant]}`;

  // Nobody is left to play against once the other phone has closed a nearby game.
  const alone = nearby && link.gone;
  const iAsked = state.rematch?.seat === mySeat;
  const theyAsked = Boolean(isMember && state.rematch && !iAsked);
  const rematch =
    !isMember || alone
      ? null
      : withPerson
        ? { label: iAsked ? 'Waiting for their answer…' : theyAsked ? 'Accept rematch' : 'Rematch', waiting: iAsked }
        : { label: 'Play again' };
  const winner = state.result?.winner ?? null;
  const won = winner !== null && (viewer < 0 || winner === viewer);

  const answer = (yes: boolean) => () => run(() => actions.answer('rematch', yes));
  const banner = theyAsked
    ? {
        id: 'offer',
        text: `${shortName(other)} wants a rematch`,
        buttons: [
          <Btn key="no" small label="Decline" disabled={busy} onPress={answer(false)} testID="carrom-offer-no" />,
          <Btn key="yes" small tone="main" label="Accept" disabled={busy} onPress={answer(true)} testID="carrom-offer-yes" />,
        ],
      }
    : withPerson && playing && other!.isOffline
      ? {
          id: 'peer-away',
          text: `${shortName(other)} is away.`,
          buttons: [
            !nearby && (
              <Btn
                key="nudge"
                small
                label="Nudge"
                disabled={busy}
                testID="carrom-nudge"
                onPress={async () => {
                  const result = await run(actions.reinvite);
                  if (result?.ok) setNotice(result.sent ? "We let them know you're waiting." : "They're already back.");
                }}
              />
            ),
            <Btn key="bot" small tone="main" label="Use computer" disabled={busy} onPress={() => run(() => actions.replaceWithComputer())} testID="carrom-use-computer" />,
          ],
        }
      : isMember && iAsked
        ? {
            id: 'asked',
            text: 'Asked for a rematch…',
            buttons: [<Btn key="cancel" small label="Cancel" disabled={busy} onPress={answer(false)} testID="carrom-offer-cancel" />],
          }
        : hint && canAim
          ? {
              id: 'hint',
              text: pull ? 'Pull back anywhere on the board, then let go to shoot.' : 'Touch the board to aim. Then slide the bar to shoot.',
              buttons: [<Btn key="ok" small label="Got it" onPress={closeHint} testID="carrom-hint-ok" />],
            }
          : null;

  const invite = invites.latest && invites.latest.gameId !== gameId ? invites.latest : null;
  // From the game as it is now: the seat may be taken while the question is open.
  const seatFree = lobby && players.some((p) => p.kind === 'open' && (!p.invited || String(p.invited.profileId) === String(me)));
  const showJoin = !isMember && joinInfo.status === 'ready' && seatFree && (!acceptInvite || acceptFailed);

  // ----------------------------------------------------- the one dialog

  let content: SheetContent | null = null;
  if (showJoin) {
    const open = players.find((p) => p.kind === 'open');
    content = {
      id: 'join',
      title: `Play ${shortName(players[0])}?`,
      text: `${classic ? `You play ${open?.color === 'w' ? 'White' : 'Black'}.` : `First to ${POINTS_TO_WIN} points.`} The game starts when you join.`,
      art: (
        <View style={styles.centerArt}>
          <Avatar player={players[0]} size={68} />
        </View>
      ),
      onClose: onShowMenu,
      actions: (
        <Pair>
          <Btn
            label="Not now"
            testID="carrom-join-no"
            onPress={async () => {
              if (!nearby) resolveChessInvite(gameId, state.hostId, 'carrom');
              await actions.decline();
              onShowMenu();
            }}
          />
          <Btn
            tone="main"
            label="Play"
            busy={busy}
            testID="carrom-join-yes"
            onPress={() => {
              if (!nearby) resolveChessInvite(gameId, state.hostId, 'carrom');
              run(actions.accept);
            }}
          />
        </Pair>
      ),
    };
  } else if (seatEditor) content = seatEditor;
  else if (inviting && lobby) {
    content = {
      id: 'invite',
      kind: 'sheet',
      title: 'Invite a connect',
      onClose: () => setInviting(false),
      body: (
        <PeoplePicker
          search={search}
          game="carrom"
          picked={other?.invited?.profileId}
          onPick={async (person) => {
            if (!person) return;
            setInviting(false);
            await run(() => actions.invite(String(person._id)));
          }}
        />
      ),
    };
  } else if (ask && playing) {
    const [title, text, yes] = {
      resign: ['Give up?', mode === 'local' ? `${names[turnSeat]} gives up and ${names[1 - turnSeat]} wins.` : `${shortName(other)} wins this game.`, 'Give up'],
      restart: ['Start over?', 'All pieces go back to the middle.', 'Start over'],
    }[ask];
    content = {
      id: `ask-${ask}`,
      title,
      text,
      onClose: () => setAsk(null),
      actions: (
        <>
          <Pair>
            <Btn label="Play on" onPress={() => setAsk(null)} testID="carrom-ask-no" />
            <Btn
              tone={ask === 'resign' ? 'danger' : 'main'}
              label={yes}
              testID="carrom-ask-yes"
              onPress={() => {
                setAsk(null);
                run(ask === 'resign' ? actions.resign : actions.restart);
              }}
            />
          </Pair>
          {ask === 'resign' && !withPerson && <Btn tone="quiet" label="Delete the game instead" onPress={leave} testID="carrom-delete" />}
        </>
      ),
    };
  } else if (showHelp) content = howToPlay(() => setShowHelp(false), pull);
  else if (ended && showResult) {
    content = resultCard({
      title: outcome.title,
      reason: outcome.text,
      outcome: winner === null ? 'drawn' : won ? 'won' : 'lost',
      players,
      score: state.score,
      rematch,
      busy: busy || !ready,
      reduceMotion,
      game: 'carrom',
      art: (
        <View style={styles.discs}>
          <View style={styles.glow} />
          {winner === null || !classic ? <PieceArt kind="q" size={96} /> : <PieceArt kind={players[winner].color} size={96} />}
          <View style={styles.discStriker}>
            <PieceArt kind="s" size={54} />
          </View>
        </View>
      ),
      onRematch: () => run(actions.rematch),
      onNewGame: toMenu,
      onShare:
        won && isMember
          ? () => {
              setShowResult(false);
              onShareWin(`${mode === 'local' ? names[winner] : myProfile?.fullName || 'I'} just won a carrom game on Connect!`);
            }
          : null,
      onClose: () => setShowResult(false),
    });
  }

  // ---------------------------------------------------------- the table

  // The page never scrolls, so the board takes what the rest leaves. Where the
  // screen is too short for a board of the full width, everything around it
  // gets lower (`slim`) before the board gets smaller.
  const switches = mode === 'local' && isMember;
  const wide = Math.min(room.width - 12, 660);
  const slim = room.height - (2 * 60 + SLIDER + TOOLS + 6 * 8) < wide;
  const gap = slim ? 5 : 8;
  const slider = slim ? SLIDER_SLIM : SLIDER;
  const guess = slim
    ? { above: 46, below: 46 + slider + TOOLS_SLIM + 2 * gap }
    : { above: 60, below: 60 + slider + TOOLS + 2 * gap };
  const size = Math.floor(Math.max(150, Math.min(wide, room.heightLeft(guess, 2 * gap + PAGE_END))));
  const bottom = turned ? 1 : 0;
  // A banner stands where nothing is needed right now, so the board keeps its size:
  // on the slider, or while this player aims on the other one's bar.
  const overSlider = Boolean(banner) && !canAim;
  const replaying = Boolean(shot?.replay);
  const counted = players.map((p, seat) => `${names[seat]} ${p.score}${classic ? ' of 9' : ' points'}`).join(', ');
  const whose = !playing ? '' : ` ${turnSeat === viewer ? 'Your turn' : `${names[turnSeat]} plays`}.`;

  const low = slim ? TOOLS_SLIM : TOOLS;
  const way = turned ? -1 : 1;
  const tools = isMember && !lobby && (
    <View style={styles.tools}>
      {ended ? (
        <>
          {rematch && (
            <Tool
              slim={slim}
              icon="restart"
              label={withPerson ? 'Rematch' : 'Again'}
              disabled={busy || !ready || rematch.waiting}
              onPress={() => run(actions.rematch)}
              testID="carrom-tool-rematch"
            />
          )}
          <Tool slim={slim} icon="trophy" label="Result" onPress={() => setShowResult(true)} testID="carrom-tool-result" />
          <Tool slim={slim} icon="plus" label="New game" onPress={toMenu} testID="carrom-tool-new" />
        </>
      ) : replaying ? (
        <Tool slim={slim} icon="play" label="Skip" onPress={actions.skip} testID="carrom-tool-skip" />
      ) : (
        <>
          <StepButton
            icon="restart"
            caption="Aim"
            label="Turn the aim left"
            height={low}
            enabled={canAim && !pull}
            onStep={(count) => onTurn(-stepOf(TURNS, count))}
            testID="carrom-turn-left"
          />
          {pull ? (
            <View style={styles.pullNote}>
              <Text style={styles.pullText} numberOfLines={2}>
                Pull back on the board and let go
              </Text>
            </View>
          ) : (
            <ShotBar store={store} height={low} enabled={canAim} onPower={onPower} onTick={onTick} onShoot={slideShot} />
          )}
          <StepButton
            icon="restart"
            mirrored
            caption="Aim"
            label="Turn the aim right"
            height={low}
            enabled={canAim && !pull}
            onStep={(count) => onTurn(stepOf(TURNS, count))}
            testID="carrom-turn-right"
          />
        </>
      )}
    </View>
  );
  const bannerView = banner && (
    <Banner text={banner.text} testID={`carrom-${banner.id}`}>
      {banner.buttons}
    </Banner>
  );

  return (
    <>
      <Header
        title="Carrom"
        subtitle={subtitle}
        live={ready ? 'ok' : 'wait'}
        onBack={toMenu}
        backLabel="Back to your games"
        game="carrom"
        buttons={[
          { icon: sound.enabled ? 'soundOn' : 'soundOff', label: 'Sound', on: sound.enabled, onPress: sound.toggle, testID: 'carrom-sound' },
          !(isMember && playing) && { icon: 'help', label: 'How to play', onPress: () => setShowHelp(true), testID: 'carrom-help' },
          isMember && playing && { icon: 'pause', label: 'Pause', disabled: paused || !ready || busy, onPress: () => run(actions.pause), testID: 'carrom-pause' },
          isMember && playing && { icon: 'more', label: 'More', on: showMenu, onPress: () => setShowMenu(!showMenu), testID: 'carrom-more' },
        ]}
      />
      <View style={styles.room} onLayout={room.on.page} testID="carrom-room">
        <View style={[styles.column, { gap, maxWidth: Math.max(size, 340) }]}>
          <View style={styles.part} onLayout={room.on.above}>
            {banner && !overSlider ? <View style={[styles.overBar, { minHeight: slim ? 46 : 60 }]}>{bannerView}</View> : barFor(1 - bottom)}
          </View>
          <Board
            snapshot={snapshot}
            size={size}
            seat={shot ? shot.seat : playing ? turnSeat : null}
            shots={state.shots}
            turned={turned}
            store={store}
            canAim={canAim}
            pull={pull}
            onAim={onAim}
            onPoint={onPoint}
            onShoot={shoot}
            still={reduceMotion}
            label={`Carrom board. ${counted}.${whose}`}
          >
            {said && <Saying key={said.id} said={said} still={reduceMotion} />}
          </Board>
          <View style={[styles.part, { gap }]} onLayout={room.on.below}>
            {barFor(bottom)}
            {overSlider ? (
              bannerView
            ) : (
              <View style={styles.slider}>
                <PlaceSlider store={store} size={size} height={slider} turned={turned} enabled={canAim} onPlace={onPlace} onPlaced={onPlaced} onStep={onStep} />
                {isMember && !ended && (
                  // Beside the track, over the ends of the slider's row.
                  <View style={styles.moves} pointerEvents="box-none">
                    <StepButton icon="back" caption="Move" label="Move the striker left" height={slider - 4} enabled={canAim} onStep={(count) => onStep(-way * stepOf(STEPS, count))} testID="carrom-move-left" />
                    <StepButton icon="next" caption="Move" label="Move the striker right" height={slider - 4} enabled={canAim} onStep={(count) => onStep(way * stepOf(STEPS, count))} testID="carrom-move-right" />
                  </View>
                )}
              </View>
            )}
            <View style={[styles.low, !lobby && { minHeight: low }]}>{tools}</View>
          </View>
        </View>

        {!ready && !alone ? (
          <Reconnecting slow={health === 'slow'} nearby={nearby} onBack={toMenu} game="carrom" />
        ) : lobby && isMember ? (
          <WaitingRoom
            game="carrom"
            nearby={nearby}
            isHost={isHost}
            busy={busy}
            seat={other}
            status={link.status}
            hostTap={hostTap}
            onShare={shareLink}
            onInvite={() => setInviting(true)}
            onComputer={() => run(() => actions.start())}
            onCancel={leave}
            room={gameRoom && <RoomPanel room={gameRoom} name="Carrom" path="carrom-game" setPassword={setPassword} />}
          />
        ) : paused && playing ? (
          <Paused
            game="carrom"
            by={String(state.pausedBy?.profileId) === String(me) || !isMember ? null : state.pausedBy?.name || 'The other player'}
            isMember={isMember}
            busy={busy}
            onResume={() => run(actions.resume)}
            onExit={toMenu}
          />
        ) : null}

        {showMenu && isMember && playing && !paused && (
          <TableMenu
            onClose={() => setShowMenu(false)}
            rows={[
              { label: 'Replay last shot', disabled: !snapshot.canReplay || replaying, onPress: actions.replay, testID: 'carrom-tool-replay' },
              !withPerson && { label: 'Restart', disabled: !ready || busy, onPress: () => setAsk('restart'), testID: 'carrom-tool-restart' },
              { label: 'How to play', onPress: () => setShowHelp(true), testID: 'carrom-help' },
              { label: 'Shoot by pulling back', on: pull, onPress: () => setPull(!pull), testID: 'carrom-pull-switch' },
              switches && {
                label: 'Turn the board to each player',
                on: turnBoard,
                onPress: () => {
                  setTurnBoard(!turnBoard);
                  setFacing(null);
                  AsyncStorage.setItem(TURN_KEY, turnBoard ? '0' : '1').catch(() => {});
                },
                testID: 'carrom-turn-switch',
              },
              { label: 'Give up', danger: true, disabled: !ready || busy || (mode === 'local' && !settled), onPress: () => setAsk('resign'), testID: 'carrom-tool-resign' },
            ]}
          />
        )}
        {Boolean(notice) && !invite && <Notice text={notice} onClose={() => setNotice('')} game="carrom" />}
        {invite && (
          <LiveInvite
            game="carrom"
            invite={invite}
            onDecline={() => invites.decline(invite)}
            onAccept={() => {
              invites.forget(invite.gameId);
              onOpenGame(invite.gameId, { acceptInvite: true, replace: true });
            }}
          />
        )}
      </View>
      <ChessSheet content={content} game="carrom" />
    </>
  );
};

const styles = StyleSheet.create({
  // Fixed: nothing on the table scrolls.
  room: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', paddingBottom: PAGE_END },
  column: { width: '100%', alignItems: 'center', paddingHorizontal: 6 },
  part: { alignSelf: 'stretch' },
  low: { alignSelf: 'stretch', justifyContent: 'center' },
  tools: { alignSelf: 'stretch', flexDirection: 'row', gap: 8, direction: 'ltr' },
  overBar: { justifyContent: 'center' },
  slider: { alignSelf: 'stretch', justifyContent: 'center' },
  // Left stays left in Arabic or Urdu, as on the slider between them.
  moves: { ...StyleSheet.absoluteFill, direction: 'ltr', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pullNote: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  pullText: { color: C.muted, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  saying: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24 },
  said: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(148, 180, 210, 0.4)',
    backgroundColor: 'rgba(10, 17, 28, 0.9)',
  },
  saidGood: { borderColor: C.success },
  saidBad: { borderColor: C.danger },
  saidText: { color: C.text, fontSize: 16.5, fontWeight: '800', textAlign: 'center' },
  centerArt: { alignItems: 'center', marginBottom: 12 },
  discs: { height: 116, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  glow: { position: 'absolute', width: 116, height: 116, borderRadius: 58, backgroundColor: 'rgba(18, 200, 234, 0.2)' },
  discStriker: { position: 'absolute', bottom: 2, marginLeft: 92 },
});
