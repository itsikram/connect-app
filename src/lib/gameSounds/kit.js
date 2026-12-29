// What the sounds of Carrom and 8 Ball Pool are made of. Nothing is recorded:
// a sound is worked out from what makes it in a real room. Two hard things push
// each other away for a fraction of a millisecond (the harder, the shorter and
// so the brighter), what they are made of rings for a moment, and the room
// answers.
//
// Used by ./carrom.js and ./pool.js. Identical copies:
//   web/src/utils/gameSounds/   the website plays the recipes directly
//   expo-connect-app/src/lib/gameSounds/   the app writes them as WAV files
// CommonJS, without object spread and array unpacking: the website's build
// would lose the exports.
// eslint-disable-next-line strict -- this file also runs in Node
"use strict";

const TAU = Math.PI * 2;

/** Seeded random numbers, so a sound is the same every time. */
const createRng = (name) => {
  let seed = 2166136261;
  for (let i = 0; i < name.length; i += 1) seed = Math.imul(seed ^ name.charCodeAt(i), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** The tools a recipe works with, all writing into `out`. Times in seconds. */
const createTools = (out, sr, rng) => {
  /**
   * A tone that starts at once and dies away; `bend` is where its pitch starts
   * (1: no bend). The sine is turned on step by step instead of asked for each
   * time: a phone makes a long sound many times faster that way.
   */
  const tone = (at, hz, gain, decay, attack, bend) => {
    const from = Math.floor(at * sr);
    const length = Math.min(out.length - from, Math.ceil(decay * 7.5 * sr));
    const rise = Math.max(1, (attack || 0.0008) * sr);
    const fade = Math.exp(-1 / (decay * sr));
    const settle = Math.exp(-1 / (decay * 0.4 * sr));
    const step = (TAU * hz) / sr;
    let off = (bend || 1) - 1;
    let level = gain;
    let sin = 0;
    let cos = 1;
    let turnSin = Math.sin(step);
    let turnCos = Math.cos(step);
    for (let i = 0; i < length; i += 1) {
      out[from + i] += sin * level * (i < rise ? i / rise : 1);
      if (off > 0.0005) {
        turnSin = Math.sin(step * (1 + off));
        turnCos = Math.cos(step * (1 + off));
        off *= settle;
      }
      const next = sin * turnCos + cos * turnSin;
      cos = cos * turnCos - sin * turnSin;
      sin = next;
      level *= fade;
    }
  };

  /** Noise between `low` and `high` Hz that swells for `attack` and then dies away. */
  const noise = (at, gain, decay, attack, low, high) => {
    const from = Math.floor(at * sr);
    const length = Math.min(out.length - from, Math.ceil((attack + decay * 6) * sr));
    const soften = 1 - Math.exp((-TAU * high) / sr);
    const drop = 1 - Math.exp((-TAU * low) / sr);
    const rise = Math.max(1, attack * sr);
    const fade = Math.exp(-1 / (decay * sr));
    let level = gain;
    let one = 0;
    let two = 0;
    let slow = 0;
    for (let i = 0; i < length; i += 1) {
      one += (rng() * 2 - 1 - one) * soften;
      two += (one - two) * soften; // twice, so it is soft and not hissing
      slow += (two - slow) * drop;
      if (i < rise) out[from + i] += (two - slow) * gain * (i / rise);
      else {
        out[from + i] += (two - slow) * level;
        level *= fade;
      }
    }
  };

  /** The push itself: one swing out and back that lasts `ms` milliseconds. */
  const push = (at, ms, gain) => {
    const from = at * sr;
    const length = (ms / 1000) * sr;
    const first = Math.ceil(from);
    for (let i = first; i < Math.min(out.length, from + length); i += 1) {
      const part = (i - from) / length;
      out[i] += Math.sin(TAU * part) * Math.sin(Math.PI * part) * gain;
    }
  };

  /**
   * What something is made of, ringing: parts are [Hz, how loud, seconds to
   * fade]. `hard` 0..1 lets the high parts through, `pitch` is its size.
   */
  const ring = (at, parts, gain, pitch, hard) => {
    const reach = 1700 + 7600 * hard;
    for (let i = 0; i < parts.length; i += 1) {
      const hz = parts[i][0] * pitch * (1 + (rng() - 0.5) * 0.024);
      tone(at, hz, parts[i][1] * gain * Math.exp(-hz / reach) * 1.6, parts[i][2], 0.00025);
    }
  };

  /** A tuned bar of wood with a soft mallet: warm, and never sharp. */
  const mallet = (at, hz, gain, decay) => {
    tone(at, hz, gain, decay, 0.0022);
    tone(at, hz * 1.0035, gain * 0.32, decay * 0.9, 0.0022); // two that beat a little
    tone(at, hz * 3.98, gain * 0.2, decay * 0.22, 0.0012);
    tone(at, hz * 9.1, gain * 0.045, decay * 0.07, 0.0008);
    noise(at, gain * 0.5, 0.0035, 0.0006, 300, 2600);
  };

  /** A small bright bell, for the shine on top. */
  const chime = (at, hz, gain, decay) => {
    tone(at, hz, gain, decay, 0.0015);
    tone(at, hz * 2.003, gain * 0.36, decay * 0.62, 0.0012);
    tone(at, hz * 3.011, gain * 0.16, decay * 0.4, 0.001);
    tone(at, hz * 5.43, gain * 0.06, decay * 0.2, 0.0008);
  };

  /** Strings or horns far away: a chord that swells and lets go. */
  const swell = (at, hz, gain, attack, hold, release) => {
    const from = Math.floor(at * sr);
    const length = Math.min(out.length - from, Math.ceil((attack + hold + release) * sr));
    const voices = [0.9962, 1, 1.0041];
    for (let v = 0; v < voices.length; v += 1) {
      const start = rng() * TAU;
      const step = (TAU * hz * voices[v]) / sr;
      const turnSin = Math.sin(step);
      const turnCos = Math.cos(step);
      let sin = Math.sin(start);
      let cos = Math.cos(start);
      for (let i = 0; i < length; i += 1) {
        const t = i / sr;
        const left = 1 - (t - attack - hold) / release;
        const shape = t < attack ? (t / attack) * (2 - t / attack) : t < attack + hold ? 1 : left * left;
        const sin2 = 2 * sin * cos;
        const cos2 = 2 * cos * cos - 1;
        // A few overtones that open up with the loudness, as brass does.
        out[from + i] += (gain / 3) * shape * (sin + shape * (0.42 * sin2 + shape * (0.2 * (sin2 * cos + cos2 * sin) + 0.18 * sin2 * cos2)));
        const next = sin * turnCos + cos * turnSin;
        cos = cos * turnCos - sin * turnSin;
        sin = next;
      }
    }
  };

  /** People clapping: `many` hands for `seconds`, starting together and thinning out. */
  const applause = (at, seconds, many, gain) => {
    for (let person = 0; person < many; person += 1) {
      const pace = 0.17 + rng() * 0.11;
      const pitch = 850 + rng() * 1100;
      const near = 0.35 + rng() * 0.65;
      const stops = seconds * (0.5 + rng() * 0.5);
      for (let t = rng() * 0.32; t < stops; t += pace * (0.92 + rng() * 0.16)) {
        const loud = gain * near * Math.min(1, (t + 0.08) / 0.3) * Math.pow(1 - t / (seconds * 1.04), 1.3);
        noise(at + t, loud * 1.5, 0.007, 0.0008, pitch * 0.62, pitch * 1.9);
        noise(at + t + 0.004 + rng() * 0.004, loud * 0.6, 0.012, 0.001, pitch * 0.5, pitch * 1.3);
      }
    }
  };

  return { rng, tone, noise, push, ring, mallet, chime, swell, applause };
};

// How far away the walls are: [first echoes in ms], [longer ways round in ms].
const EARLY = [
  [7.1, 0.5],
  [11.9, 0.38],
  [17.3, 0.3],
  [23.6, 0.2],
];
const ROUND = [29.7, 34.1, 38.9, 43.3];
const SMEAR = [5.1, 1.7];

/**
 * The room: `wet` how much of it is heard, `seconds` how long it goes on,
 * `soft` 0..1 how much curtains and cloth take off the top.
 */
const addRoom = (dry, sr, wet, seconds, soft) => {
  const out = Float32Array.from(dry);
  if (!wet) return out;
  const tail = new Float32Array(dry.length);
  for (let k = 0; k < ROUND.length; k += 1) {
    const size = Math.round((ROUND[k] * sr) / 1000);
    const line = new Float32Array(size);
    const keep = Math.pow(0.001, size / sr / seconds);
    let dull = 0;
    let at = 0;
    for (let i = 0; i < dry.length; i += 1) {
      const back = line[at];
      dull += (back - dull) * (1 - soft);
      line[at] = dry[i] + dull * keep;
      tail[i] += back * 0.25;
      at = at + 1 === size ? 0 : at + 1;
    }
  }
  for (let k = 0; k < SMEAR.length; k += 1) {
    const size = Math.round((SMEAR[k] * sr) / 1000);
    const line = new Float32Array(size);
    let at = 0;
    for (let i = 0; i < tail.length; i += 1) {
      const back = line[at];
      const into = tail[i] + back * 0.6;
      line[at] = into;
      tail[i] = back - into * 0.6;
      at = at + 1 === size ? 0 : at + 1;
    }
  }
  for (let i = 0; i < out.length; i += 1) out[i] += tail[i] * wet;
  for (let e = 0; e < EARLY.length; e += 1) {
    const shift = Math.floor((EARLY[e][0] * sr) / 1000);
    let dull = 0;
    for (let i = shift; i < out.length; i += 1) {
      dull += (dry[i - shift] - dull) * (1 - soft * 0.8);
      out[i] += dull * EARLY[e][1] * wet;
    }
  }
  return out;
};

/** Brings it to its loudness and lets it start and end at rest. */
const finish = (out, sr, peak) => {
  // Thuds push to one side; without that part they rest in the middle.
  const settle = 1 - Math.exp((-TAU * 28) / sr);
  const fade = Math.floor(Math.min(0.03, (out.length / sr) * 0.25) * sr);
  const into = Math.max(1, Math.floor(0.0002 * sr));
  let middle = 0;
  let loudest = 0;
  for (let i = 0; i < out.length; i += 1) {
    middle += (out[i] - middle) * settle;
    const left = (out.length - 1 - i) / fade;
    out[i] = (out[i] - middle) * Math.min(1, i / into) * (left < 1 ? left * left * (3 - 2 * left) : 1);
    loudest = Math.max(loudest, Math.abs(out[i]));
  }
  const scale = loudest > 0 ? peak / loudest : 0;
  for (let i = 0; i < out.length; i += 1) out[i] *= scale;
  return out;
};

/**
 * One sound as samples between -1 and 1. A recipe is
 *   { seconds, peak, make(tools), room: [wet, seconds, soft] }
 */
const render = (recipe, name, sampleRate) => {
  const sr = sampleRate || 44100;
  const dry = new Float32Array(Math.ceil(recipe.seconds * sr));
  recipe.make(createTools(dry, sr, createRng(name)));
  return finish(addRoom(dry, sr, recipe.room[0], recipe.room[1], recipe.room[2]), sr, recipe.peak);
};

module.exports = { render };
