// The computer's shots. Runs on the player's own device, a little at a time so
// the board stays smooth, and the shot is then sent like anybody else's.
//
// Identical copies: web/src/pages/carrom/lib/bot.js and
// expo-connect-app/src/lib/carrom/bot.js
//
// It looks for pieces it can send into a pocket, plays the best ideas out with
// the real physics, takes the one that ends best, and then aims a little off:
// how much is what makes the difference between the levels.
// eslint-disable-next-line strict -- this file also runs in Node
"use strict";

const {
  BASE_MAX_X,
  BASE_MIN_X,
  BASE_Y,
  BOUNCE_PIECE,
  DRAG,
  MAX_POWER,
  PIECE_R,
  POCKETS,
  SIZE,
  STRIKER_MASS,
  STRIKER_R,
  TOP_SPEED,
  isFree,
  kindOf,
  nearestFree,
  shotProblem,
  wholeAim,
} = require("./physics");
const { QUEEN, leftOf, playShot, scoreOf } = require("./rules");

// wobble: how far off the aim goes (1 = about 57 degrees); tries: shots played
// out before deciding; blunder: how often it just shoots at something.
const LEVELS = {
  easy: { wobble: 0.1, powerWobble: 0.22, tries: 3, wild: 1, blunder: 0.3 },
  medium: { wobble: 0.05, powerWobble: 0.12, tries: 6, wild: 2, blunder: 0.08 },
  hard: { wobble: 0.02, powerWobble: 0.06, tries: 12, wild: 6, blunder: 0 },
};

// With every piece to choose from there is always an easy one, so in the points
// game the same player has to aim worse to be as beatable.
const POINTS_WOBBLE = 2.1;
const PLACES = 9; // places on the line it looks from
const REACH = PIECE_R + STRIKER_R;

/** Does anything stand in the way of a circle going from a to b? */
const isClear = (pieces, ax, ay, bx, by, reach, skip) => {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy || 1;
  for (let i = 0; i < pieces.length; i += 1) {
    const spot = pieces[i];
    if (!spot || i === skip) continue;
    let along = ((spot[0] - ax) * dx + (spot[1] - ay) * dy) / length2;
    along = along < 0 ? 0 : along > 1 ? 1 : along;
    const ox = spot[0] - (ax + dx * along);
    const oy = spot[1] - (ay + dy * along);
    if (ox * ox + oy * oy < reach * reach) return false;
  }
  return true;
};

/** Which pieces this seat would like to see fall. */
const targetsOf = (table, seat) => {
  const wanted = [];
  const holding = table.queen.at === "held" && table.queen.seat === seat;
  for (let id = 0; id < table.pieces.length; id += 1) {
    if (!table.pieces[id]) continue;
    if (id === QUEEN) {
      const ready = table.variant === "points" || table.got[seat].length > 0;
      if (ready && !holding) wanted.push(id);
    } else if (table.variant === "points" || kindOf(id) === table.colors[seat]) wanted.push(id);
  }
  return wanted;
};

/** Straight shots: striker to piece, piece to pocket. Easiest first. */
const straightShots = (table, seat) => {
  const { pieces } = table;
  const y0 = BASE_Y[seat];
  const ahead = seat === 0 ? -1 : 1;
  const places = [];
  for (let k = 0; k < PLACES; k += 1) {
    const x = Math.round(BASE_MIN_X + ((BASE_MAX_X - BASE_MIN_X) * k) / (PLACES - 1));
    if (isFree(pieces, seat, x)) places.push(x);
  }
  const passOn = ((1 + BOUNCE_PIECE) * STRIKER_MASS) / (STRIKER_MASS + 1); // speed handed to a piece hit full on
  const ideas = [];
  targetsOf(table, seat).forEach((id) => {
    const tx = pieces[id][0];
    const ty = pieces[id][1];
    POCKETS.forEach((pocket) => {
      const px = pocket[0];
      const py = pocket[1];
      const gx = px - tx;
      const gy = py - ty;
      const toPocket = Math.sqrt(gx * gx + gy * gy) || 1;
      const ux = gx / toPocket;
      const uy = gy / toPocket;
      if (!isClear(pieces, tx, ty, px, py, PIECE_R * 2 - 1, id)) return;
      // Where the striker has to be when it touches the piece.
      const hx = tx - ux * REACH;
      const hy = ty - uy * REACH;
      if (hx < STRIKER_R || hx > SIZE - STRIKER_R || hy < STRIKER_R || hy > SIZE - STRIKER_R) return;
      places.forEach((x) => {
        const dx = hx - x;
        const dy = hy - y0;
        const run = Math.sqrt(dx * dx + dy * dy);
        if (run < 1 || (dy * ahead) / run < 0.07) return;
        const straight = (dx * ux + dy * uy) / run; // 1: no angle at all
        if (straight < 0.22) return;
        if (!isClear(pieces, x, y0, hx, hy, REACH - 1, id)) return;
        const pieceSpeed2 = 2 * DRAG * toPocket + 420 * 420;
        const strikerSpeed = Math.sqrt(pieceSpeed2) / (passOn * straight);
        const speed = Math.sqrt(strikerSpeed * strikerSpeed + 2 * DRAG * run);
        const power = Math.round((speed / TOP_SPEED) * MAX_POWER);
        if (power > MAX_POWER * 1.15) return;
        const aim = wholeAim(seat, dx, dy);
        // How far off the piece ends for a small mistake in aiming.
        const error = ((run / REACH) * toPocket) / straight;
        ideas.push({ shot: Object.assign({ x }, aim, { power: Math.max(60, Math.min(MAX_POWER, power)) }), error, id });
      });
    });
  });
  return ideas.sort((a, b) => a.error - b.error);
};

/** The easiest shots, at most two for the same piece so there is something to choose from. */
const pickIdeas = (ideas, count) => {
  const perPiece = {};
  const picked = [];
  for (const idea of ideas) {
    perPiece[idea.id] = (perPiece[idea.id] || 0) + 1;
    if (perPiece[idea.id] <= 2) picked.push(idea);
    if (picked.length >= count) return picked;
  }
  return picked;
};

/** A shot at some piece, off a wall now and then: for when nothing goes in directly. */
const wildShot = (table, seat, random) => {
  const { pieces } = table;
  const wanted = targetsOf(table, seat);
  const list = wanted.length ? wanted : pieces.map((spot, id) => (spot ? id : -1)).filter((id) => id >= 0);
  const target = pieces[list[Math.floor(random() * list.length)]];
  const tx = target[0];
  const ty = target[1];
  const x = nearestFree(pieces, seat, BASE_MIN_X + random() * (BASE_MAX_X - BASE_MIN_X)) ?? Math.round(SIZE / 2);
  const y0 = BASE_Y[seat];
  const behind = seat === 0 ? ty > y0 - 60 : ty < y0 + 60;
  // Pieces on the player's own side are reached by way of the far wall.
  const far = seat === 0 ? STRIKER_R : SIZE - STRIKER_R;
  const ay = behind || random() < 0.2 ? far - (ty - far) * (behind ? 1 : 0.8) : ty;
  const aim = wholeAim(seat, tx - x + (random() - 0.5) * PIECE_R * 2, ay - y0);
  return Object.assign({ x }, aim, { power: Math.round(MAX_POWER * (behind ? 0.6 + random() * 0.35 : 0.35 + random() * 0.45)) });
};

/** How good the table is for `seat` after a shot. */
const worthOf = (before, result, seat) => {
  const { table, outcome } = result;
  if (outcome.winner !== null) return outcome.winner === seat ? 10000 : -10000;
  const them = 1 - seat;
  let worth = 0;
  if (table.variant === "points") {
    worth += (scoreOf(table, seat) - scoreOf(before, seat)) * 6;
  } else {
    worth += (table.got[seat].length - before.got[seat].length) * 100;
    worth -= (table.got[them].length - before.got[them].length) * 90;
  }
  if (outcome.queen === "covered") worth += 160;
  if (outcome.queen === "held") worth += leftOf(table, "w") + leftOf(table, "b") > 1 ? 70 : 0;
  if (outcome.queen === "returned") worth -= 40;
  if (outcome.foul) worth -= 120;
  if (outcome.again) worth += 45;
  // Pieces of ours that lie near a pocket are half the next shot.
  targetsOf(table, seat).forEach((id) => {
    const spot = table.pieces[id];
    let near = Infinity;
    POCKETS.forEach((pocket) => {
      const dx = spot[0] - pocket[0];
      const dy = spot[1] - pocket[1];
      near = Math.min(near, dx * dx + dy * dy);
    });
    if (near < 160 * 160) worth += outcome.again ? 14 : 5;
  });
  return worth;
};

/** A number around 0, seldom beyond 1 either way. */
const wobble = (random) => (random() + random() + random() - 1.5) / 1.5;

const nudge = (seat, shot, turn, push) => {
  // For small angles, going sideways by `turn` is turning by it.
  const aim = wholeAim(seat, shot.dx - shot.dy * turn, shot.dy + shot.dx * turn);
  return Object.assign({}, shot, aim, { power: Math.max(40, Math.min(MAX_POWER, Math.round(shot.power * (1 + push)))) });
};

const openingShot = (seat, random) => {
  const x = Math.round(SIZE / 2 + (random() - 0.5) * 240);
  const aim = wholeAim(seat, SIZE / 2 - x + (random() - 0.5) * 30, SIZE / 2 - BASE_Y[seat]);
  return Object.assign({ x }, aim, { power: Math.round(MAX_POWER * (0.72 + random() * 0.26)) });
};

/** Step by step (a generator), so the caller can let the screen breathe between two tries. */
function* thinkOf(table, level, random) {
  const seat = table.turn;
  const skill = LEVELS[level] || LEVELS.medium;
  const off = skill.wobble * (table.variant === "points" ? POINTS_WOBBLE : 1);
  let best = null;
  if (table.shots === 0) best = openingShot(seat, random);
  else if (random() < skill.blunder) best = wildShot(table, seat, random);
  else {
    let bestWorth = -Infinity;
    const ideas = pickIdeas(straightShots(table, seat), skill.tries);
    yield;
    const shots = ideas.map((idea) => idea.shot);
    // With enough good shots at hand there is no need for wild ones.
    const wild = shots.length >= 3 ? 0 : skill.wild * (shots.length ? 1 : 2);
    for (let k = 0; k < wild; k += 1) shots.push(wildShot(table, seat, random));
    for (const shot of shots) {
      // The shot as meant, and a little off to either side: a safe shot beats a lucky one.
      const versions = level === "hard" ? [0, off * 0.7, -off * 0.7] : [0];
      let worth = 0;
      for (const turn of versions) {
        const result = playShot(table, turn ? nudge(seat, shot, turn, 0) : shot, { record: false });
        worth += (result.error ? -5000 : worthOf(table, result, seat)) / versions.length;
        yield;
      }
      if (worth > bestWorth) {
        bestWorth = worth;
        best = shot;
      }
    }
  }
  const shot = nudge(seat, best, wobble(random) * off, wobble(random) * skill.powerWobble);
  return shotProblem(table.pieces, seat, shot) ? Object.assign({}, shot, { x: nearestFree(table.pieces, seat, shot.x) ?? shot.x }) : shot;
}

/** The computer's shot at once (tests). */
const chooseShot = (table, level, random = Math.random) => {
  const thinking = thinkOf(table, level, random);
  for (;;) {
    const { done, value } = thinking.next();
    if (done) return value;
  }
};

/**
 * The computer's shot, worked out in slices of `sliceMs`. Returns
 * { promise, cancel }; a cancelled one answers null.
 */
const thinkAhead = (table, level, { random = Math.random, sliceMs = 7, now = () => Date.now() } = {}) => {
  const thinking = thinkOf(table, level, random);
  let timer = null;
  let finish = () => {};
  const promise = new Promise((resolve, reject) => {
    finish = resolve;
    const slice = () => {
      timer = null;
      const started = now();
      try {
        do {
          const { done, value } = thinking.next();
          if (done) {
            resolve(value);
            return;
          }
        } while (now() - started < sliceMs);
      } catch (error) {
        reject(error);
        return;
      }
      timer = setTimeout(slice, 0);
    };
    timer = setTimeout(slice, 0);
  });
  return {
    promise,
    cancel: () => {
      clearTimeout(timer);
      finish(null);
    },
  };
};

module.exports = { LEVELS, straightShots, chooseShot, thinkAhead };
