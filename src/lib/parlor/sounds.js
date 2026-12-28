// The sounds of Chor Police, Call Break and 8 Ball Pool, made from nothing but
// numbers: paper and cards, wooden rails, hard balls and soft bells. The website
// renders them when it needs them; the app can write them as WAV files from the
// same recipes (files per game: <key>_<name>.wav).
//
// Identical copy: expo-connect-app/src/lib/parlor/sounds.js. No object spread
// and no array unpacking (the website's build would lose the exports).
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

/** A tone that starts at once and dies away. */
const tone = (out, sr, at, hz, gain, decay, attack) => {
  const from = Math.floor(at * sr);
  const length = Math.min(out.length - from, Math.ceil(decay * 7 * sr));
  const rise = attack || 0.0015;
  for (let i = 0; i < length; i += 1) {
    const t = i / sr;
    out[from + i] += Math.sin(TAU * hz * t) * gain * Math.min(1, t / rise) * Math.exp(-t / decay);
  }
};

/** Noise that dies away; `low` and `high` keep what lies between them, in Hz. */
const noise = (out, sr, rng, at, gain, decay, attack, low, high) => {
  const from = Math.floor(at * sr);
  const length = Math.min(out.length - from, Math.ceil(decay * 7 * sr));
  const soften = 1 - Math.exp((-TAU * high) / sr);
  const drop = 1 - Math.exp((-TAU * low) / sr);
  let smooth = 0;
  let slow = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / sr;
    smooth += (rng() * 2 - 1 - smooth) * soften;
    slow += (smooth - slow) * drop;
    out[from + i] += (smooth - slow) * gain * Math.min(1, t / attack) * Math.exp(-t / decay);
  }
};

/** A soft bell or mallet tone. */
const bell = (out, sr, at, hz, gain, decay) => {
  tone(out, sr, at, hz, gain, decay, 0.004);
  tone(out, sr, at, hz * 2.002, gain * 0.22, decay * 0.5, 0.003);
  tone(out, sr, at, hz * 3.94, gain * 0.1, decay * 0.18, 0.002);
};

/** A card sliding off the pack. */
const slide = (out, sr, rng, at, gain) => {
  noise(out, sr, rng, at, gain, 0.022, 0.016, 1600, 6500);
  noise(out, sr, rng, at + 0.045, gain * 0.8, 0.004, 0.0006, 900, 4200);
};

/** A card laid on the table. */
const slap = (out, sr, rng, at, gain) => {
  noise(out, sr, rng, at, gain, 0.006, 0.0005, 500, 3800);
  tone(out, sr, at, 196, gain * 0.34, 0.018, 0.001);
  tone(out, sr, at, 410, gain * 0.16, 0.01, 0.001);
};

/** Hard things meeting: a click and what rings. */
const knock = (out, sr, rng, at, pitch, gain) => {
  tone(out, sr, at, 1520 * pitch, 0.3 * gain, 0.008, 0.0004);
  tone(out, sr, at, 2680 * pitch, 0.42 * gain, 0.006, 0.0004);
  tone(out, sr, at, 4250 * pitch, 0.22 * gain, 0.004, 0.0004);
  noise(out, sr, rng, at, gain * 0.6, 0.0012, 0.0003, 400, 8000);
};

/** Cloth over rubber over wood. */
const rail = (out, sr, rng, at, pitch, gain) => {
  tone(out, sr, at, 196 * pitch, 0.5 * gain, 0.018, 0.001);
  tone(out, sr, at, 371 * pitch, 0.42 * gain, 0.014, 0.001);
  tone(out, sr, at, 690 * pitch, 0.2 * gain, 0.008, 0.0008);
  noise(out, sr, rng, at, gain * 0.3, 0.003, 0.0004, 200, 1800);
};

const C4 = 261.63;
const G4 = 392;
const A4 = 440;
const C5 = 523.25;
const E5 = 659.25;
const G5 = 783.99;
const A5 = 880;
const C6 = 1046.5;
const E6 = 1318.5;
const G6 = 1568;

// name: [length in seconds, recipe]
const RECIPES = {
  deal: [
    0.5,
    (out, sr, rng) => {
      for (let i = 0; i < 5; i += 1) slide(out, sr, rng, i * 0.072, 0.75 - i * 0.04);
    },
  ],
  card: [0.14, (out, sr, rng) => slap(out, sr, rng, 0.004, 0.9)],
  // The four cards of a trick are swept together and put aside.
  trick: [
    0.46,
    (out, sr, rng) => {
      noise(out, sr, rng, 0, 0.7, 0.05, 0.05, 1200, 5200);
      slap(out, sr, rng, 0.13, 0.5);
      slap(out, sr, rng, 0.17, 0.42);
      slap(out, sr, rng, 0.2, 0.34);
    },
  ],
  bid: [
    0.3,
    (out, sr) => {
      bell(out, sr, 0, G5, 0.22, 0.06);
      bell(out, sr, 0.06, C6, 0.2, 0.08);
    },
  ],
  // A chit is unfolded.
  reveal: [
    0.75,
    (out, sr, rng) => {
      for (let i = 0; i < 6; i += 1) noise(out, sr, rng, i * 0.028 + rng() * 0.012, 0.55, 0.007, 0.002, 1500, 7000);
      bell(out, sr, 0.2, E5, 0.2, 0.14);
      bell(out, sr, 0.29, A5, 0.2, 0.18);
    },
  ],
  right: [
    1,
    (out, sr) => {
      [C5, E5, G5, C6].forEach((hz, i) => bell(out, sr, i * 0.075, hz, 0.24, 0.16));
      bell(out, sr, 0.34, E6, 0.1, 0.2);
    },
  ],
  wrong: [
    0.75,
    (out, sr, rng) => {
      tone(out, sr, 0, 233, 0.4, 0.09, 0.008);
      tone(out, sr, 0, 349, 0.14, 0.07, 0.008);
      tone(out, sr, 0.19, 175, 0.45, 0.16, 0.008);
      tone(out, sr, 0.19, 262, 0.15, 0.12, 0.008);
      noise(out, sr, rng, 0.19, 0.2, 0.02, 0.004, 100, 700);
    },
  ],
  turn: [
    0.28,
    (out, sr) => {
      bell(out, sr, 0, A5, 0.18, 0.05);
      bell(out, sr, 0.07, E6, 0.14, 0.06);
    },
  ],
  start: [
    0.95,
    (out, sr, rng) => {
      for (let i = 0; i < 3; i += 1) slide(out, sr, rng, i * 0.055, 0.4 - i * 0.07);
      bell(out, sr, 0.17, G4, 0.2, 0.22);
      bell(out, sr, 0.25, C5, 0.24, 0.28);
    },
  ],
  win: [
    1.9,
    (out, sr) => {
      [C5, E5, G5, C6].forEach((hz, i) => bell(out, sr, i * 0.11, hz, 0.22, 0.22));
      [C4, G4, C5, E5, G5].forEach((hz) => bell(out, sr, 0.5, hz, 0.15, 0.42));
      bell(out, sr, 0.62, G6, 0.08, 0.3);
    },
  ],
  lose: [
    1.4,
    (out, sr) => {
      bell(out, sr, 0, A4, 0.26, 0.24);
      bell(out, sr, 0.2, 349.23, 0.26, 0.24);
      bell(out, sr, 0.4, 293.66, 0.26, 0.24);
      bell(out, sr, 0.62, 220, 0.28, 0.34);
    },
  ],
  click: [0.07, (out, sr, rng) => rail(out, sr, rng, 0, 2.3, 0.5)],
  error: [
    0.3,
    (out, sr) => {
      tone(out, sr, 0, 150, 0.45, 0.035);
      tone(out, sr, 0, 300, 0.24, 0.03);
      tone(out, sr, 0.09, 128, 0.45, 0.045);
      tone(out, sr, 0.09, 256, 0.24, 0.035);
    },
  ],
  // The cue's tip on the white ball.
  cue: [
    0.16,
    (out, sr, rng) => {
      noise(out, sr, rng, 0, 0.8, 0.003, 0.0004, 600, 3400);
      tone(out, sr, 0, 265, 0.4, 0.022, 0.001);
      tone(out, sr, 0, 590, 0.34, 0.015, 0.0008);
      knock(out, sr, rng, 0.001, 0.8, 0.5);
    },
  ],
  hit: [0.06, (out, sr, rng) => knock(out, sr, rng, 0, 1, 0.85)],
  wall: [0.1, (out, sr, rng) => rail(out, sr, rng, 0, 0.92, 0.75)],
  pocket: [
    0.4,
    (out, sr, rng) => {
      rail(out, sr, rng, 0, 1.2, 0.6);
      noise(out, sr, rng, 0.02, 0.9, 0.04, 0.018, 120, 900);
      tone(out, sr, 0.05, 140, 0.4, 0.04, 0.006);
      knock(out, sr, rng, 0.13, 0.62, 0.34);
      knock(out, sr, rng, 0.19, 0.55, 0.18);
    },
  ],
  foul: [
    0.42,
    (out, sr, rng) => {
      tone(out, sr, 0, 128, 0.36, 0.045, 0.005);
      tone(out, sr, 0, 258, 0.34, 0.04, 0.004);
      tone(out, sr, 0.14, 142, 0.34, 0.045, 0.005);
      noise(out, sr, rng, 0.14, 0.3, 0.012, 0.003, 100, 600);
    },
  ],
};

const SHARED = ["turn", "start", "win", "lose", "click", "error"];
const CARD_SOUNDS = ["deal", "card", "trick", "bid", "reveal", "right", "wrong"].concat(SHARED);

/** The sounds each game plays. */
const GAME_SOUNDS = {
  police: CARD_SOUNDS,
  callbreak: CARD_SOUNDS,
  pool: ["cue", "hit", "wall", "pocket", "foul"].concat(SHARED),
};

const SOUND_NAMES = Object.keys(RECIPES);

/** One sound as samples between -1 and 1. */
const renderSound = (name, sampleRate) => {
  const sr = sampleRate || 44100;
  const found = RECIPES[name] || RECIPES.click;
  const dry = new Float32Array(Math.ceil(found[0] * sr));
  found[1](dry, sr, createRng(name));
  // A small room: two quiet, duller echoes.
  const out = Float32Array.from(dry);
  const echoes = [0.013, 0.029];
  const levels = [0.14, 0.07];
  for (let e = 0; e < echoes.length; e += 1) {
    const shift = Math.floor(echoes[e] * sr);
    let low = 0;
    for (let i = shift; i < out.length; i += 1) {
      low += (dry[i - shift] - low) * 0.35;
      out[i] += low * levels[e];
    }
  }
  let peak = 0;
  for (let i = 0; i < out.length; i += 1) peak = Math.max(peak, Math.abs(out[i]));
  const fade = Math.floor(0.012 * sr);
  const scale = peak > 0.92 ? 0.92 / peak : 1;
  for (let i = 0; i < out.length; i += 1) out[i] *= scale * Math.min(1, (out.length - 1 - i) / fade);
  return out;
};

module.exports = { renderSound, SOUND_NAMES, GAME_SOUNDS };
