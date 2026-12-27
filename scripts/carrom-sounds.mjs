// The carrom sounds, made from nothing but numbers: hard round pieces, a wooden
// board with nets in its corners, and the soft bells chess has too. The website
// renders them when it needs them; the app has them as WAV files made from the
// same recipes. Keep the two copies of this file identical:
//   web/src/pages/carrom/lib/sounds.js
//   expo-connect-app/scripts/carrom-sounds.mjs (used by generate-carrom-sounds.mjs)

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

/** A tone that starts at once and dies away. */
const tone = (out, sr, { at = 0, hz, gain, decay, attack = 0.0015 }) => {
  const from = Math.floor(at * sr);
  const length = Math.min(out.length - from, Math.ceil(decay * 7 * sr));
  for (let i = 0; i < length; i += 1) {
    const t = i / sr;
    const rise = t < attack ? t / attack : 1;
    out[from + i] += Math.sin(TAU * hz * t) * gain * rise * Math.exp(-t / decay);
  }
};

/**
 * Noise that dies away: the touch itself, a rub, the rustle of a net.
 * `low` and `high` keep what lies between them, in Hz.
 */
const noise = (out, sr, rng, { at = 0, gain, decay, attack = 0.0003, low = 0, high = 8000 }) => {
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

// What rings when something is touched: [Hz, how loud, seconds it takes to fade].
const PIECE = [
  [640, 0.16, 0.01],
  [1460, 0.3, 0.009],
  [2590, 0.44, 0.0075],
  [4120, 0.3, 0.005],
  [6240, 0.14, 0.0028],
];
const RAIL = [
  [205, 0.46, 0.017],
  [388, 0.5, 0.015],
  [742, 0.34, 0.01],
  [1290, 0.16, 0.006],
  [2150, 0.06, 0.0035],
];

/** One thing touching another: a short noise, and what it is made of answering. */
const touch = (out, sr, rng, parts, { at = 0, pitch = 1, gain = 1, noisy = 0.5, high = 8000 }) => {
  parts.forEach(([hz, level, decay]) =>
    tone(out, sr, { at, hz: hz * pitch * (1 + (rng() - 0.5) * 0.02), gain: level * gain, decay, attack: 0.0004 }),
  );
  noise(out, sr, rng, { at, gain: gain * noisy, decay: 0.0011, low: 300, high });
};

/** A soft bell or mallet tone. */
const bell = (out, sr, { at = 0, hz, gain = 0.3, decay = 0.35 }) => {
  tone(out, sr, { at, hz, gain, decay, attack: 0.004 });
  tone(out, sr, { at, hz: hz * 2.002, gain: gain * 0.22, decay: decay * 0.5, attack: 0.003 });
  tone(out, sr, { at, hz: hz * 3.94, gain: gain * 0.1, decay: decay * 0.18, attack: 0.002 });
};

/** Over the edge, into the net, and against the pieces that lie there already. */
const drop = (out, sr, rng) => {
  touch(out, sr, rng, RAIL, { pitch: 1.25, gain: 0.62, noisy: 0.4, high: 2600 });
  noise(out, sr, rng, { at: 0.022, gain: 1, decay: 0.034, attack: 0.018, low: 160, high: 1100 });
  tone(out, sr, { at: 0.034, hz: 176, gain: 0.42, decay: 0.03, attack: 0.006 });
  [
    [0.082, 0.36, 0.62],
    [0.119, 0.25, 0.71],
    [0.147, 0.17, 0.58],
    [0.181, 0.11, 0.66],
  ].forEach(([at, gain, pitch]) => touch(out, sr, rng, PIECE, { at, gain, pitch, noisy: 0.3, high: 3600 }));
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
const A6 = 1760;

// name: [length in seconds, recipe, how much of the room is heard]
const RECIPES = {
  // The finger lets go of a heavy disc: a nail, a thud, and a rub over the board.
  strike: [
    0.17,
    (out, sr, rng) => {
      noise(out, sr, rng, { gain: 0.9, decay: 0.0028, low: 500, high: 2600 });
      tone(out, sr, { hz: 128, gain: 0.24, decay: 0.026, attack: 0.002 });
      tone(out, sr, { hz: 236, gain: 0.34, decay: 0.021, attack: 0.001 });
      tone(out, sr, { hz: 471, gain: 0.36, decay: 0.017, attack: 0.0008 });
      tone(out, sr, { hz: 905, gain: 0.2, decay: 0.009, attack: 0.0006 });
      noise(out, sr, rng, { at: 0.006, gain: 0.12, decay: 0.03, attack: 0.012, low: 700, high: 2400 });
    },
  ],
  // Many of these play within a second: short, and well under full volume.
  hit: [0.056, (out, sr, rng) => touch(out, sr, rng, PIECE, { gain: 0.68, noisy: 0.7 }), 0.5],
  wall: [0.095, (out, sr, rng) => touch(out, sr, rng, RAIL, { gain: 0.7, noisy: 0.6, high: 1800 }), 0.5],
  pocket: [0.26, drop],
  queen: [
    0.95,
    (out, sr, rng) => {
      drop(out, sr, rng);
      bell(out, sr, { at: 0.17, hz: E6, gain: 0.2, decay: 0.14 });
      bell(out, sr, { at: 0.265, hz: A6, gain: 0.18, decay: 0.2 });
    },
  ],
  foul: [
    0.42,
    (out, sr, rng) => {
      [
        [0, 1, 0.9],
        [0.14, 0.84, 1],
      ].forEach(([at, pitch, gain]) => {
        tone(out, sr, { at, hz: 142 * pitch, gain: gain * 0.38, decay: 0.045, attack: 0.005 });
        tone(out, sr, { at, hz: 287 * pitch, gain: gain * 0.36, decay: 0.04, attack: 0.004 });
        tone(out, sr, { at, hz: 431 * pitch, gain: gain * 0.24, decay: 0.03, attack: 0.004 });
        noise(out, sr, rng, { at, gain: gain * 0.3, decay: 0.012, attack: 0.003, low: 100, high: 600 });
      });
    },
  ],
  turn: [0.09, (out, sr, rng) => touch(out, sr, rng, RAIL, { pitch: 2.3, gain: 0.13, noisy: 0.2, high: 2400 })],
  start: [
    0.95,
    (out, sr, rng) => {
      [0, 0.055, 0.1].forEach((at, i) => touch(out, sr, rng, PIECE, { at, pitch: 0.7 + i * 0.05, gain: 0.3 - i * 0.05, noisy: 0.4, high: 4000 }));
      bell(out, sr, { at: 0.17, hz: G4, gain: 0.2, decay: 0.22 });
      bell(out, sr, { at: 0.25, hz: C5, gain: 0.24, decay: 0.28 });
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
  offer: [
    0.7,
    (out, sr) => {
      bell(out, sr, { hz: E5, gain: 0.24, decay: 0.15 });
      bell(out, sr, { at: 0.12, hz: A5, gain: 0.24, decay: 0.2 });
    },
  ],
  click: [0.07, (out, sr, rng) => touch(out, sr, rng, RAIL, { pitch: 2, gain: 0.4, noisy: 0.25, high: 3000 })],
  error: [
    0.3,
    (out, sr) => {
      tone(out, sr, { hz: 150, gain: 0.45, decay: 0.035 });
      tone(out, sr, { hz: 300, gain: 0.24, decay: 0.03 });
      tone(out, sr, { at: 0.09, hz: 128, gain: 0.45, decay: 0.045 });
      tone(out, sr, { at: 0.09, hz: 256, gain: 0.24, decay: 0.035 });
    },
  ],
};

export const SOUND_NAMES = Object.keys(RECIPES);

/** One sound as samples between -1 and 1. */
export const renderSound = (name, sampleRate = 44100) => {
  const [seconds, recipe, room = 1] = RECIPES[name] || RECIPES.click;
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
      out[i] += low * level * room;
    }
  });
  // Short thuds push to one side; without that part they start and end at rest.
  const settle = 1 - Math.exp((-TAU * 30) / sampleRate);
  let middle = 0;
  let peak = 0;
  for (let i = 0; i < out.length; i += 1) {
    middle += (out[i] - middle) * settle;
    out[i] -= middle;
    peak = Math.max(peak, Math.abs(out[i]));
  }
  const fade = Math.floor(0.012 * sampleRate);
  const scale = peak > 0.92 ? 0.92 / peak : 1;
  for (let i = 0; i < out.length; i += 1) out[i] *= scale * Math.min(1, (out.length - 1 - i) / fade);
  return out;
};
