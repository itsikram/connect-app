// The chess sounds, made from nothing but numbers: wooden pieces on a wooden
// board and a few soft bells. The website renders them when it needs them; the
// app has them as WAV files made from the same recipes. Keep the two copies of
// this file identical:
//   web/src/pages/chess/lib/sounds.js
//   expo-connect-app/scripts/chess-sounds.mjs (used by generate-chess-sounds.mjs)

const TAU = Math.PI * 2;

/** Seeded random numbers, so a sound is the same every time. */
const createRng = (name) => {
  let seed = 2166136261;
  for (const char of name) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** A tone that is struck and dies away. */
const strike = (out, sr, { at = 0, hz, gain, decay, attack = 0.0015 }) => {
  const from = Math.floor(at * sr);
  const length = Math.min(out.length - from, Math.ceil(decay * 7 * sr));
  for (let i = 0; i < length; i += 1) {
    const t = i / sr;
    const rise = t < attack ? t / attack : 1;
    out[from + i] += Math.sin(TAU * hz * t) * gain * rise * Math.exp(-t / decay);
  }
};

/** A wooden piece set down: a dull click and the board answering. */
const knock = (out, sr, rng, { at = 0, pitch = 1, gain = 1, hard = 0.5 }) => {
  const modes = [
    [262, 0.6, 0.05],
    [611, 0.42, 0.032],
    [1030, 0.26 + hard * 0.2, 0.02],
    [1720, 0.1 + hard * 0.2, 0.011],
    [2840, hard * 0.16, 0.006],
  ];
  modes.forEach(([hz, level, decay]) =>
    strike(out, sr, { at, hz: hz * pitch * (1 + (rng() - 0.5) * 0.02), gain: level * gain * 0.62, decay, attack: 0.0008 }),
  );
  const from = Math.floor(at * sr);
  const length = Math.floor(0.018 * sr);
  let low = 0;
  for (let i = 0; i < length && from + i < out.length; i += 1) {
    low += (rng() * 2 - 1 - low) * (0.18 + hard * 0.3);
    out[from + i] += low * gain * 0.55 * Math.exp((-i / sr) * 320);
  }
};

/** A soft bell or mallet tone. */
const bell = (out, sr, { at = 0, hz, gain = 0.3, decay = 0.35 }) => {
  strike(out, sr, { at, hz, gain, decay, attack: 0.004 });
  strike(out, sr, { at, hz: hz * 2.002, gain: gain * 0.22, decay: decay * 0.5, attack: 0.003 });
  strike(out, sr, { at, hz: hz * 3.94, gain: gain * 0.1, decay: decay * 0.18, attack: 0.002 });
};

const C4 = 261.63;
const G4 = 392;
const A4 = 440;
const C5 = 523.25;
const D5 = 587.33;
const E5 = 659.25;
const G5 = 783.99;
const A5 = 880;
const C6 = 1046.5;
const E6 = 1318.5;
const G6 = 1568;

// name: [length in seconds, recipe]
const RECIPES = {
  move: [0.26, (out, sr, rng) => knock(out, sr, rng, { gain: 0.9, hard: 0.45 })],
  capture: [
    0.36,
    (out, sr, rng) => {
      knock(out, sr, rng, { pitch: 1.24, gain: 0.8, hard: 0.95 });
      knock(out, sr, rng, { at: 0.052, pitch: 0.78, gain: 1.05, hard: 0.7 });
      strike(out, sr, { at: 0.052, hz: 96, gain: 0.34, decay: 0.06 });
    },
  ],
  castle: [
    0.42,
    (out, sr, rng) => {
      knock(out, sr, rng, { gain: 0.85, hard: 0.4 });
      knock(out, sr, rng, { at: 0.13, pitch: 0.86, gain: 0.95, hard: 0.5 });
    },
  ],
  check: [
    0.62,
    (out, sr) => {
      bell(out, sr, { hz: A5, gain: 0.26, decay: 0.12 });
      bell(out, sr, { at: 0.085, hz: E6, gain: 0.26, decay: 0.16 });
    },
  ],
  promote: [
    1.0,
    (out, sr, rng) => {
      knock(out, sr, rng, { gain: 0.8 });
      [C5, E5, G5, C6].forEach((hz, i) => bell(out, sr, { at: 0.05 + i * 0.075, hz, gain: 0.24, decay: i === 3 ? 0.28 : 0.16 }));
    },
  ],
  start: [
    0.95,
    (out, sr, rng) => {
      knock(out, sr, rng, { gain: 0.7, hard: 0.3 });
      knock(out, sr, rng, { at: 0.09, pitch: 1.1, gain: 0.6, hard: 0.3 });
      bell(out, sr, { at: 0.17, hz: G4, gain: 0.2, decay: 0.22 });
      bell(out, sr, { at: 0.25, hz: C5, gain: 0.24, decay: 0.28 });
    },
  ],
  undo: [
    0.34,
    (out, sr, rng) => {
      knock(out, sr, rng, { pitch: 0.92, gain: 0.45, hard: 0.15 });
      knock(out, sr, rng, { at: 0.1, pitch: 0.8, gain: 0.6, hard: 0.2 });
    },
  ],
  offer: [
    0.7,
    (out, sr) => {
      bell(out, sr, { hz: E5, gain: 0.24, decay: 0.15 });
      bell(out, sr, { at: 0.12, hz: A5, gain: 0.24, decay: 0.2 });
    },
  ],
  win: [
    1.9,
    (out, sr) => {
      [C5, E5, G5, C6].forEach((hz, i) => bell(out, sr, { at: i * 0.11, hz, gain: 0.22, decay: 0.22 }));
      [C4, G4, C5, E5, G5].forEach((hz) => bell(out, sr, { at: 0.5, hz, gain: 0.15, decay: 0.42 }));
      bell(out, sr, { at: 0.62, hz: G6, gain: 0.08, decay: 0.3 });
    },
  ],
  lose: [
    1.4,
    (out, sr) => {
      [
        [0, A4],
        [0.2, 349.23],
        [0.4, 293.66],
      ].forEach(([at, hz]) => bell(out, sr, { at, hz, gain: 0.26, decay: 0.24 }));
      bell(out, sr, { at: 0.62, hz: 220, gain: 0.28, decay: 0.34 });
    },
  ],
  draw: [
    1.1,
    (out, sr) => {
      bell(out, sr, { hz: C5, gain: 0.22, decay: 0.2 });
      bell(out, sr, { at: 0.16, hz: D5, gain: 0.22, decay: 0.2 });
      bell(out, sr, { at: 0.32, hz: C5, gain: 0.24, decay: 0.32 });
    },
  ],
  error: [
    0.3,
    (out, sr) => {
      strike(out, sr, { hz: 150, gain: 0.5, decay: 0.035 });
      strike(out, sr, { at: 0.09, hz: 128, gain: 0.5, decay: 0.045 });
    },
  ],
  click: [0.08, (out, sr, rng) => knock(out, sr, rng, { pitch: 2.1, gain: 0.35, hard: 0.2 })],
};

export const SOUND_NAMES = Object.keys(RECIPES);

/** One sound as samples between -1 and 1. */
export const renderSound = (name, sampleRate = 44100) => {
  const [seconds, recipe] = RECIPES[name] || RECIPES.click;
  const dry = new Float32Array(Math.ceil(seconds * sampleRate));
  recipe(dry, sampleRate, createRng(name));
  // A small room: three quiet, duller echoes.
  const out = Float32Array.from(dry);
  [
    [0.011, 0.16],
    [0.019, 0.11],
    [0.031, 0.07],
  ].forEach(([delay, level]) => {
    const shift = Math.floor(delay * sampleRate);
    let low = 0;
    for (let i = shift; i < out.length; i += 1) {
      low += (dry[i - shift] - low) * 0.35;
      out[i] += low * level;
    }
  });
  let peak = 0;
  for (let i = 0; i < out.length; i += 1) peak = Math.max(peak, Math.abs(out[i]));
  const fade = Math.floor(0.012 * sampleRate);
  const scale = peak > 0.92 ? 0.92 / peak : 1;
  for (let i = 0; i < out.length; i += 1) out[i] *= scale * Math.min(1, (out.length - i) / fade);
  return out;
};
