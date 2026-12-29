// Which sound a moment on the Carrom board or the pool table makes, and how
// loud it is: a soft touch, a firm one and a hard one are recordings of their
// own, not one that is turned up. The recordings are in ./carrom.js and ./pool.js.
//
// No object spread and no array unpacking in here, see ./kit.js.
// eslint-disable-next-line strict -- this file also runs in Node
"use strict";

// Speeds in board units per second, as the physics of each game has them.
const GAMES = {
  carrom: { strike: "strike", loudAt: 2600, soft: 600, hard: 1700, burst: 900 },
  pool: { strike: "cue", loudAt: 4600, soft: 900, hard: 3000, burst: 1500 },
};
const HARD_SHOT = 620; // of 1000
const BURST = 8; // so many touches at the same moment: a whole rack breaks up

/** Sounds that come close together have more than one recording; they take turns. */
const VOICES = { hit: ["hit2", "hit3"], wall: ["wall2"], pocket: ["pocket2"] };

/** The finger or the cue, for a shot of `power` 1..1000: [name, volume]. */
const shotSound = (game, power) => {
  const name = GAMES[game].strike;
  return power >= HARD_SHOT ? [`${name}_hard`, Math.min(1, 0.55 + (0.45 * power) / 1000)] : [name, 0.4 + (0.6 * power) / HARD_SHOT];
};

/** A touch or a fall: { type: 'hit' | 'wall' | 'pocket', speed, count } -> [name, volume]. */
const touchSound = (game, event) => {
  const at = GAMES[game];
  const speed = event.speed || 0;
  if (event.type === "pocket") return ["pocket", Math.min(1, 0.74 + speed / 6000)];
  const volume = Math.min(1, 0.16 + speed / at.loudAt);
  if (event.type !== "hit") return [event.type, volume];
  if (event.count >= BURST && speed >= at.burst) return ["break", volume];
  return [speed < at.soft ? "hit_soft" : speed >= at.hard ? "hit_hard" : "hit", volume];
};

/**
 * What is worth hearing of a shot: of touches within `gap` ms only the loudest,
 * with `count` saying how many there were, and none slower than `quiet`.
 */
const worthHearing = (events, quiet, gap, most) => {
  const heard = [];
  events.forEach((event) => {
    const falls = event.type === "pocket";
    if (event.type === "cue" || (!falls && event.speed < quiet)) return;
    const last = heard[heard.length - 1];
    if (!falls && last && last.type !== "pocket" && event.t - last.t < gap) {
      const count = last.count + 1;
      if (event.speed > last.speed) heard[heard.length - 1] = Object.assign({}, event, { t: last.t, count });
      else last.count = count;
      return;
    }
    heard.push(Object.assign({}, event, { count: 1 }));
  });
  if (heard.length <= most) return heard;
  const least = heard
    .filter((event) => event.type !== "pocket")
    .map((event) => event.speed)
    .sort((a, b) => b - a)[most - 1];
  return heard.filter((event) => event.type === "pocket" || event.speed >= least);
};

module.exports = { VOICES, shotSound, touchSound, worthHearing };
