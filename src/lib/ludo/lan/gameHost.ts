// A Ludo game hosted on this phone, for players on the same Wi-Fi or hotspot.
// It does what the server's game host does (server/sockets/ludo/host.js): it
// rolls the dice, checks and applies moves, plays the computer seats, skips
// players who went away, and keeps pauses. The other phones only send what
// their player wants to do and draw the state they receive, exactly as they
// do in an online match, so the board code is the same for both.
//
// Left out on purpose: invitations by profile. Nearby players find the game on
// the network and take an open seat. A game with only this phone's players (the
// computer, pass & play) is hosted here too, and saved: see ../device.ts.
import type { ServerState } from '../types';
import { PIECES_PER_PLAYER, colorFor, colorNameFor, levelOf, rulesFor, turnOrderFor, type LudoLevel } from './rules';

export const DEFAULT_TIMINGS = {
  stepMs: 150, // per square a token moves; clients animate at this pace
  moveSettleMs: 350, // after a token lands, before the next turn starts
  captureMs: 450, // extra when a piece is sent home
  winMs: 900, // extra when a player brings their last piece home
  passMs: 1300, // a roll with no legal move (or a third six) stays visible
  autoMoveMs: 900, // only one possible move: played for the player
  botRollMs: 800,
  botMoveMs: 1000, // after a computer's roll, before it moves
  offlineGraceMs: 8000, // a player who drops mid-turn gets this long to return
  presenceTtlMs: 15000, // clients heartbeat every few seconds while on the board
  sweepMs: 2000,
  endedEvictMs: 5 * 60 * 1000,
};
export type Timings = typeof DEFAULT_TIMINGS;

export type SeatKind = 'human' | 'bot' | 'local' | 'open';
interface Seat {
  kind: SeatKind;
  /** Of a computer player. */
  level?: LudoLevel;
  profileId: string | null;
  name: string;
  avatar: string | null;
  cover: string | null;
  invited: null;
  rank: number | null;
  pieces: number[];
}

interface Game {
  gameId: string;
  epoch: string;
  hostId: string;
  mode: 'online' | 'computer' | 'local';
  playerCount: number;
  pathLength: number;
  status: 'lobby' | 'playing' | 'ended';
  seats: Seat[];
  current: number;
  phase: 'roll' | 'move' | 'busy';
  dice: number;
  movable: number[];
  sixes: number;
  autoMoveAt: number;
  botMoveAt: number;
  busy: { until: number; then: 'advance' | 'same' | 'end' } | null;
  turnStartedAt: number;
  winners: number[];
  paused: { profileId: string; name: string; at: number } | null;
  version: number;
  actionSeq: number;
  lastAction: any;
  presence: Map<string, Map<string, number>>;
  offlineSince: Map<string, number>;
  createdAt: number;
  updatedAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  removed: boolean;
}

export interface HostResult {
  ok: boolean;
  error?: string;
  message?: string;
  gameId?: string;
  state?: ServerState;
  seat?: number;
  canJoin?: boolean;
  invite?: null;
  removed?: boolean;
  games?: any[];
  version?: number;
}

export interface HostOptions {
  /** Delivers an event to everyone in a game (`ludo_<gameId>`) or to one player (`user_<profileId>`). */
  emit: (target: string, event: string, payload: any) => void;
  timings?: Partial<Timings>;
  pathLength?: number;
  now?: () => number;
  randomDie?: () => number;
  newGameId?: () => string;
  /** Told about every change of a game, and when one is gone, for whoever keeps them. */
  hooks?: { save?: (game: any) => void; removed?: (game: any) => void };
  log?: (event: string, data?: any) => void;
}

const str = (value: any) => (value == null ? '' : String(value));
const cleanText = (value: any, max = 80) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const cleanUrl = (value: any) => (typeof value === 'string' && value.length <= 4096 ? value.trim() : '');
const isHumanId = (value: any) => {
  const id = str(value);
  return Boolean(id) && id !== 'local' && id !== 'null' && id !== 'undefined' && !id.startsWith('bot-');
};

const fail = (error: string, message?: string): HostResult => ({ ok: false, error, message: message || error });

const randomHex = (length: number) => {
  let out = '';
  while (out.length < length) out += Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
  return out.slice(0, length);
};

/** A fair die: the platform's secure random numbers when it has them. */
const defaultDie = () => {
  const source: any = (globalThis as any).crypto;
  if (source?.getRandomValues) {
    const box = new Uint8Array(1);
    // 252 is the largest multiple of 6 a byte can hold: no value is favoured.
    for (let tries = 0; tries < 16; tries += 1) {
      source.getRandomValues(box);
      if (box[0] < 252) return (box[0] % 6) + 1;
    }
  }
  return Math.floor(Math.random() * 6) + 1;
};

export const LAN_GAME_PREFIX = 'lan-';
export const isLanGameId = (gameId?: string | null) => str(gameId).startsWith(LAN_GAME_PREFIX);
export const newLanGameId = () => `${LAN_GAME_PREFIX}${Date.now().toString(36)}${randomHex(6)}`;

export function createLanGameHost(options: HostOptions) {
  const { emit, pathLength, hooks = {}, log = () => {} } = options;
  const newGameId = options.newGameId || newLanGameId;
  const timings: Timings = { ...DEFAULT_TIMINGS, ...(options.timings || {}) };
  const now = options.now || (() => Date.now());
  const randomDie = options.randomDie || defaultDie;

  const games = new Map<string, Game>();

  // ---------------------------------------------------------------- helpers

  const rulesOf = (g: Game) => rulesFor(g.pathLength);
  const room = (gameId: string) => `ludo_${gameId}`;
  const userRoom = (profileId: string) => `user_${profileId}`;

  const emitTo = (target: string, event: string, payload: any) => {
    try {
      emit(target, event, payload);
    } catch (_e) {}
  };

  const isOnline = (g: Game, profileId: any) => {
    const sockets = g.presence.get(str(profileId));
    if (!sockets) return false;
    const cutoff = now() - timings.presenceTtlMs;
    for (const ts of sockets.values()) if (ts >= cutoff) return true;
    return false;
  };

  const seatController = (g: Game, index: number) => {
    const seat = g.seats[index];
    if (!seat) return '';
    if (seat.kind === 'human') return str(seat.profileId);
    if (seat.kind === 'local') return g.hostId;
    return '';
  };

  const seatOnline = (g: Game, index: number) => {
    const seat = g.seats[index];
    if (!seat) return false;
    if (seat.kind === 'bot') return true;
    if (seat.kind === 'open') return false;
    return isOnline(g, seatController(g, index));
  };

  const isMember = (g: Game, profileId: any) => {
    const pid = str(profileId);
    if (!pid) return false;
    if (pid === g.hostId) return true;
    return g.seats.some((seat) => seat.kind === 'human' && str(seat.profileId) === pid);
  };

  const seatIndexOf = (g: Game, profileId: any) => {
    const pid = str(profileId);
    const index = g.seats.findIndex((seat) => seat.kind === 'human' && str(seat.profileId) === pid);
    if (index >= 0) return index;
    return pid && pid === g.hostId ? 0 : -1;
  };

  const canControl = (g: Game, profileId: any, index: number) => {
    const controller = seatController(g, index);
    return Boolean(controller) && controller === str(profileId);
  };

  const isFinished = (g: Game, index: number) => g.seats[index]?.rank != null;
  const canTakeTurn = (g: Game, index: number) => !isFinished(g, index) && seatOnline(g, index);
  const anyControllerPresent = (g: Game) =>
    g.seats.some((seat, index) => seat.kind !== 'bot' && seat.kind !== 'open' && seatOnline(g, index));

  // ------------------------------------------------------------ public view

  const seatProfileId = (seat: Partial<Seat>, index: number) => {
    if (seat.kind === 'human') return str(seat.profileId);
    if (seat.kind === 'bot') return `bot-${index}`;
    return null;
  };

  const standingsOf = (g: Game) => {
    const rules = rulesOf(g);
    const finished = [...g.winners];
    const rest = g.seats
      .map((seat, index) => ({ index, progress: rules.progressOf(seat.pieces) }))
      .filter(({ index }) => !finished.includes(index) && g.seats[index].kind !== 'open')
      .sort((a, b) => b.progress - a.progress)
      .map(({ index }) => index);
    return [...finished, ...rest];
  };

  const publicState = (g: Game): ServerState => {
    const rules = rulesOf(g);
    const count = g.playerCount;
    const players = g.seats.map((seat, index) => {
      const color = colorFor(index, count);
      const online = seatOnline(g, index);
      return {
        id: index,
        seat: index,
        kind: seat.kind,
        level: seat.kind === 'bot' ? levelOf(seat.level) : null,
        name: seat.name,
        color,
        colorName: colorNameFor(index, count),
        avatar: seat.avatar || null,
        cover: seat.cover || null,
        profileId: seatProfileId(seat, index),
        isHost: index === 0,
        isBot: seat.kind === 'bot',
        isLocal: seat.kind === 'local',
        isOpen: seat.kind === 'open',
        online,
        isActive: seat.kind !== 'open',
        isOffline: (seat.kind === 'human' || seat.kind === 'local') && !online,
        invited: null,
        rank: seat.rank ?? null,
        finished: seat.rank != null,
        pieces: seat.pieces.map((steps, piece) => ({
          id: piece,
          color,
          steps,
          isHome: steps <= 0,
          isInPlay: steps > 0 && steps < rules.maxSteps,
        })),
      };
    });
    const summary = (index: number) => ({
      id: index,
      seat: index,
      name: g.seats[index]?.name,
      color: colorFor(index, count),
      avatar: g.seats[index]?.avatar || null,
      profileId: seatProfileId(g.seats[index] || {}, index),
      rank: g.seats[index]?.rank ?? null,
    });
    return {
      gameId: g.gameId,
      epoch: g.epoch,
      version: g.version,
      serverTs: now(),
      hostId: g.hostId,
      mode: g.mode,
      status: g.status,
      playerCount: count,
      selectedPlayerCount: count,
      maxSteps: rules.maxSteps,
      pathLength: rules.pathLength,
      stepMs: timings.stepMs,
      gameStarted: g.status !== 'lobby',
      gameEnded: g.status === 'ended',
      currentPlayer: g.current,
      phase: g.status === 'playing' ? g.phase : 'idle',
      diceValue: g.phase === 'move' ? g.dice : 0,
      movable: g.phase === 'move' ? [...g.movable] : [],
      sixes: g.sixes,
      players,
      winners: g.winners.map(summary),
      standings: g.status === 'ended' ? standingsOf(g).map(summary) : [],
      paused: Boolean(g.paused),
      pausedAt: g.paused ? g.paused.at : null,
      pausedBy: g.paused ? { profileId: g.paused.profileId, name: g.paused.name } : null,
      lastAction: g.lastAction,
    } as ServerState;
  };

  const summaryOf = (g: Game, profileId: any) => {
    const rules = rulesOf(g);
    const total = g.seats.length * PIECES_PER_PLAYER * rules.maxSteps || 1;
    const progress = Math.round((g.seats.reduce((sum, seat) => sum + rules.progressOf(seat.pieces), 0) / total) * 100);
    return {
      gameId: g.gameId,
      status: g.status,
      mode: g.mode,
      hostId: g.hostId,
      isHost: str(profileId) === g.hostId,
      mySeat: seatIndexOf(g, profileId),
      playerCount: g.playerCount,
      paused: Boolean(g.paused),
      currentPlayer: g.current,
      progress,
      updatedAt: g.updatedAt,
      players: g.seats.map((seat, index) => ({
        seat: index,
        kind: seat.kind,
        level: seat.kind === 'bot' ? levelOf(seat.level) : null,
        name: seat.name,
        avatar: seat.avatar || null,
        color: colorFor(index, g.playerCount),
        online: seatOnline(g, index),
      })),
    };
  };

  // ------------------------------------------------------------- lifecycle

  const touch = (g: Game, action: any) => {
    g.version += 1;
    g.updatedAt = now();
    if (action) {
      g.actionSeq += 1;
      g.lastAction = { id: g.actionSeq, at: now(), ...action };
    }
  };

  const broadcast = (g: Game) => {
    if (g.removed) return;
    emitTo(room(g.gameId), 'ludo:state', publicState(g));
  };

  const commit = (g: Game, action: any) => {
    touch(g, action);
    broadcast(g);
    schedule(g);
    hooks.save?.(g);
  };

  const deriveMode = (g: Game): Game['mode'] => {
    if (g.seats.some((seat, index) => index > 0 && (seat.kind === 'human' || seat.kind === 'open'))) return 'online';
    if (g.seats.some((seat) => seat.kind === 'local')) return 'local';
    return 'computer';
  };

  const blankGame = ({ gameId, hostId, playerCount }: { gameId: string; hostId: string; playerCount: number }): Game => ({
    gameId,
    epoch: randomHex(8),
    hostId,
    mode: 'online',
    playerCount,
    pathLength: rulesFor(pathLength).pathLength,
    status: 'lobby',
    seats: [],
    current: 0,
    phase: 'roll',
    dice: 0,
    movable: [],
    sixes: 0,
    autoMoveAt: 0,
    botMoveAt: 0,
    busy: null,
    turnStartedAt: now(),
    winners: [],
    paused: null,
    version: 1,
    actionSeq: 0,
    lastAction: null,
    presence: new Map(),
    offlineSince: new Map(),
    createdAt: now(),
    updatedAt: now(),
    timer: null,
    removed: false,
  });

  const clearTimer = (g: Game) => {
    if (g.timer) clearTimeout(g.timer);
    g.timer = null;
  };

  const removeGame = (g: Game, reason: string) => {
    if (g.removed) return;
    g.removed = true;
    clearTimer(g);
    games.delete(g.gameId);
    emitTo(room(g.gameId), 'ludo:game:removed', { gameId: g.gameId, reason, serverTs: now() });
    hooks.removed?.(g);
  };

  // ------------------------------------------------------------- turn flow

  const setTimer = (g: Game, delay: number, fn: () => void) => {
    clearTimer(g);
    g.timer = setTimeout(() => {
      g.timer = null;
      if (g.removed) return;
      try {
        fn();
      } catch (error: any) {
        log('timer-error', { gameId: g.gameId, message: error?.message });
      }
    }, Math.max(0, delay));
  };

  /** Decides what the game waits for next and sets the one timer that does it. */
  function schedule(g: Game) {
    clearTimer(g);
    if (g.removed || g.status !== 'playing' || g.paused) return;
    // Nobody is at the board: the match waits (computers don't play alone).
    if (!anyControllerPresent(g)) return;
    const t = now();
    if (g.phase === 'busy') {
      setTimer(g, (g.busy?.until || t) - t, () => finishBusy(g));
      return;
    }
    const seat = g.seats[g.current];
    if (!seat || isFinished(g, g.current)) {
      setTimer(g, 0, () => advanceTurn(g));
      return;
    }
    if (seat.kind === 'bot') {
      if (g.phase === 'roll') setTimer(g, timings.botRollMs, () => rollFor(g, null));
      else setTimer(g, (g.botMoveAt || t) - t, () => botMove(g));
      return;
    }
    if (!seatOnline(g, g.current)) {
      const controller = seatController(g, g.current);
      const since = Math.max(g.offlineSince.get(controller) || t, g.turnStartedAt || t);
      setTimer(g, since + timings.offlineGraceMs - t, () => playForAbsent(g));
      return;
    }
    if (g.phase === 'move' && g.autoMoveAt) {
      setTimer(g, g.autoMoveAt - t, () => {
        if (g.phase === 'move' && g.movable.length) moveFor(g, g.movable[0], { auto: true });
      });
    }
  }

  const startTurn = (g: Game, index: number, { keepSixes = false } = {}) => {
    g.current = index;
    g.phase = 'roll';
    g.dice = 0;
    g.movable = [];
    g.autoMoveAt = 0;
    g.botMoveAt = 0;
    g.busy = null;
    g.turnStartedAt = now();
    if (!keepSixes) g.sixes = 0;
  };

  const nextSeat = (g: Game, from: number) => {
    const order = turnOrderFor(g.playerCount);
    const start = order.indexOf(from);
    let fallback: number | null = null;
    for (let step = 1; step <= order.length; step += 1) {
      const candidate = order[(Math.max(start, 0) + step) % order.length];
      if (isFinished(g, candidate) || g.seats[candidate]?.kind === 'open') continue;
      if (fallback == null) fallback = candidate;
      if (canTakeTurn(g, candidate)) return candidate;
    }
    return fallback == null ? from : fallback;
  };

  const advanceTurn = (g: Game) => {
    startTurn(g, nextSeat(g, g.current));
    commit(g, { type: 'turn', seat: g.current });
  };

  const endGame = (g: Game) => {
    g.status = 'ended';
    g.phase = 'roll';
    g.dice = 0;
    g.movable = [];
    g.paused = null;
    const standings = standingsOf(g);
    standings.forEach((index, position) => {
      if (g.seats[index].rank == null) g.seats[index].rank = position + 1;
    });
    commit(g, { type: 'end', standings });
    // Keep the finished board around briefly for late reloads, then drop it.
    const timer: any = setTimeout(() => {
      if (games.get(g.gameId) === g && g.status === 'ended') games.delete(g.gameId);
    }, timings.endedEvictMs);
    timer?.unref?.();
  };

  const finishBusy = (g: Game) => {
    const then = g.busy?.then || 'advance';
    g.busy = null;
    if (then === 'end') {
      endGame(g);
      return;
    }
    if (then === 'same' && !isFinished(g, g.current)) {
      startTurn(g, g.current, { keepSixes: true });
      commit(g, { type: 'turn', seat: g.current, again: true });
      return;
    }
    advanceTurn(g);
  };

  const rollFor = (g: Game, forced: number | null) => {
    if (g.status !== 'playing' || g.paused || g.phase !== 'roll') return false;
    const rules = rulesOf(g);
    const seatIndex = g.current;
    const seat = g.seats[seatIndex];
    const value = Number.isInteger(forced) && (forced as number) >= 1 && (forced as number) <= 6 ? (forced as number) : randomDie();
    const t = now();
    g.dice = value;
    g.sixes = value === 6 ? g.sixes + 1 : 0;
    const legal = rules.legalPieces(seat.pieces, value);
    const action: any = { type: 'roll', seat: seatIndex, value, legal };
    if (g.sixes >= 3) {
      g.sixes = 0;
      g.movable = [];
      g.phase = 'busy';
      g.busy = { until: t + timings.passMs, then: 'advance' };
      action.forfeit = true;
    } else if (legal.length === 0) {
      g.movable = [];
      g.phase = 'busy';
      g.busy = { until: t + timings.passMs, then: 'advance' };
      action.noMove = true;
    } else {
      g.phase = 'move';
      g.movable = legal;
      g.autoMoveAt = 0;
      g.botMoveAt = 0;
      if (seat.kind === 'bot') g.botMoveAt = t + timings.botMoveMs;
      else if (rules.distinctMoves(seat.pieces, legal) === 1) g.autoMoveAt = t + timings.autoMoveMs;
    }
    commit(g, action);
    return true;
  };

  const moveFor = (g: Game, pieceIndex: number, { auto = false } = {}) => {
    if (g.status !== 'playing' || g.paused || g.phase !== 'move') return false;
    if (!g.movable.includes(pieceIndex)) return false;
    const rules = rulesOf(g);
    const seatIndex = g.current;
    const seat = g.seats[seatIndex];
    const from = seat.pieces[pieceIndex];
    const to = rules.targetSteps(from, g.dice);
    if (to < 0) return false;
    const dice = g.dice;
    seat.pieces[pieceIndex] = to;
    const captures = rules
      .capturesAfterMove(g.seats.map((s) => ({ pieces: s.pieces })), seatIndex, from, to, g.playerCount)
      .map((hit) => ({ seat: hit.seat, piece: hit.piece, from: g.seats[hit.seat].pieces[hit.piece] }));
    captures.forEach((hit) => {
      g.seats[hit.seat].pieces[hit.piece] = 0;
    });

    let won = false;
    if (seat.rank == null && rules.piecesFinished(seat.pieces)) {
      g.winners.push(seatIndex);
      seat.rank = g.winners.length;
      won = true;
    }
    const contenders = g.seats.filter((s) => s.kind !== 'open' && s.rank == null).length;
    const gameOver = contenders <= 1;
    const keepTurn = !gameOver && !won && (dice === 6 || captures.length > 0);
    const squares = from <= 0 ? 1 : to - from;
    const t = now();
    g.phase = 'busy';
    g.movable = [];
    g.autoMoveAt = 0;
    g.botMoveAt = 0;
    g.busy = {
      until:
        t +
        squares * timings.stepMs +
        timings.moveSettleMs +
        (captures.length ? timings.captureMs : 0) +
        (won ? timings.winMs : 0),
      then: gameOver ? 'end' : keepTurn ? 'same' : 'advance',
    };
    commit(g, {
      type: 'move',
      seat: seatIndex,
      piece: pieceIndex,
      from,
      to,
      dice,
      captures,
      finished: to >= rules.maxSteps,
      won,
      rank: won ? seat.rank : null,
      keepTurn,
      auto,
    });
    return true;
  };

  const botMove = (g: Game) => {
    if (g.phase !== 'move') return;
    const rules = rulesOf(g);
    const choice = rules.pickBotPiece(
      g.seats.map((s) => ({ pieces: s.pieces })),
      g.current,
      g.dice,
      g.playerCount,
      g.movable,
      // Nobody's strength for somebody who is away: medium.
      g.seats[g.current].level,
    );
    moveFor(g, choice >= 0 ? choice : g.movable[0], { auto: true });
  };

  // The player whose turn it is has been away longer than the grace period:
  // an unrolled turn is skipped, a rolled one is played for them.
  const playForAbsent = (g: Game) => {
    if (g.status !== 'playing' || g.paused || seatOnline(g, g.current)) {
      schedule(g);
      return;
    }
    if (g.phase === 'move') {
      botMove(g);
      return;
    }
    if (g.phase === 'roll') {
      const skipped = g.current;
      startTurn(g, nextSeat(g, skipped));
      commit(g, { type: 'skip', seat: skipped, to: g.current });
    }
  };

  const startMatch = (g: Game) => {
    g.status = 'playing';
    g.mode = deriveMode(g);
    startTurn(g, 0);
    commit(g, { type: 'start', seat: 0 });
  };

  // ---------------------------------------------------------------- presence

  const presenceChanged = (g: Game) => {
    // Online/offline flags changed: no new action, but a new version.
    touch(g, null);
    broadcast(g);
    schedule(g);
  };

  const addPresenceQuiet = (g: Game, profileId: any, socketId: any) => {
    const pid = str(profileId);
    const sockets = g.presence.get(pid) || new Map<string, number>();
    sockets.set(str(socketId) || 'default', now());
    g.presence.set(pid, sockets);
    g.offlineSince.delete(pid);
  };

  const addPresence = (g: Game, profileId: any, socketId: any) => {
    const pid = str(profileId);
    if (!isMember(g, pid)) return;
    const wasOnline = isOnline(g, pid);
    addPresenceQuiet(g, pid, socketId);
    if (!wasOnline) presenceChanged(g);
  };

  const removePresence = (g: Game, profileId: any, socketId: any) => {
    const pid = str(profileId);
    const sockets = g.presence.get(pid);
    if (!sockets) return;
    const wasOnline = isOnline(g, pid);
    if (socketId) sockets.delete(str(socketId));
    else sockets.clear();
    if (sockets.size === 0) g.presence.delete(pid);
    if (wasOnline && !isOnline(g, pid)) {
      g.offlineSince.set(pid, now());
      presenceChanged(g);
    }
  };

  const sweep = () => {
    const t = now();
    games.forEach((g) => {
      if (g.removed) return;
      g.presence.forEach((sockets, pid) => {
        const wasOnline = [...sockets.values()].some((ts) => ts >= t - timings.presenceTtlMs - timings.sweepMs);
        for (const [socketId, ts] of sockets) {
          if (ts < t - timings.presenceTtlMs) sockets.delete(socketId);
        }
        if (sockets.size === 0) g.presence.delete(pid);
        if (wasOnline && !isOnline(g, pid)) {
          g.offlineSince.set(pid, t);
          presenceChanged(g);
        }
      });
    });
  };
  const sweepTimer: any = setInterval(sweep, timings.sweepMs);
  sweepTimer?.unref?.();

  // ------------------------------------------------------------------ saving

  /** A game as plain data. A roll that was not played yet is rolled again later. */
  const toRecord = (g: Game) => {
    const landing = g.phase === 'busy' ? g.busy?.then : null; // what happens once the token lands
    return {
      gameId: g.gameId,
      host: g.hostId,
      ended: g.status === 'ended' || landing === 'end',
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
      data: {
        v: 1,
        status: g.status,
        playerCount: g.playerCount,
        seats: g.seats.map((seat) => ({ ...seat, pieces: [...seat.pieces] })),
        current: landing === 'advance' ? nextSeat(g, g.current) : g.current,
        winners: [...g.winners],
        paused: g.paused,
        version: g.version,
      },
    };
  };

  const fromRecord = (record: any): Game => {
    const data = record?.data || {};
    const count = Number(data.playerCount);
    if (!str(record?.gameId) || ![2, 3, 4].includes(count) || !Array.isArray(data.seats) || data.seats.length !== count) throw new Error('unreadable game');
    const g = blankGame({ gameId: str(record.gameId), hostId: str(record.host), playerCount: count });
    const { maxSteps } = rulesOf(g);
    g.seats = data.seats.map((seat: any, index: number) => ({
      kind: (['human', 'bot', 'local', 'open'] as const).find((kind) => kind === seat?.kind) || 'bot',
      level: levelOf(seat?.level),
      profileId: seat?.kind === 'human' ? str(seat.profileId) : null,
      name: cleanText(seat?.name) || colorNameFor(index, count),
      avatar: cleanUrl(seat?.avatar) || null,
      cover: cleanUrl(seat?.cover) || null,
      invited: null,
      rank: Number.isInteger(seat?.rank) ? seat.rank : null,
      pieces: Array.from({ length: PIECES_PER_PLAYER }, (_, piece) => {
        const steps = Math.trunc(Number(seat?.pieces?.[piece]));
        return steps > 0 ? Math.min(steps, maxSteps) : 0;
      }),
    }));
    g.winners = (Array.isArray(data.winners) ? data.winners : []).filter((index: any) => Number.isInteger(index) && index >= 0 && index < count);
    g.mode = deriveMode(g);
    g.status = data.status === 'playing' || data.status === 'ended' ? data.status : 'lobby';
    g.current = Number.isInteger(data.current) && data.current >= 0 && data.current < count ? data.current : 0;
    g.version = Math.max(0, Number(data.version) || 0) + 1;
    g.createdAt = Number(record.createdAt) || now();
    g.updatedAt = Number(record.updatedAt) || now();
    if (data.paused) g.paused = { profileId: str(data.paused.profileId), name: cleanText(data.paused.name) || 'A player', at: Number(data.paused.at) || now() };
    if (g.status === 'playing' && isFinished(g, g.current)) g.current = nextSeat(g, g.current);
    return g;
  };

  /** Puts a saved game back. It waits until its player opens the board. */
  const restore = (record: any) => {
    const live = games.get(str(record?.gameId));
    if (live) return live;
    const g = fromRecord(record);
    games.set(g.gameId, g);
    return g;
  };
  const savedSummary = (record: any, profileId: string) => summaryOf(fromRecord(record), profileId);

  // ----------------------------------------------------------------- actions

  const identity = (who: any = {}) => ({
    name: cleanText(who.fullName) || cleanText(who.name),
    avatar: cleanUrl(who.profilePic) || cleanUrl(who.avatar) || null,
    cover: cleanUrl(who.coverPic) || cleanUrl(who.cover) || null,
  });

  /** A seat the computer takes over, with its pieces where they are. */
  const computerSeat = (seat: Seat, index: number, level: LudoLevel): Seat => ({
    ...seat,
    kind: 'bot',
    level,
    profileId: null,
    name: `Computer ${index}`,
    avatar: null,
    cover: null,
    invited: null,
  });

  /** The level of the computers in a game, for one that joins them. */
  const levelInUse = (g: Game) => levelOf(g.seats.find((seat) => seat.kind === 'bot')?.level);

  const withGame = (gameId: any, fn: (g: Game) => HostResult): HostResult => {
    const g = games.get(str(gameId));
    if (!g || g.removed) return fail('not_found', 'This game no longer exists.');
    return fn(g);
  };

  const ok = (g: Game, extra: Partial<HostResult> = {}): HostResult => ({
    ok: true,
    gameId: g.gameId,
    state: publicState(g),
    ...extra,
  });

  const actions: Record<string, (profileId: string, payload: any, ctx: any) => HostResult> = {
    create(pid, payload = {}, ctx = {}) {
      if (!isHumanId(pid)) return fail('auth', 'Sign in to play.');
      const count = Number(payload.playerCount);
      if (![2, 3, 4].includes(count)) return fail('bad_request', 'Choose 2, 3 or 4 players.');
      const gameId = str(payload.gameId) || newGameId();
      if (games.has(gameId)) return fail('exists', 'Game already exists.');

      const requested = Array.isArray(payload.seats) ? payload.seats : [];
      const g = blankGame({ gameId, hostId: pid, playerCount: count });
      const host = identity(payload.host || {});
      g.seats[0] = {
        kind: 'human',
        profileId: pid,
        name: host.name || 'Player 1',
        avatar: host.avatar,
        cover: host.cover,
        invited: null,
        rank: null,
        pieces: [0, 0, 0, 0],
      };
      for (let index = 1; index < count; index += 1) {
        const want = requested[index - 1] || {};
        const seat: Seat = { kind: 'open', profileId: null, name: '', avatar: null, cover: null, invited: null, rank: null, pieces: [0, 0, 0, 0] };
        if (want.kind === 'bot') {
          seat.kind = 'bot';
          seat.name = `Computer ${index}`;
          seat.level = levelOf(want.level);
        } else if (want.kind === 'local') {
          seat.kind = 'local';
          seat.name = cleanText(want.name) || colorNameFor(index, count);
          seat.avatar = cleanUrl(want.avatar) || null;
          seat.cover = cleanUrl(want.cover) || null;
        } else {
          seat.name = colorNameFor(index, count);
        }
        g.seats[index] = seat;
      }
      g.mode = deriveMode(g);
      games.set(gameId, g);
      addPresenceQuiet(g, pid, ctx.socketId);

      if (g.seats.some((seat) => seat.kind === 'open')) {
        commit(g, { type: 'create', seat: 0 });
      } else {
        g.status = 'playing';
        startTurn(g, 0);
        commit(g, { type: 'start', seat: 0 });
      }
      log('game-created', { gameId, mode: g.mode, players: count });
      return ok(g, { seat: 0 });
    },

    join(pid, payload = {}, ctx = {}) {
      return withGame(payload.gameId, (g) => {
        if (isMember(g, pid)) addPresence(g, pid, ctx.socketId);
        const seat = seatIndexOf(g, pid);
        const openSeat = g.status === 'lobby' && g.seats.some((s) => s.kind === 'open');
        return ok(g, { seat, invite: null, canJoin: seat < 0 && openSeat });
      });
    },

    accept(pid, payload = {}, ctx = {}) {
      if (!isHumanId(pid)) return fail('auth', 'Sign in to play.');
      return withGame(payload.gameId, (g) => {
        if (isMember(g, pid)) {
          addPresence(g, pid, ctx.socketId);
          return ok(g, { seat: seatIndexOf(g, pid) });
        }
        if (g.status !== 'lobby') return fail('started', 'This match has already started.');
        const requested = Number(payload.slotIndex);
        let index = Number.isInteger(requested) && g.seats[requested]?.kind === 'open' ? requested : -1;
        if (index < 0) index = g.seats.findIndex((seat) => seat.kind === 'open');
        if (index < 0) return fail('full', 'This match is already full.');
        const who = identity(payload.connect || {});
        g.seats[index] = {
          ...g.seats[index],
          kind: 'human',
          profileId: pid,
          name: who.name || 'Player',
          avatar: who.avatar,
          cover: who.cover,
          invited: null,
        };
        addPresenceQuiet(g, pid, ctx.socketId);
        if (g.seats.some((seat) => seat.kind === 'open')) {
          commit(g, { type: 'joined', seat: index });
        } else {
          touch(g, { type: 'joined', seat: index });
          startMatch(g);
        }
        return ok(g, { seat: index });
      });
    },

    decline(_pid, payload = {}) {
      return withGame(payload.gameId, (g) => ok(g));
    },

    start(pid, payload = {}) {
      return withGame(payload.gameId, (g) => {
        if (pid !== g.hostId) return fail('host_only', 'Only the host can start the match.');
        if (g.status !== 'lobby') return ok(g);
        g.seats.forEach((seat, index) => {
          if (seat.kind !== 'open') return;
          g.seats[index] = computerSeat(seat, index, levelOf(payload.level));
        });
        startMatch(g);
        return ok(g);
      });
    },

    roll(pid, payload = {}) {
      return withGame(payload.gameId, (g) => {
        if (g.status !== 'playing') return fail('not_playing', "The match isn't running.");
        if (g.paused) return fail('paused', 'The game is paused.');
        if (!canControl(g, pid, g.current)) return fail('not_your_turn', "It's not your turn.");
        if (g.phase !== 'roll') return fail('wrong_phase', 'Wait for your turn to roll.');
        rollFor(g, null);
        return ok(g);
      });
    },

    move(pid, payload = {}) {
      return withGame(payload.gameId, (g) => {
        if (g.status !== 'playing') return fail('not_playing', "The match isn't running.");
        if (g.paused) return fail('paused', 'The game is paused.');
        if (!canControl(g, pid, g.current)) return fail('not_your_turn', "It's not your turn.");
        if (g.phase !== 'move') return fail('wrong_phase', 'Roll the dice first.');
        const piece = Number(payload.pieceIndex);
        if (!g.movable.includes(piece)) return fail('illegal_move', "That piece can't move.");
        moveFor(g, piece);
        return ok(g);
      });
    },

    pause(pid, payload = {}) {
      return withGame(payload.gameId, (g) => {
        if (!isMember(g, pid)) return fail('not_member', "You're not in this game.");
        if (g.status !== 'playing') return fail('not_playing', 'Only a running match can be paused.');
        if (!g.paused) {
          const seat = g.seats[seatIndexOf(g, pid)] || g.seats[0];
          g.paused = { profileId: pid, name: cleanText(payload.name) || seat?.name || 'A player', at: now() };
          commit(g, { type: 'pause', profileId: pid });
        }
        return ok(g);
      });
    },

    resume(pid, payload = {}) {
      return withGame(payload.gameId, (g) => {
        if (!isMember(g, pid)) return fail('not_member', "You're not in this game.");
        if (g.paused) {
          g.paused = null;
          // A move that was animating when the game paused finishes now.
          if (g.phase === 'busy' && g.busy) g.busy.until = Math.max(now() + 300, Math.min(g.busy.until, now() + 1500));
          if (g.phase === 'move' && g.autoMoveAt) g.autoMoveAt = now() + timings.autoMoveMs;
          if (g.phase === 'move' && g.botMoveAt) g.botMoveAt = now() + timings.botMoveMs;
          g.turnStartedAt = now();
          commit(g, { type: 'resume', profileId: pid });
        }
        return ok(g);
      });
    },

    replaceBot(pid, payload = {}) {
      const index = Number(payload.playerIndex);
      return withGame(payload.gameId, (g) => {
        if (pid !== g.hostId) return fail('host_only', 'Only the host can change players.');
        const seat = g.seats[index];
        if (!Number.isInteger(index) || index <= 0 || !seat) return fail('bad_request', "Pick another player's seat.");
        if (seat.kind === 'bot') return ok(g);
        const replaced = seat.kind === 'human' ? str(seat.profileId) : '';
        if (replaced) {
          g.presence.delete(replaced);
          g.offlineSince.delete(replaced);
          emitTo(userRoom(replaced), 'ludo:seat:replaced', { gameId: g.gameId, seat: index, serverTs: now() });
        }
        g.seats[index] = computerSeat(seat, index, levelOf(payload.level, levelInUse(g)));
        if (g.status === 'lobby' && !g.seats.some((s) => s.kind === 'open')) {
          touch(g, { type: 'replaced', seat: index });
          startMatch(g);
        } else {
          g.mode = deriveMode(g);
          commit(g, { type: 'replaced', seat: index });
        }
        return ok(g);
      });
    },

    updateSeat(pid, payload = {}) {
      const index = Number(payload.playerIndex);
      return withGame(payload.gameId, (g) => {
        if (pid !== g.hostId) return fail('host_only', 'Only the host can edit players.');
        const seat = g.seats[index];
        if (!seat) return fail('bad_request', 'Unknown seat.');
        if (seat.kind === 'human') return fail('bad_request', 'Players set their own name and photo.');
        const name = cleanText(payload.name);
        const avatar = cleanUrl(payload.avatar);
        if (name) seat.name = name;
        if (avatar && !avatar.startsWith('data:')) seat.avatar = avatar;
        // The new strength counts from the computer's next move.
        if (seat.kind === 'bot') seat.level = levelOf(payload.level, levelOf(seat.level));
        commit(g, { type: 'seat', seat: index });
        return ok(g);
      });
    },

    // Host: closes the game for everyone. Guest: hands the seat to the computer.
    leave(pid, payload = {}) {
      return withGame(payload.gameId, (g) => {
        if (pid === g.hostId) {
          removeGame(g, 'host_left');
          return { ok: true, gameId: g.gameId, removed: true };
        }
        const index = seatIndexOf(g, pid);
        if (index < 0) return { ok: true, gameId: g.gameId, removed: false };
        g.presence.delete(pid);
        g.offlineSince.delete(pid);
        const seat = g.seats[index];
        if (g.status === 'lobby') {
          g.seats[index] = { ...seat, kind: 'open', profileId: null, name: colorNameFor(index, g.playerCount), avatar: null, cover: null, invited: null };
        } else {
          g.seats[index] = computerSeat(seat, index, levelInUse(g));
        }
        g.mode = deriveMode(g);
        commit(g, { type: 'left', seat: index, profileId: pid });
        return { ok: true, gameId: g.gameId, removed: false };
      });
    },

    state(pid, payload = {}, ctx = {}) {
      return withGame(payload.gameId, (g) => {
        if (isMember(g, pid) && ctx.socketId) addPresence(g, pid, ctx.socketId);
        return ok(g, { seat: seatIndexOf(g, pid), invite: null });
      });
    },

    // Heartbeat from a client showing the board.
    presence(pid, payload = {}, ctx = {}) {
      const g = games.get(str(payload.gameId));
      if (!g || g.removed) return fail('not_found');
      if (isMember(g, pid)) addPresence(g, pid, ctx.socketId);
      return { ok: true, gameId: g.gameId, version: g.version };
    },

    away(pid, payload = {}, ctx = {}) {
      const g = games.get(str(payload.gameId));
      if (g) removePresence(g, pid, ctx.socketId);
      return { ok: true };
    },

    games(pid) {
      const list: any[] = [];
      games.forEach((g) => {
        if (!g.removed && g.status !== 'ended' && isMember(g, pid)) list.push(summaryOf(g, pid));
      });
      return { ok: true, games: list };
    },
  };

  /** Runs one action; never throws. */
  const handle = (action: string, profileId: any, payload: any = {}, ctx: any = {}): HostResult => {
    const fn = actions[action];
    if (!fn) return fail('unknown_action');
    try {
      return fn(str(profileId), payload || {}, ctx || {});
    } catch (error: any) {
      log('action-error', { action, message: error?.message });
      return fail('server_error', 'Something went wrong. Try again.');
    }
  };

  /** What a phone looking for nearby games is told about a game. */
  const describe = (gameId: string, profileId?: string) => {
    const g = games.get(str(gameId));
    if (!g || g.removed) return null;
    return {
      gameId: g.gameId,
      status: g.status,
      playerCount: g.playerCount,
      joined: g.seats.filter((seat) => seat.kind !== 'open').length,
      open: g.seats.filter((seat) => seat.kind === 'open').length,
      hostName: g.seats[0]?.name || 'Player',
      hostAvatar: g.seats[0]?.avatar || null,
      member: profileId ? isMember(g, profileId) : false,
      players: g.seats.map((seat, index) => ({
        kind: seat.kind,
        name: seat.name,
        color: colorFor(index, g.playerCount),
      })),
    };
  };

  const shutdown = (reason = 'host_left') => {
    clearInterval(sweepTimer);
    [...games.values()].forEach((g) => removeGame(g, reason));
  };

  return { handle, has: (gameId: string) => games.has(str(gameId)), toRecord, restore, savedSummary, describe, publicState, games, timings, shutdown, _sweep: sweep };
}

export type LanGameHost = ReturnType<typeof createLanGameHost>;
