// Turns the game's `chess:state` stream into what the board shows: pieces that
// keep their identity from move to move (so they slide instead of blinking),
// captured pieces that stay a moment to fade out, your own move at once while
// the server confirms it, and events for sounds and effects. The server's
// state is the truth; this only paces how it appears.
//
// The website and the app use the same file; keep the copies identical:
//   web/src/pages/chess/lib/boardFeed.js
//   expo-connect-app/src/lib/chess/boardFeed.js
import { Chess } from 'chess.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const TAKEN_MS = 480; // how long a captured piece takes to leave
const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const TRAY_ORDER = ['q', 'r', 'b', 'n', 'p'];

export const fileIndex = (square) => square.charCodeAt(0) - 97;
export const rankIndex = (square) => Number(square[1]) - 1;
export const isLightSquare = (square) => (fileIndex(square) + rankIndex(square)) % 2 === 1;

/** [{ square, type, color }] of a position. */
export const placementOf = (fen) => {
  const out = [];
  String(fen || START_FEN)
    .split(' ')[0]
    .split('/')
    .forEach((row, index) => {
      let file = 0;
      for (const char of row) {
        if (char >= '1' && char <= '8') file += Number(char);
        else {
          out.push({
            square: 'abcdefgh'[file] + (8 - index),
            type: char.toLowerCase(),
            color: char === char.toLowerCase() ? 'b' : 'w',
          });
          file += 1;
        }
      }
    });
  return out;
};

const distance = (a, b) =>
  Math.max(Math.abs(fileIndex(a) - fileIndex(b)), Math.abs(rankIndex(a) - rankIndex(b)));

/**
 * The pieces of the next position, each keeping the id of the piece it was
 * before. Works for any two positions: a move, castling, a promotion, a move
 * taken back, or a jump over many moves.
 */
export const matchPieces = (before, fen, newId) => {
  const wanted = placementOf(fen);
  const left = new Map(before.map((piece) => [piece.square, piece]));
  const next = [];
  const open = [];
  // Pieces that did not move.
  wanted.forEach((want) => {
    const there = left.get(want.square);
    if (there && there.type === want.type && there.color === want.color) {
      left.delete(want.square);
      // The very same object, so the board redraws only what moved.
      next.push(there);
    } else open.push(want);
  });
  // The rest: the nearest piece of the same kind, then a pawn that became
  // (or stops being) a promoted piece.
  const claim = (want, fits) => {
    let best = null;
    left.forEach((piece) => {
      if (!fits(piece)) return;
      if (!best || distance(piece.square, want.square) < distance(best.square, want.square)) best = piece;
    });
    if (best) left.delete(best.square);
    return best;
  };
  const still = open.filter((want) => {
    const from = claim(want, (piece) => piece.type === want.type && piece.color === want.color);
    if (from) next.push({ id: from.id, ...want });
    return !from;
  });
  still.forEach((want) => {
    const from = claim(
      want,
      (piece) =>
        piece.color === want.color &&
        (piece.type === 'p' || want.type === 'p') &&
        Math.abs(fileIndex(piece.square) - fileIndex(want.square)) <= 1,
    );
    next.push({ id: from ? from.id : newId(), ...want });
  });
  return { pieces: next, gone: [...left.values()] };
};

/** What each side has captured, and who is ahead, from the position alone. */
export const capturedFrom = (fen) => {
  const full = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  const have = { w: {}, b: {} };
  let balance = 0;
  placementOf(fen).forEach(({ type, color }) => {
    have[color][type] = (have[color][type] || 0) + 1;
    balance += (color === 'w' ? 1 : -1) * PIECE_VALUES[type];
  });
  const missing = (color) => {
    // A promoted piece came from a pawn, so that pawn was not captured.
    let promoted = 0;
    const out = [];
    TRAY_ORDER.forEach((type) => {
      const count = have[color][type] || 0;
      if (type === 'p') {
        for (let i = 0; i < Math.max(0, full.p - count - promoted); i += 1) out.push('p');
        return;
      }
      promoted += Math.max(0, count - full[type]);
      for (let i = 0; i < Math.max(0, full[type] - count); i += 1) out.push(type);
    });
    return out;
  };
  return {
    w: { taken: missing('b'), lead: Math.max(0, balance) },
    b: { taken: missing('w'), lead: Math.max(0, -balance) },
  };
};

/** Every position of a game from its list of moves: positions[n] is the board after n moves. */
export const positionsOf = (moves) => {
  const chess = new Chess();
  const out = [{ fen: chess.fen(), move: null, check: false }];
  for (const san of moves || []) {
    try {
      const move = chess.move(san);
      out.push({ fen: chess.fen(), move: { from: move.from, to: move.to, san: move.san, color: move.color }, check: chess.inCheck() });
    } catch (_e) {
      break;
    }
  }
  return out;
};

let lastTargets = { fen: null, square: null, list: [] };

/** Legal moves from a square: [{ to, capture, promotion }]. */
export const targetsFrom = (fen, square) => {
  if (!fen || !square) return [];
  // Asked twice for every move: to mark the squares, and when one is chosen.
  if (lastTargets.fen === fen && lastTargets.square === square) return lastTargets.list;
  try {
    const seen = new Map();
    new Chess(fen).moves({ square, verbose: true }).forEach((move) => {
      if (!seen.has(move.to)) {
        seen.set(move.to, { to: move.to, capture: Boolean(move.captured), promotion: Boolean(move.promotion) });
      }
    });
    lastTargets = { fen, square, list: [...seen.values()] };
    return lastTargets.list;
  } catch (_e) {
    return [];
  }
};

export const kingSquare = (fen, color) =>
  placementOf(fen).find((piece) => piece.type === 'k' && piece.color === color)?.square || null;

/** In words, how a game ended. `names` are the players', "You" for yourself. */
export const resultText = (result, names = { w: 'White', b: 'Black' }) => {
  if (!result) return '';
  const winner = names[result.winner === 'w' ? 'w' : 'b'];
  const loser = names[result.winner === 'w' ? 'b' : 'w'];
  switch (result.reason) {
    case 'checkmate':
      return `${winner} ${winner === 'You' ? 'win' : 'wins'} by checkmate`;
    case 'resigned':
      return `${loser} gave up`;
    case 'left':
      return `${loser} left the game`;
    case 'aborted':
      return 'The game was called off';
    case 'stalemate':
      return 'Draw by stalemate';
    case 'insufficient':
      return 'Draw: too few pieces left to win';
    case 'repetition':
      return 'Draw: the same position three times';
    case 'fifty':
      return 'Draw: fifty moves without a capture';
    case 'agreed':
      return 'Draw by agreement';
    default:
      return 'Draw';
  }
};

export const createBoardFeed = ({ onChange, onEvent, takenMs = TAKEN_MS } = {}) => {
  let state = null;
  let pieces = [];
  let taken = []; // captured pieces on their way out
  let shown = { fen: null, lastMove: null, check: false, ply: 0 };
  let local = null; // a move of ours the server has not confirmed: { ply, from, to, fen }
  let review = null; // looking back at an earlier move (a ply), or null for the live board
  let positions = { key: '', list: [] };
  let lastActionId = null;
  let nextId = 0;
  let disposed = false;
  const timers = new Set();

  const newId = () => `p${(nextId += 1)}`;
  const changed = () => {
    if (!disposed) onChange?.();
  };
  const emit = (kind, detail) => {
    try {
      onEvent?.(kind, detail);
    } catch (_e) {}
  };

  const show = ({ fen, lastMove, check, ply }, { animate = true } = {}) => {
    const matched = animate ? matchPieces(pieces, fen, newId) : { pieces: placementOf(fen).map((p) => ({ id: newId(), ...p })), gone: [] };
    // Kept in the order they were made, so the page never reorders them.
    pieces = matched.pieces.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    if (matched.gone.length) {
      const leaving = matched.gone.map((piece) => ({ ...piece, taken: true }));
      taken = [...taken, ...leaving];
      const timer = setTimeout(() => {
        timers.delete(timer);
        const ids = new Set(leaving.map((piece) => piece.id));
        taken = taken.filter((piece) => !ids.has(piece.id));
        changed();
      }, takenMs);
      timers.add(timer);
    }
    if (!animate) taken = [];
    shown = { fen, lastMove: lastMove || null, check: Boolean(check), ply };
  };

  const showLive = (options) => show({ fen: state.fen, lastMove: state.lastMove, check: state.check, ply: state.ply }, options);

  const allPositions = () => {
    const key = `${state?.gameId}:${state?.epoch}:${state?.round}:${(state?.moves || []).join(' ')}`;
    if (positions.key !== key) positions = { key, list: positionsOf(state?.moves) };
    return positions.list;
  };

  const soundOfMove = (action) => {
    const detail = { square: action.to, from: action.from, piece: action.piece, captured: action.captured, color: action.color };
    if (action.promotion) emit('promote', detail);
    else if (action.captured) emit('capture', detail);
    else if (String(action.san).startsWith('O-O')) emit('castle', detail);
    else emit('move', detail);
    if (action.check && !action.end) emit('check', detail);
  };

  const push = (next) => {
    if (!next || disposed) return;
    const previous = state;
    // A new epoch is the same game loaded again on the server: take it as it is.
    const sameGame = Boolean(previous && previous.gameId === next.gameId && previous.epoch === next.epoch);
    if (sameGame && Number(next.version) <= Number(previous.version)) return;
    state = next;
    const action = next.lastAction;
    const isNew = Boolean(action && sameGame && action.id !== lastActionId);
    if (action) lastActionId = action.id;
    // Asked of the state, not of the last action: after the end a rematch may
    // have been offered, or the server restarted, while this player was away.
    const justOver = Boolean(
      previous && previous.gameId === next.gameId && next.status === 'ended' && next.result && !(previous.status === 'ended' && previous.round === next.round),
    );

    if (!previous || previous.gameId !== next.gameId) {
      local = null;
      review = null;
      showLive({ animate: false });
      changed();
      return;
    }

    const confirmed = Boolean(
      local && next.ply === local.ply + 1 && next.lastMove?.from === local.from && next.lastMove?.to === local.to,
    );
    // Our move is still on its way: a state about something else (somebody
    // went away) must not pull the piece back.
    const waiting = Boolean(local && !confirmed && next.ply === local.ply && next.status === 'playing' && !next.paused);
    if (!waiting) local = null;
    if (next.ply !== previous.ply || next.round !== previous.round) review = null;
    if (!waiting && review == null) showLive();

    if (isNew) {
      if (action.type === 'move') {
        // Our own move already made its sound when it was played.
        if (!confirmed) soundOfMove(action);
        else if (action.check && !action.end) emit('check', { square: action.to });
      } else if (action.type === 'undo') emit('undo');
      else if (action.type === 'start') emit('start');
      else if (/_offer$/.test(action.type)) emit('offer', { seat: action.seat, what: action.type.replace('_offer', '') });
    }
    if (justOver) emit('end', next.result);
    changed();
  };

  /** Shows our own move at once. False when the rules do not allow it. */
  const playLocal = ({ from, to, promotion }) => {
    if (!state || local) return false;
    let move = null;
    let chess = null;
    try {
      chess = new Chess(state.fen);
      move = chess.move({ from, to, promotion });
    } catch (_e) {
      return false;
    }
    local = { ply: state.ply, from, to };
    review = null;
    show({ fen: chess.fen(), lastMove: { from, to, color: move.color, piece: move.piece, captured: move.captured || null }, check: chess.inCheck(), ply: state.ply + 1 });
    soundOfMove({ ...move, captured: move.captured || null, promotion: move.promotion || null, check: false });
    changed();
    return true;
  };

  /** The server said no (or did not answer): back to what it knows. */
  const rejectLocal = () => {
    if (!local) return;
    local = null;
    showLive();
    changed();
  };

  /** Look at the board after `ply` moves; null, or the last move, goes back to the live board. */
  const lookAt = (ply) => {
    if (!state || local) return;
    const list = allPositions();
    const wanted = ply == null ? null : Math.max(0, Math.min(list.length - 1, ply));
    review = wanted == null || wanted >= state.ply ? null : wanted;
    if (review == null) showLive();
    else {
      const at = list[review];
      show({ fen: at.fen, lastMove: at.move, check: at.check, ply: review });
    }
    changed();
  };

  const snapshot = () => ({
    state,
    pieces: taken.length ? [...pieces, ...taken] : pieces,
    fen: shown.fen,
    lastMove: shown.lastMove,
    check: shown.check,
    ply: shown.ply,
    sending: Boolean(local),
    review,
  });

  const dispose = () => {
    disposed = true;
    timers.forEach((timer) => clearTimeout(timer));
    timers.clear();
  };

  return { push, playLocal, rejectLocal, lookAt, snapshot, dispose, getState: () => state };
};
