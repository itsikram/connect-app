// The computer opponent: our own small chess engine, so it works offline and
// needs no server. Alpha-beta search with quiescence, a transposition table
// and iterative deepening, on a 0x88 board of plain numbers.
//
// The website and the app use the same file; keep the copies identical:
//   web/src/pages/chess/lib/engine.js
//   expo-connect-app/src/lib/chess/engine.js
//
// chooseMove() looks for a move in short slices and gives the screen (and
// fingers) their turn in between, so it can run where the page runs. A newer call cancels the one before it (which answers null).

const PAWN = 1;
const KNIGHT = 2;
const BISHOP = 3;
const ROOK = 4;
const QUEEN = 5;
const KING = 6;
const WHITE = 0;
const BLACK = 8;
const LETTERS = " pnbrqk";

const FLAG_CAPTURE = 1 << 17;
const FLAG_DOUBLE = 1 << 18;
const FLAG_EP = 1 << 19;
const FLAG_CASTLE = 1 << 20;

const MATE = 30000;
const INFINITY = 32000;
const MAX_PLY = 48;

const N_STEPS = [-33, -31, -18, -14, 14, 18, 31, 33];
const B_STEPS = [-17, -15, 15, 17];
const R_STEPS = [-16, -1, 1, 16];
const K_STEPS = [-17, -16, -15, -1, 1, 15, 16, 17];

const fileOf = (sq) => sq & 7;
const rankOf = (sq) => sq >> 4;
const squareName = (sq) => "abcdefgh"[fileOf(sq)] + (rankOf(sq) + 1);
const squareAt = (name) => (Number(name[1]) - 1) * 16 + (name.charCodeAt(0) - 97);

// ------------------------------------------------------------------ values

const MG_VALUE = [0, 88, 325, 340, 490, 990, 0];
const EG_VALUE = [0, 112, 300, 320, 530, 970, 0];
const PHASE = [0, 0, 1, 1, 2, 4, 0];
const FULL_PHASE = 24;

// Where a piece stands, from White's side: [middle game, end game] tables of
// 8 ranks x 8 files, worked out once from a few plain rules.
const buildTables = () => {
  const mg = [];
  const eg = [];
  const edge = (n) => Math.min(n, 7 - n); // 0 on the rim, 3 in the middle
  for (let type = PAWN; type <= KING; type += 1) {
    const m = new Int16Array(64);
    const e = new Int16Array(64);
    for (let rank = 0; rank < 8; rank += 1) {
      for (let file = 0; file < 8; file += 1) {
        const at = rank * 8 + file;
        const centre = edge(file) + edge(rank); // 0..6
        if (type === PAWN) {
          const middle = file === 3 || file === 4;
          m[at] = [0, 0, 4, 10, 18, 40, 78, 0][rank] + (middle && rank >= 2 ? 12 + (rank === 3 ? 12 : 0) : 0);
          if (middle && rank === 1) m[at] = -18;
          if ((file === 2 || file === 5) && rank === 3) m[at] += 6;
          if (file === 0 || file === 7) m[at] -= 4;
          e[at] = [0, 0, 6, 16, 34, 66, 110, 0][rank];
        } else if (type === KNIGHT) {
          m[at] = -34 + centre * 11 + (rank === 5 && centre >= 4 ? 8 : 0) - (rank === 0 ? 8 : 0);
          e[at] = -30 + centre * 9;
        } else if (type === BISHOP) {
          m[at] = -14 + centre * 5 - (rank === 0 ? 8 : 0) + ((file === 1 || file === 6) && rank === 1 ? 10 : 0);
          e[at] = -10 + centre * 4;
        } else if (type === ROOK) {
          m[at] = (rank === 6 ? 16 : 0) + (rank === 0 ? edge(file) * 3 : 0) - (rank > 1 && rank < 6 && edge(file) === 0 ? 5 : 0);
          e[at] = rank === 6 ? 14 : rank * 2;
        } else if (type === QUEEN) {
          m[at] = -6 + centre * 2 - (rank === 0 ? 2 : 0);
          e[at] = -22 + centre * 8;
        } else {
          const home = rank === 0 ? [22, 34, 12, -6, 0, -4, 36, 24][file] : 0;
          m[at] = rank === 0 ? home : -14 - rank * 16 - edge(file) * 6;
          e[at] = -36 + centre * 13;
        }
      }
    }
    mg[type] = m;
    eg[type] = e;
  }
  return { mg, eg };
};
const TABLES = buildTables();

// One number per (coloured piece, square), so a position's score can be kept
// up to date while moves are made.
const MG = [];
const EG = [];
for (let code = 0; code < 16; code += 1) {
  const type = code & 7;
  MG[code] = new Int16Array(128);
  EG[code] = new Int16Array(128);
  if (type < PAWN || type > KING) continue;
  const sign = code & BLACK ? -1 : 1;
  for (let sq = 0; sq < 128; sq += 1) {
    if (sq & 0x88) continue;
    const rank = code & BLACK ? 7 - rankOf(sq) : rankOf(sq);
    const at = rank * 8 + fileOf(sq);
    MG[code][sq] = sign * (MG_VALUE[type] + TABLES.mg[type][at]);
    EG[code][sq] = sign * (EG_VALUE[type] + TABLES.eg[type][at]);
  }
}

// Two 32-bit keys per position (Zobrist hashing), from a fixed little random
// generator so results never depend on the run.
let seed = 20261225;
const rand32 = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) | 0;
};
const keys = (length) => {
  const out = new Int32Array(length);
  for (let i = 0; i < length; i += 1) out[i] = rand32();
  return out;
};
const PIECE_LO = keys(16 * 128);
const PIECE_HI = keys(16 * 128);
const CASTLE_LO = keys(16);
const CASTLE_HI = keys(16);
const EP_LO = keys(128);
const EP_HI = keys(128);
const SIDE_LO = rand32();
const SIDE_HI = rand32();

// ---------------------------------------------------------------- position

const board = new Uint8Array(128);
const kings = [0, 0]; // white, black
let side = WHITE;
let castling = 0; // 1 K, 2 Q, 4 k, 8 q
let epSquare = -1;
let halfMoves = 0;
let mgScore = 0;
let egScore = 0;
let phase = 0;
let lo = 0;
let hi = 0;

// What a move changes and make() cannot work out again.
const undoStack = [];
for (let i = 0; i < 256; i += 1) undoStack.push({ captured: 0, castling: 0, ep: -1, half: 0, mg: 0, eg: 0, phase: 0, lo: 0, hi: 0 });
let undoTop = 0;

// Castling rights that die when a move touches a square.
const RIGHTS = new Uint8Array(128).fill(15);
RIGHTS[0x00] = 13;
RIGHTS[0x07] = 14;
RIGHTS[0x04] = 12;
RIGHTS[0x70] = 7;
RIGHTS[0x77] = 11;
RIGHTS[0x74] = 3;

const put = (code, sq) => {
  board[sq] = code;
  mgScore += MG[code][sq];
  egScore += EG[code][sq];
  phase += PHASE[code & 7];
  const at = code * 128 + sq;
  lo ^= PIECE_LO[at];
  hi ^= PIECE_HI[at];
};
const take = (sq) => {
  const code = board[sq];
  board[sq] = 0;
  mgScore -= MG[code][sq];
  egScore -= EG[code][sq];
  phase -= PHASE[code & 7];
  const at = code * 128 + sq;
  lo ^= PIECE_LO[at];
  hi ^= PIECE_HI[at];
};

const setPosition = (fen) => {
  const [placement, turn, rights, ep, half] = String(fen).split(" ");
  board.fill(0);
  mgScore = 0;
  egScore = 0;
  phase = 0;
  lo = 0;
  hi = 0;
  undoTop = 0;
  placement.split("/").forEach((row, index) => {
    let file = 0;
    for (const char of row) {
      if (char >= "1" && char <= "8") {
        file += Number(char);
        continue;
      }
      const type = LETTERS.indexOf(char.toLowerCase());
      const code = type | (char === char.toLowerCase() ? BLACK : WHITE);
      const sq = (7 - index) * 16 + file;
      put(code, sq);
      if (type === KING) kings[code >> 3] = sq;
      file += 1;
    }
  });
  side = turn === "b" ? BLACK : WHITE;
  castling = 0;
  for (const char of rights || "-") castling |= { K: 1, Q: 2, k: 4, q: 8 }[char] || 0;
  epSquare = ep && ep !== "-" ? squareAt(ep) : -1;
  // Only count the en-passant square when a pawn can use it.
  if (epSquare >= 0 && !epUsable()) epSquare = -1;
  halfMoves = Number(half) || 0;
  lo ^= CASTLE_LO[castling];
  hi ^= CASTLE_HI[castling];
  if (epSquare >= 0) {
    lo ^= EP_LO[epSquare];
    hi ^= EP_HI[epSquare];
  }
  if (side) {
    lo ^= SIDE_LO;
    hi ^= SIDE_HI;
  }
};

const epUsable = () => {
  const from = side === WHITE ? -16 : 16;
  const pawn = PAWN | side;
  return (
    (!((epSquare + from - 1) & 0x88) && board[epSquare + from - 1] === pawn) ||
    (!((epSquare + from + 1) & 0x88) && board[epSquare + from + 1] === pawn)
  );
};

/** Whether `by` (WHITE or BLACK) attacks a square. */
const attacked = (sq, by) => {
  const back = by === WHITE ? -16 : 16;
  const pawn = PAWN | by;
  if (!((sq + back - 1) & 0x88) && board[sq + back - 1] === pawn) return true;
  if (!((sq + back + 1) & 0x88) && board[sq + back + 1] === pawn) return true;
  const knight = KNIGHT | by;
  for (let i = 0; i < 8; i += 1) {
    const at = sq + N_STEPS[i];
    if (!(at & 0x88) && board[at] === knight) return true;
  }
  const king = KING | by;
  for (let i = 0; i < 8; i += 1) {
    const at = sq + K_STEPS[i];
    if (!(at & 0x88) && board[at] === king) return true;
  }
  const queen = QUEEN | by;
  const bishop = BISHOP | by;
  for (let i = 0; i < 4; i += 1) {
    const step = B_STEPS[i];
    let at = sq + step;
    while (!(at & 0x88)) {
      const code = board[at];
      if (code) {
        if (code === bishop || code === queen) return true;
        break;
      }
      at += step;
    }
  }
  const rook = ROOK | by;
  for (let i = 0; i < 4; i += 1) {
    const step = R_STEPS[i];
    let at = sq + step;
    while (!(at & 0x88)) {
      const code = board[at];
      if (code) {
        if (code === rook || code === queen) return true;
        break;
      }
      at += step;
    }
  }
  return false;
};

const inCheck = () => attacked(kings[side >> 3], side ^ BLACK);

// ------------------------------------------------------------------- moves

// A move is one number: from | to << 7 | promotion << 14 | flags.
const moveLists = [];
const scoreLists = [];
for (let i = 0; i < MAX_PLY + 2; i += 1) {
  moveLists.push(new Int32Array(256));
  scoreLists.push(new Int32Array(256));
}

const generate = (list, capturesOnly) => {
  let count = 0;
  const enemy = side ^ BLACK;
  const forward = side === WHITE ? 16 : -16;
  const startRank = side === WHITE ? 1 : 6;
  const lastRank = side === WHITE ? 7 : 0;
  for (let from = 0; from < 128; from += 1) {
    if (from & 0x88) {
      from += 7;
      continue;
    }
    const code = board[from];
    if (!code || (code & BLACK) !== side) continue;
    const type = code & 7;
    if (type === PAWN) {
      const one = from + forward;
      if (!board[one]) {
        if (rankOf(one) === lastRank) {
          list[count++] = from | (one << 7) | (QUEEN << 14);
          if (!capturesOnly) {
            list[count++] = from | (one << 7) | (KNIGHT << 14);
            list[count++] = from | (one << 7) | (ROOK << 14);
            list[count++] = from | (one << 7) | (BISHOP << 14);
          }
        } else if (!capturesOnly) {
          list[count++] = from | (one << 7);
          if (rankOf(from) === startRank && !board[one + forward]) {
            list[count++] = from | ((one + forward) << 7) | FLAG_DOUBLE;
          }
        }
      }
      for (let d = -1; d <= 1; d += 2) {
        const to = one + d;
        if (to & 0x88) continue;
        const target = board[to];
        if (target && (target & BLACK) === enemy) {
          if (rankOf(to) === lastRank) {
            list[count++] = from | (to << 7) | (QUEEN << 14) | FLAG_CAPTURE;
            if (!capturesOnly) {
              list[count++] = from | (to << 7) | (KNIGHT << 14) | FLAG_CAPTURE;
              list[count++] = from | (to << 7) | (ROOK << 14) | FLAG_CAPTURE;
              list[count++] = from | (to << 7) | (BISHOP << 14) | FLAG_CAPTURE;
            }
          } else list[count++] = from | (to << 7) | FLAG_CAPTURE;
        } else if (to === epSquare) {
          list[count++] = from | (to << 7) | FLAG_CAPTURE | FLAG_EP;
        }
      }
      continue;
    }
    const steps = type === KNIGHT ? N_STEPS : type === BISHOP ? B_STEPS : type === ROOK ? R_STEPS : K_STEPS;
    const slides = type === BISHOP || type === ROOK || type === QUEEN;
    for (let i = 0; i < steps.length; i += 1) {
      let to = from + steps[i];
      while (!(to & 0x88)) {
        const target = board[to];
        if (target) {
          if ((target & BLACK) === enemy) list[count++] = from | (to << 7) | FLAG_CAPTURE;
          break;
        }
        if (!capturesOnly) list[count++] = from | (to << 7);
        if (!slides) break;
        to += steps[i];
      }
    }
    if (type === KING && !capturesOnly) {
      const short = side === WHITE ? 1 : 4;
      const long = side === WHITE ? 2 : 8;
      const home = side === WHITE ? 0x04 : 0x74;
      if (from === home && castling & (short | long) && !attacked(home, enemy)) {
        if (castling & short && !board[home + 1] && !board[home + 2] && !attacked(home + 1, enemy)) {
          list[count++] = from | ((home + 2) << 7) | FLAG_CASTLE;
        }
        if (
          castling & long &&
          !board[home - 1] &&
          !board[home - 2] &&
          !board[home - 3] &&
          !attacked(home - 1, enemy)
        ) {
          list[count++] = from | ((home - 2) << 7) | FLAG_CASTLE;
        }
      }
    }
  }
  return count;
};

/** Plays a move; false (with the board unchanged) when it leaves the king in check. */
const make = (move) => {
  const from = move & 127;
  const to = (move >> 7) & 127;
  const promotion = (move >> 14) & 7;
  const us = side;
  const saved = undoStack[undoTop++];
  saved.castling = castling;
  saved.ep = epSquare;
  saved.half = halfMoves;
  saved.mg = mgScore;
  saved.eg = egScore;
  saved.phase = phase;
  saved.lo = lo;
  saved.hi = hi;
  const code = board[from];
  const type = code & 7;
  saved.captured = move & FLAG_EP ? PAWN | (us ^ BLACK) : board[to];

  if (move & FLAG_EP) take(to + (us === WHITE ? -16 : 16));
  else if (board[to]) take(to);
  take(from);
  put(promotion ? promotion | us : code, to);
  if (type === KING) {
    kings[us >> 3] = to;
    if (move & FLAG_CASTLE) {
      const short = to > from;
      const rookFrom = short ? to + 1 : to - 2;
      const rookTo = short ? to - 1 : to + 1;
      const rook = board[rookFrom];
      take(rookFrom);
      put(rook, rookTo);
    }
  }
  if (epSquare >= 0) {
    lo ^= EP_LO[epSquare];
    hi ^= EP_HI[epSquare];
  }
  const rights = castling & RIGHTS[from] & RIGHTS[to];
  if (rights !== castling) {
    lo ^= CASTLE_LO[castling] ^ CASTLE_LO[rights];
    hi ^= CASTLE_HI[castling] ^ CASTLE_HI[rights];
    castling = rights;
  }
  halfMoves = type === PAWN || saved.captured ? 0 : halfMoves + 1;
  side ^= BLACK;
  lo ^= SIDE_LO;
  hi ^= SIDE_HI;
  epSquare = -1;
  if (move & FLAG_DOUBLE) {
    epSquare = (from + to) >> 1;
    if (epUsable()) {
      lo ^= EP_LO[epSquare];
      hi ^= EP_HI[epSquare];
    } else epSquare = -1;
  }
  if (attacked(kings[us >> 3], side)) {
    unmake(move);
    return false;
  }
  return true;
};

const unmake = (move) => {
  const from = move & 127;
  const to = (move >> 7) & 127;
  const saved = undoStack[--undoTop];
  side ^= BLACK;
  const us = side;
  const code = (move >> 14) & 7 ? PAWN | us : board[to];
  board[from] = code;
  if (move & FLAG_EP) {
    board[to] = 0;
    board[to + (us === WHITE ? -16 : 16)] = saved.captured;
  } else board[to] = saved.captured;
  if ((code & 7) === KING) {
    kings[us >> 3] = from;
    if (move & FLAG_CASTLE) {
      const short = to > from;
      const rookFrom = short ? to + 1 : to - 2;
      const rookTo = short ? to - 1 : to + 1;
      board[rookFrom] = board[rookTo];
      board[rookTo] = 0;
    }
  }
  castling = saved.castling;
  epSquare = saved.ep;
  halfMoves = saved.half;
  mgScore = saved.mg;
  egScore = saved.eg;
  phase = saved.phase;
  lo = saved.lo;
  hi = saved.hi;
};

/** Number of positions `depth` moves deep; the tests compare it with known counts. */
export const perft = (fen, depth) => {
  setPosition(fen);
  const walk = (left, ply) => {
    const list = moveLists[ply];
    const count = generate(list, false);
    let nodes = 0;
    for (let i = 0; i < count; i += 1) {
      if (!make(list[i])) continue;
      nodes += left <= 1 ? 1 : walk(left - 1, ply + 1);
      unmake(list[i]);
    }
    return nodes;
  };
  return walk(depth, 0);
};

// -------------------------------------------------------------- evaluation

const PASSED = [0, 4, 8, 16, 34, 62, 100, 0];
const pawnFiles = [new Int8Array(10), new Int8Array(10)]; // count per file, shifted by one
const pawnFront = [new Int8Array(10), new Int8Array(10)]; // the rearmost pawn's rank per file, own view

/** The position from the side to move, in hundredths of a pawn. */
const evaluate = () => {
  const [whiteFiles, blackFiles] = pawnFiles;
  const [whiteRear, blackRear] = pawnFront;
  whiteFiles.fill(0);
  blackFiles.fill(0);
  whiteRear.fill(9);
  blackRear.fill(9);
  let whiteBishops = 0;
  let blackBishops = 0;
  let extra = 0;
  for (let sq = 0; sq < 120; sq += 1) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const code = board[sq];
    if (code === PAWN) {
      const file = fileOf(sq) + 1;
      whiteFiles[file] += 1;
      if (rankOf(sq) < whiteRear[file]) whiteRear[file] = rankOf(sq);
    } else if (code === (PAWN | BLACK)) {
      const file = fileOf(sq) + 1;
      blackFiles[file] += 1;
      if (7 - rankOf(sq) < blackRear[file]) blackRear[file] = 7 - rankOf(sq);
    } else if (code === BISHOP) whiteBishops += 1;
    else if (code === (BISHOP | BLACK)) blackBishops += 1;
  }
  if (whiteBishops > 1) extra += 28;
  if (blackBishops > 1) extra -= 28;
  const passedScale = phase < 8 ? 2 : 1;
  for (let sq = 0; sq < 120; sq += 1) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const code = board[sq];
    if (!code) continue;
    const type = code & 7;
    const file = fileOf(sq) + 1;
    if (type === PAWN) {
      const white = code === PAWN;
      const own = white ? whiteFiles : blackFiles;
      const theirs = white ? blackRear : whiteRear;
      const rank = white ? rankOf(sq) : 7 - rankOf(sq);
      let score = 0;
      if (own[file] > 1) score -= 9;
      if (!own[file - 1] && !own[file + 1]) score -= 11;
      // Passed: no enemy pawn on this or a neighbouring file still ahead.
      const ahead = 7 - rank;
      if (!(theirs[file] < ahead) && !(theirs[file - 1] < ahead) && !(theirs[file + 1] < ahead)) {
        score += PASSED[rank] * passedScale;
      }
      extra += white ? score : -score;
    } else if (type === ROOK) {
      const white = code === ROOK;
      const own = white ? whiteFiles : blackFiles;
      const theirs = white ? blackFiles : whiteFiles;
      const score = own[file] ? 0 : theirs[file] ? 9 : 18;
      extra += white ? score : -score;
    }
  }
  // Pawns in front of a castled king, while the queens are around.
  if (phase > 10) {
    for (let c = 0; c < 2; c += 1) {
      const king = kings[c];
      const rank = c ? 7 - rankOf(king) : rankOf(king);
      if (rank > 1) continue;
      const own = c ? blackRear : whiteRear;
      let holes = 0;
      for (let f = fileOf(king); f <= fileOf(king) + 2; f += 1) {
        if (f < 1 || f > 8) continue;
        if (own[f] > 2) holes += 1;
      }
      extra += c ? holes * 13 : -holes * 13;
    }
  }
  const middle = Math.min(phase, FULL_PHASE);
  const score = ((mgScore * middle + egScore * (FULL_PHASE - middle)) / FULL_PHASE + extra) | 0;
  return (side === WHITE ? score : -score) + 8;
};

// ------------------------------------------------------------------ search

const TT_BITS = 16;
const TT_SIZE = 1 << TT_BITS;
const ttKey = new Int32Array(TT_SIZE);
const ttMove = new Int32Array(TT_SIZE);
const ttScore = new Int16Array(TT_SIZE);
const ttInfo = new Uint8Array(TT_SIZE); // depth * 4 + bound (1 exact, 2 lower, 3 upper)

const killers = new Int32Array((MAX_PLY + 2) * 2);
const history = new Int32Array(16 * 128);
const pathLo = new Int32Array(300);
const pathHi = new Int32Array(300);
let pathTop = 0;
let seenBefore = new Set();

let nodes = 0;
let deadline = 0;
let stopped = false;
let clock = () => Date.now();

const positionKey = (a, b) => a * 2097152 + (b >>> 11); // fits a double exactly

const scoreMoves = (list, scores, count, ply, hashMove) => {
  for (let i = 0; i < count; i += 1) {
    const move = list[i];
    if (move === hashMove) scores[i] = 1 << 30;
    else if (move & FLAG_CAPTURE || (move >> 14) & 7) {
      const victim = move & FLAG_EP ? PAWN : board[(move >> 7) & 127] & 7;
      scores[i] = (1 << 24) + ((victim + ((move >> 14) & 7)) << 8) - (board[move & 127] & 7);
    } else if (move === killers[ply * 2]) scores[i] = 1 << 22;
    else if (move === killers[ply * 2 + 1]) scores[i] = (1 << 22) - 1;
    else scores[i] = Math.min(history[board[move & 127] * 128 + ((move >> 7) & 127)], (1 << 22) - 2);
  }
};

/** Brings the best remaining move to position i. */
const pick = (list, scores, count, i) => {
  let best = i;
  for (let j = i + 1; j < count; j += 1) if (scores[j] > scores[best]) best = j;
  if (best !== i) {
    const move = list[best];
    const score = scores[best];
    list[best] = list[i];
    scores[best] = scores[i];
    list[i] = move;
    scores[i] = score;
  }
  return list[i];
};

const outOfTime = () => {
  if (!stopped && (nodes & 511) === 0 && clock() >= deadline) stopped = true;
  return stopped;
};

const quiesce = (alpha, beta, ply) => {
  nodes += 1;
  if (outOfTime()) return 0;
  const stand = evaluate();
  if (stand >= beta || ply >= MAX_PLY) return stand;
  if (stand > alpha) alpha = stand;
  const list = moveLists[ply];
  const scores = scoreLists[ply];
  const count = generate(list, true);
  scoreMoves(list, scores, count, ply, 0);
  let best = stand;
  for (let i = 0; i < count; i += 1) {
    const move = pick(list, scores, count, i);
    const victim = move & FLAG_EP ? PAWN : board[(move >> 7) & 127] & 7;
    // Even winning this piece would not be enough.
    if (!((move >> 14) & 7) && stand + EG_VALUE[victim] + 160 < alpha) continue;
    if (!make(move)) continue;
    const score = -quiesce(-beta, -alpha, ply + 1);
    unmake(move);
    if (stopped) return 0;
    if (score > best) {
      best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
  }
  return best;
};

const search = (depth, alpha, beta, ply, canPass) => {
  if (halfMoves >= 100) return 0;
  // A position seen before is worth a draw: no walking in circles when ahead.
  for (let i = pathTop - 2; i >= 0 && i >= pathTop - halfMoves; i -= 2) {
    if (pathLo[i] === lo && pathHi[i] === hi) return 0;
  }
  const checked = inCheck();
  if (checked && ply < MAX_PLY - 8) depth += 1;
  if (depth <= 0 || ply >= MAX_PLY) return quiesce(alpha, beta, ply);
  nodes += 1;
  if (outOfTime()) return 0;

  const slot = lo & (TT_SIZE - 1);
  let hashMove = 0;
  if (ttKey[slot] === hi) {
    hashMove = ttMove[slot];
    const bound = ttInfo[slot] & 3;
    if (ttInfo[slot] >> 2 >= depth) {
      let score = ttScore[slot];
      if (score > MATE - 200) score -= ply;
      else if (score < -MATE + 200) score += ply;
      if (bound === 1 || (bound === 2 && score >= beta) || (bound === 3 && score <= alpha)) return score;
    }
  }

  // Passing the move and still being far ahead: no need to look closely.
  if (canPass && !checked && depth >= 3 && phase > 6 && evaluate() >= beta) {
    const ep = epSquare;
    const savedLo = lo;
    const savedHi = hi;
    if (ep >= 0) {
      lo ^= EP_LO[ep];
      hi ^= EP_HI[ep];
    }
    epSquare = -1;
    side ^= BLACK;
    lo ^= SIDE_LO;
    hi ^= SIDE_HI;
    pathLo[pathTop] = savedLo;
    pathHi[pathTop++] = savedHi;
    const score = -search(depth - 3, -beta, -beta + 1, ply + 1, false);
    pathTop -= 1;
    side ^= BLACK;
    epSquare = ep;
    lo = savedLo;
    hi = savedHi;
    if (stopped) return 0;
    if (score >= beta) return beta;
  }

  const list = moveLists[ply];
  const scores = scoreLists[ply];
  const count = generate(list, false);
  scoreMoves(list, scores, count, ply, hashMove);
  let best = -INFINITY;
  let bestMove = 0;
  let bound = 3;
  let legal = 0;
  pathLo[pathTop] = lo;
  pathHi[pathTop++] = hi;
  for (let i = 0; i < count; i += 1) {
    const move = pick(list, scores, count, i);
    if (!make(move)) continue;
    legal += 1;
    const quiet = !(move & FLAG_CAPTURE) && !((move >> 14) & 7);
    let score;
    if (legal === 1) score = -search(depth - 1, -beta, -alpha, ply + 1, true);
    else {
      // Later quiet moves are first looked at less deeply.
      const less = quiet && !checked && depth >= 3 && legal > 4 ? (legal > 12 ? 2 : 1) : 0;
      score = -search(depth - 1 - less, -alpha - 1, -alpha, ply + 1, true);
      if (score > alpha && (less || score < beta)) score = -search(depth - 1, -beta, -alpha, ply + 1, true);
    }
    unmake(move);
    if (stopped) {
      pathTop -= 1;
      return 0;
    }
    if (score > best) {
      best = score;
      bestMove = move;
      if (score > alpha) {
        alpha = score;
        bound = 1;
      }
      if (alpha >= beta) {
        bound = 2;
        if (quiet) {
          if (killers[ply * 2] !== move) {
            killers[ply * 2 + 1] = killers[ply * 2];
            killers[ply * 2] = move;
          }
          const at = board[move & 127] * 128 + ((move >> 7) & 127);
          history[at] = Math.min(history[at] + depth * depth, 1 << 20);
        }
        break;
      }
    }
  }
  pathTop -= 1;
  if (!legal) return checked ? -MATE + ply : 0;
  let stored = best;
  if (stored > MATE - 200) stored += ply;
  else if (stored < -MATE + 200) stored -= ply;
  ttKey[slot] = hi;
  ttMove[slot] = bestMove;
  ttScore[slot] = stored;
  ttInfo[slot] = Math.min(depth, 60) * 4 + bound;
  return best;
};

// ------------------------------------------------------------------ levels

// depth: how far it looks; ms: how long it may think; slack: how much worse
// than its best move (in hundredths of a pawn) it may still play; slip: how
// often it does not look at all.
export const LEVELS = {
  easy: { depth: 2, ms: 250, slack: 90, slip: 0.22 },
  medium: { depth: 3, ms: 700, slack: 28, slip: 0 },
  hard: { depth: 24, ms: 1400, slack: 0, slip: 0 },
};
const SLICE_MS = 45;
const OPENING_SLACK = 18; // the first few moves vary at every level

const toMove = (move) => ({
  from: squareName(move & 127),
  to: squareName((move >> 7) & 127),
  promotion: (move >> 14) & 7 ? LETTERS[(move >> 14) & 7] : undefined,
});

// The position being searched is on `board` again when this is asked.
const isRimKnight = (move) => {
  const file = (move >> 7) & 7;
  return (board[move & 127] & 7) === KNIGHT && (file === 0 || file === 7);
};

let run = 0;

/** Stops a chooseMove() that is still thinking; it answers null. */
export const cancelThinking = () => {
  run += 1;
};

const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * The computer's move for a position, or null when there is none (or the
 * search was cancelled).
 * seen: earlier positions of the game (FEN), so it does not repeat them.
 */
export const chooseMove = async ({
  fen,
  level = "medium",
  seen = [],
  random = Math.random,
  budgetMs,
  sliceMs = SLICE_MS,
  now = () => Date.now(),
  pause = breathe,
}) => {
  const mine = (run += 1);
  const rules = LEVELS[level] || LEVELS.medium;
  clock = now;
  seenBefore = new Set();
  seen.forEach((old) => {
    setPosition(old);
    seenBefore.add(positionKey(lo, hi));
  });
  setPosition(fen);
  killers.fill(0);
  history.fill(0);
  ttKey.fill(0);
  ttInfo.fill(0);
  ttMove.fill(0);
  nodes = 0;
  pathTop = 0;

  const list = new Int32Array(256);
  const count = generate(list, false);
  const roots = [];
  for (let i = 0; i < count; i += 1) {
    if (!make(list[i])) continue;
    const repeats = seenBefore.has(positionKey(lo, hi));
    roots.push({ move: list[i], repeats });
    unmake(list[i]);
  }
  if (!roots.length) return null;
  if (roots.length === 1) return toMove(roots[0].move);
  if (rules.slip && random() < rules.slip) return toMove(roots[Math.floor(random() * roots.length)].move);

  const moveNumber = Number(String(fen).split(" ")[5]) || 1;
  const slack = Math.max(rules.slack, moveNumber <= 4 ? OPENING_SLACK : 0);
  const end = now() + (budgetMs || rules.ms);
  let lastPause = now();
  let settled = [];

  for (let depth = 1; depth <= rules.depth; depth += 1) {
    const pass = [];
    let best = -INFINITY;
    for (const root of roots) {
      // Only moves within `slack` of the best need their exact score.
      const floor = best === -INFINITY ? -INFINITY : best - slack - 1;
      let score = 0;
      for (;;) {
        stopped = false;
        // The first pass always finishes, so there is always an answer.
        deadline = depth === 1 ? Infinity : Math.min(end, lastPause + sliceMs);
        make(root.move);
        score = root.repeats ? 0 : -search(depth - 1, -INFINITY, -floor, 1, true);
        unmake(root.move);
        const halfway = stopped && now() < end;
        if (halfway || now() - lastPause > sliceMs / 2) {
          await pause();
          if (mine !== run) return null;
          lastPause = now();
        }
        // A look that was cut short starts again; what it had finished is in
        // the table, so it soon goes on from where it was.
        if (!halfway) break;
      }
      if (stopped) break;
      pass.push({ ...root, score });
      if (score > best) best = score;
    }
    // The best move so far is looked at first, so even a pass that ran out of
    // time knows at least as much as the one before it.
    if (pass.length) settled = pass;
    if (pass.length < roots.length) break;
    roots.splice(0, roots.length, ...pass.sort((x, y) => y.score - x.score));
    if (Math.abs(best) > MATE - 200 || now() >= end) break;
  }

  settled.sort((x, y) => y.score - x.score);
  const top = settled[0].score;
  // Among equals the first one wins: it was already the best a step earlier.
  const good =
    !slack || Math.abs(top) > MATE - 200 ? [settled[0]] : settled.filter((root) => root.score >= top - slack);
  // Variety in the opening, but no knight on the edge of the board.
  const sound = moveNumber > 4 ? good : good.filter((root) => !isRimKnight(root.move));
  const choice = sound.length ? sound : good;
  return toMove(choice[Math.floor(random() * choice.length)].move);
};
