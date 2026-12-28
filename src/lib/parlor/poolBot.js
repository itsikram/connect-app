// The computer's pool shots. Runs on the host's own device, a little at a time
// so the table stays smooth, and the shot is then sent like anybody else's.
//
// Identical copies: web/src/pages/parlor/lib/poolBot.js and
// expo-connect-app/src/lib/parlor/poolBot.js
//
// It looks for balls it can send into a pocket, plays the best ideas out with
// the real physics, takes the one that ends best, and then aims a little off:
// how much is most of the difference between the levels.
"use strict";

const P = require("./poolPhysics");
const R = require("./pool");

// wobble: how far off the aim goes (1 = about 57 degrees); tries: ideas played
// out; spins: top and back spin it thinks about; careful: ideas it also plays a
// little off to either side; blunder: how often it just hits something.
const LEVELS = {
  easy: { wobble: 0.03, powerWobble: 0.2, tries: 2, spins: [0], careful: 0, blunder: 0.3 },
  medium: { wobble: 0.011, powerWobble: 0.1, tries: 5, spins: [0], careful: 0, blunder: 0.07 },
  hard: { wobble: 0.0014, powerWobble: 0.025, tries: 9, spins: [0, -55, 55], careful: 4, blunder: 0 },
};

const D = P.R * 2;

/** Does anything stand in the way of a ball going from a to b? */
const isClear = (balls, ax, ay, bx, by, skip) => {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy || 1;
  const reach = D - 1;
  for (let i = 1; i < balls.length; i += 1) {
    const spot = balls[i];
    if (!spot || i === skip) continue;
    let along = ((spot[0] - ax) * dx + (spot[1] - ay) * dy) / length2;
    along = along < 0 ? 0 : along > 1 ? 1 : along;
    const ox = spot[0] - (ax + dx * along);
    const oy = spot[1] - (ay + dy * along);
    if (ox * ox + oy * oy < reach * reach) return false;
  }
  return true;
};

/** The balls the player to act may hit first. */
const targetsOf = (table, seat) => {
  const need = R.needOf(table, seat);
  const list = [];
  for (let id = 1; id < P.BALLS; id += 1) if (table.balls[id] && R.mayHit(need, id)) list.push(id);
  return list;
};

/** Ways to pot a ball: where the cue ball has to be when it touches it. */
const potLines = (table, seat) => {
  const balls = table.balls;
  const lines = [];
  targetsOf(table, seat).forEach((id) => {
    const tx = balls[id][0];
    const ty = balls[id][1];
    P.MOUTHS.forEach((mouth, pocket) => {
      const gx = mouth[0] - tx;
      const gy = mouth[1] - ty;
      const d2 = Math.sqrt(gx * gx + gy * gy) || 1;
      const ux = gx / d2;
      const uy = gy / d2;
      // A middle pocket only takes a ball that comes at it steeply enough.
      if ((pocket === 1 || pocket === 4) && Math.abs(uy) < 0.55) return;
      const hx = tx - ux * D;
      const hy = ty - uy * D;
      if (hx < P.R - 1 || hx > P.W - P.R + 1 || hy < P.R - 1 || hy > P.H - P.R + 1) return;
      if (!isClear(balls, tx, ty, mouth[0], mouth[1], id)) return;
      lines.push({ id, pocket, hx, hy, ux, uy, d2 });
    });
  });
  return lines;
};

/** How hard to hit so that the ball gets to the pocket with some pace left. */
const powerFor = (d1, d2, cut) => {
  const object = Math.sqrt(600 * d2) + 550;
  const touch = object / (0.97 * cut);
  const speed = Math.sqrt(touch * touch + 1400 * d1);
  return Math.max(90, Math.min(P.MAX_POWER, Math.round((speed / P.TOP_SPEED) * P.MAX_POWER)));
};

/** The idea of potting along `line` with the cue ball at (cx, cy), or null. */
const ideaFrom = (table, line, cx, cy) => {
  const dx = line.hx - cx;
  const dy = line.hy - cy;
  const d1 = Math.sqrt(dx * dx + dy * dy);
  if (d1 < 1) return null;
  const cut = (dx * line.ux + dy * line.uy) / d1; // 1: straight on
  if (cut < 0.28) return null;
  if (!isClear(table.balls, cx, cy, line.hx, line.hy, line.id)) return null;
  return {
    ux: dx / d1,
    uy: dy / d1,
    power: powerFor(d1, line.d2, cut),
    pocket: line.pocket,
    id: line.id,
    hard: (d1 * line.d2) / (cut * cut * D) + line.d2,
  };
};

/** Pots from where the cue ball lies, or from wherever it may be put. Easiest first. */
const potIdeas = (table, seat, inHand) => {
  const lines = potLines(table, seat);
  const ideas = [];
  const add = (line, cx, cy, place) => {
    const idea = ideaFrom(table, line, cx, cy);
    if (!idea) return;
    if (place) {
      idea.x = cx;
      idea.y = cy;
    }
    ideas.push(idea);
  };
  const cue = table.balls[0];
  if (!inHand) {
    if (cue) lines.forEach((line) => add(line, cue[0], cue[1], false));
  } else if (inHand === "head") {
    for (let x = 200; x <= P.HEAD_X; x += 150) {
      for (let y = 150; y <= 850; y += 140) {
        if (P.canPlace(table.balls, x, y, inHand)) lines.forEach((line) => add(line, x, y, true));
      }
    }
  } else {
    lines.forEach((line) => {
      for (const back of [220, 420]) {
        const x = Math.round(line.hx - line.ux * back);
        const y = Math.round(line.hy - line.uy * back);
        if (P.canPlace(table.balls, x, y, inHand)) add(line, x, y, true);
      }
    });
  }
  return ideas.sort((a, b) => a.hard - b.hard);
};

/** The easiest ideas, at most two for the same ball so there is something to choose from. */
const pickIdeas = (ideas, count) => {
  const perBall = {};
  const picked = [];
  for (const idea of ideas) {
    perBall[idea.id] = (perBall[idea.id] || 0) + 1;
    if (perBall[idea.id] <= 2) picked.push(idea);
    if (picked.length >= count) break;
  }
  return picked;
};

/** Where the cue ball is, or a place for it when it is in hand. */
const cueFor = (table, random) => {
  if (table.balls[0]) return { x: table.balls[0][0], y: table.balls[0][1] };
  const x = 100 + random() * (table.inHand === "head" ? 380 : 1800);
  return P.nearestPlace(table.balls, x, 100 + random() * 800, table.inHand);
};

const aimAt = (table, cue, x, y, power) => {
  const dx = x - cue.x;
  const dy = y - cue.y;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const idea = { ux: dx / d, uy: dy / d, power: Math.max(90, Math.min(P.MAX_POWER, Math.round(power))), pocket: null };
  if (!table.balls[0]) {
    idea.x = cue.x;
    idea.y = cue.y;
  }
  return idea;
};

/** The pocket the 8 is most likely heading for, for a shot that wasn't planned as a pot. */
const likelyPocket = (table, idea) => {
  const eight = table.balls[8];
  let best = 0;
  let most = -Infinity;
  P.MOUTHS.forEach((mouth, pocket) => {
    const dx = mouth[0] - eight[0];
    const dy = mouth[1] - eight[1];
    const toward = (dx * idea.ux + dy * idea.uy) / (Math.sqrt(dx * dx + dy * dy) || 1);
    if (toward > most) {
      most = toward;
      best = pocket;
    }
  });
  return best;
};

/** Shots at a ball one may hit, straight or off a cushion: for when nothing can be potted. */
const touchIdeas = (table, seat, random) => {
  const cue = cueFor(table, random);
  const ideas = [];
  targetsOf(table, seat).forEach((id) => {
    const tx = table.balls[id][0];
    const ty = table.balls[id][1];
    const distance = Math.sqrt((tx - cue.x) * (tx - cue.x) + (ty - cue.y) * (ty - cue.y));
    const power = ((Math.sqrt(900 * (distance + 900)) + 400) / P.TOP_SPEED) * P.MAX_POWER;
    if (isClear(table.balls, cue.x, cue.y, tx, ty, id)) {
      ideas.push(aimAt(table, cue, tx + (random() - 0.5) * D, ty + (random() - 0.5) * D, power));
    }
    // Aim at the ball's mirror image behind a cushion.
    [
      [tx, 2 * P.R - ty],
      [tx, 2 * (P.H - P.R) - ty],
      [2 * P.R - tx, ty],
      [2 * (P.W - P.R) - tx, ty],
    ].forEach((image) => ideas.push(aimAt(table, cue, image[0], image[1], power * 1.3)));
  });
  return ideas;
};

/** A few of the list, picked by chance. */
const someOf = (list, count, random) => {
  const rest = list.slice();
  const out = [];
  while (rest.length && out.length < count) out.push(rest.splice(Math.floor(random() * rest.length), 1)[0]);
  return out;
};

const shotOf = (table, idea, top, turn, push) => {
  // For small angles, going sideways by `turn` is turning by it.
  const ux = idea.ux - idea.uy * turn;
  const uy = idea.uy + idea.ux * turn;
  const length = Math.sqrt(ux * ux + uy * uy);
  const shot = {
    type: "shot",
    dx: Math.round((ux / length) * P.MAX_AIM),
    dy: Math.round((uy / length) * P.MAX_AIM),
    power: Math.max(60, Math.min(P.MAX_POWER, Math.round(idea.power * (1 + push)))),
    top,
    side: 0,
  };
  if (idea.x !== undefined) {
    shot.x = idea.x;
    shot.y = idea.y;
  }
  if (R.mustCall(table)) shot.call = idea.pocket === null ? likelyPocket(table, idea) : idea.pocket;
  return shot;
};

/** 0..1: how good the best pot is that `seat` would find on this table. */
const chanceOf = (table, seat) => {
  const best = potIdeas(table, seat, table.inHand)[0];
  return best ? 5000 / (5000 + best.hard) : 0;
};

/** How good the table is for `seat` after a shot. */
const worthOf = (result, seat) => {
  if (result.error) return -1e7;
  const table = result.table;
  const outcome = result.outcome;
  if (outcome.winner !== null) return outcome.winner === seat ? 1e6 : -1e6;
  if (outcome.rerack) return outcome.again ? 100 : -300;
  let worth = outcome.foul ? -700 : 0;
  const group = table.groups[seat];
  outcome.potted.forEach((pot) => {
    if (pot.ball === 0) return;
    worth += !group || P.kindOf(pot.ball) === group ? 160 : -60;
  });
  if (table.phase === "choose") return worth;
  if (outcome.again) worth += 250 + 500 * chanceOf(table, seat);
  else worth -= 450 * chanceOf(table, 1 - seat);
  return worth;
};

const breakShot = (table, level, random) => {
  let apex = null;
  for (let id = 1; id < P.BALLS; id += 1) {
    const spot = table.balls[id];
    if (spot && (!apex || spot[0] < apex[0])) apex = spot;
  }
  const place = P.nearestPlace(table.balls, P.HEAD_X - 20, P.H / 2 + (random() - 0.5) * 260, table.inHand || "head");
  const idea = aimAt(table, place, apex[0], apex[1] + (random() - 0.5) * 12, level === "easy" ? 700 + random() * 200 : 920 + random() * 80);
  idea.x = place.x;
  idea.y = place.y;
  return shotOf(table, idea, 0, 0, 0);
};

/** Step by step (a generator), so the caller can let the screen breathe between two tries. */
function* thinkOf(table, level, random) {
  const seat = table.turn;
  const skill = LEVELS[level] || LEVELS.medium;
  if (table.phase === "choose") {
    // Take the table when there is something on it, else rack and break.
    const offered = Object.assign({}, table, { phase: "play" });
    const good = level === "easy" || chanceOf(offered, seat) > 0.3;
    return { type: "choose", choice: good ? "play" : "rebreak" };
  }
  if (table.phase === "break") return breakShot(table, level, random);

  let best = null;
  let spin = 0;
  if (random() < skill.blunder) {
    const touches = touchIdeas(table, seat, random);
    best = touches[Math.floor(random() * touches.length)];
  } else {
    const found = [];
    const attempt = function* (idea, top) {
      const result = R.playShot(table, shotOf(table, idea, top, 0, 0), { record: false, random });
      found.push({ idea, top, worth: worthOf(result, seat) - (idea.hard || 0) / 100 });
      yield;
    };
    const pots = pickIdeas(potIdeas(table, seat, table.inHand), skill.tries);
    yield;
    for (const idea of pots) for (const top of skill.spins) yield* attempt(idea, top);
    // Nothing that goes in and keeps the turn: look for a safe way to touch a ball.
    if (!found.some((one) => one.worth > 0)) {
      const all = touchIdeas(table, seat, random);
      const cue = cueFor(table, random);
      // Then anywhere at all: some way round usually exists.
      const wild = [];
      for (let k = 0; k < skill.tries * 4; k += 1) {
        wild.push(aimAt(table, cue, random() * P.W, random() * P.H, 250 + random() * 500));
      }
      let tried = 0;
      for (const idea of someOf(all, all.length, random).concat(wild)) {
        // Snookered: keep looking until something is not a foul.
        const enough = tried >= skill.tries * 2 && found.some((one) => one.worth > -500);
        if (enough || tried >= skill.tries * 6) break;
        tried += 1;
        yield* attempt(idea, 0);
      }
    }
    found.sort((a, b) => b.worth - a.worth);
    // A shot that still works when slightly off beats a lucky one.
    for (const one of found.slice(0, skill.careful)) {
      for (const turn of [skill.wobble * 2, -skill.wobble * 2]) {
        const result = R.playShot(table, shotOf(table, one.idea, one.top, turn, 0), { record: false, random });
        one.safe = (one.safe === undefined ? one.worth : one.safe) + worthOf(result, seat);
        yield;
      }
    }
    const short = skill.careful ? found.slice(0, skill.careful).sort((a, b) => b.safe - a.safe) : found;
    if (short.length) {
      best = short[0].idea;
      spin = short[0].top;
    }
  }
  if (!best) best = aimAt(table, cueFor(table, random), P.W / 2, P.H / 2, 500);
  const off = () => (random() + random() + random() - 1.5) / 1.5; // around 0, seldom beyond 1
  return shotOf(table, best, spin, off() * skill.wobble, off() * skill.powerWobble);
}

/** The computer's move at once (tests). `table` is a match or the view of one. */
const chooseMove = (table, level, random = Math.random) => {
  const thinking = thinkOf(table, level, random);
  for (;;) {
    const step = thinking.next();
    if (step.done) return step.value;
  }
};

/**
 * The computer's move, worked out in slices of `sliceMs`. Returns
 * { promise, cancel }; a cancelled one answers null.
 */
const thinkAhead = (table, level, options) => {
  const random = (options && options.random) || Math.random;
  const sliceMs = (options && options.sliceMs) || 7;
  const now = (options && options.now) || (() => Date.now());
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
          const step = thinking.next();
          if (step.done) {
            resolve(step.value);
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

module.exports = { LEVELS, potIdeas, chooseMove, thinkAhead };
