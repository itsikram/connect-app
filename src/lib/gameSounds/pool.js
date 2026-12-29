// The sounds of 8 Ball Pool: heavy resin balls, a leather tip on a maple cue,
// rubber under cloth, a slate bed, and pockets that lead the balls away. The
// hall is bigger than the room Carrom is played in. See ./kit.js.
// eslint-disable-next-line strict -- this file also runs in Node
"use strict";

const { render } = require("./kit");

// What rings: [Hz, how loud, seconds to fade].
const BALL = [
  [1540, 0.34, 0.0048],
  [2480, 0.46, 0.0044],
  [3650, 0.42, 0.0036],
  [5400, 0.32, 0.0027],
  [8100, 0.18, 0.0018],
];
const SLATE = [
  [128, 0.26, 0.034],
  [204, 0.34, 0.027],
  [322, 0.38, 0.02],
  [508, 0.32, 0.014],
  [790, 0.2, 0.009],
];
const CUSHION = [
  [112, 0.26, 0.05],
  [186, 0.42, 0.04],
  [298, 0.52, 0.029],
  [476, 0.5, 0.019],
  [765, 0.34, 0.012],
  [1240, 0.17, 0.007],
];
const CUE = [
  [318, 0.3, 0.03],
  [742, 0.5, 0.021],
  [1260, 0.46, 0.016],
  [2050, 0.28, 0.01],
  [3280, 0.12, 0.006],
];

/** Ball on ball: next to no ringing, all push. The harder, the brighter. */
const clack = (t, at, gain, pitch, hard) => {
  t.push(at, (0.44 - 0.2 * hard) / pitch, gain * (0.8 + 0.3 * hard));
  t.ring(at, BALL, gain, pitch, hard);
  t.ring(at, SLATE, gain * (0.03 + 0.07 * hard), 1, 0.4);
};

/** Ball on the cushion: rubber gives way, the rail behind it thuds. */
const cushion = (t, at, gain, pitch) => {
  t.ring(at, CUSHION, gain, pitch, 0.55);
  t.noise(at, gain * 1.4, 0.012, 0.0014, 240, 1300);
  t.noise(at, gain * 0.7, 0.005, 0.0006, 900, 3600); // the cloth
};

/** Two low notes that rub against each other: something is wrong. */
const buzz = (t, at, hz, gain, decay) => {
  t.tone(at, hz, gain, decay, 0.004, 1.06);
  t.tone(at, hz * 1.059, gain * 0.62, decay * 0.95, 0.004, 1.06);
  t.tone(at, hz * 2, gain * 0.42, decay * 0.7, 0.003);
  t.tone(at, hz * 3, gain * 0.24, decay * 0.5, 0.002);
};

/** Leather on the ball, and the maple behind it. */
const stroke = (t, hard) => {
  t.push(0, 0.95 - 0.3 * hard, 0.42);
  t.noise(0, 0.9, 0.0032, 0.0005, 350, 2600);
  t.ring(0, CUE, 0.62, 1, 0.34 + 0.34 * hard);
  t.ring(0.0008, BALL, 0.24 + 0.3 * hard, 0.86, 0.3 + 0.55 * hard);
  t.ring(0, SLATE, 0.12 + 0.24 * hard, 0.96, 0.4);
  t.tone(0, 108, 0.16 * hard, 0.05, 0.0016, 1.8);
};

/** Into the leather, down, and away along the rail under the table. */
const drop = (t, pitch, rolls, knocks) => {
  t.ring(0, CUSHION, 0.62, 1.16 * pitch, 0.5);
  t.noise(0, 1.9, 0.024, 0.003, 220, 1250);
  t.tone(0.012, 126 * pitch, 0.3, 0.07, 0.004, 1.7);
  t.tone(0.012, 252 * pitch, 0.2, 0.05, 0.004, 1.6);
  // Rolling on wood: a low rumble with a grain in it.
  for (let i = 0; i < rolls; i += 1) {
    const at = 0.1 + i * 0.0165 + t.rng() * 0.006;
    t.noise(at, 0.62 * (1 - i / (rolls + 2)), 0.011, 0.005, 330, 1250 + t.rng() * 500);
  }
  for (let i = 0; i < knocks.length; i += 1) clack(t, knocks[i][0], knocks[i][1], knocks[i][2] * pitch, 0.35);
};

const TOUCH_ROOM = [0.26, 0.34, 0.5];
const HALL = [0.32, 0.6, 0.48];
const hit = (hard, pitch, peak) => ({ seconds: 0.2, peak, room: TOUCH_ROOM, make: (t) => clack(t, 0, 1, pitch, hard) });
const wall = (pitch) => ({ seconds: 0.26, peak: 0.66, room: TOUCH_ROOM, make: (t) => cushion(t, 0, 1, pitch) });

const RECIPES = {
  cue: { seconds: 0.26, peak: 0.66, room: TOUCH_ROOM, make: (t) => stroke(t, 0.2) },
  cue_hard: { seconds: 0.32, peak: 0.86, room: TOUCH_ROOM, make: (t) => stroke(t, 1) },

  // Many of these fall together in one shot, so they stay well under full volume.
  hit_soft: hit(0.14, 0.94, 0.5),
  hit: hit(0.55, 1, 0.6),
  hit2: hit(0.55, 0.94, 0.6),
  hit3: hit(0.58, 1.06, 0.6),
  hit_hard: hit(1, 0.98, 0.72),
  /** The white ball bursts the rack open. */
  break: {
    seconds: 0.62,
    peak: 0.9,
    room: HALL,
    make: (t) => {
      clack(t, 0, 1, 0.9, 1);
      t.tone(0, 98, 0.3, 0.07, 0.001, 2);
      t.ring(0, SLATE, 0.5, 0.9, 0.5);
      for (let i = 0; i < 16; i += 1) {
        const at = 0.003 + 0.11 * Math.pow((i + t.rng()) / 16, 1.5);
        clack(t, at, 0.68 * Math.exp(-at * 15) + 0.06, 0.88 + t.rng() * 0.26, 0.95 - at * 5);
      }
    },
  },

  wall: wall(1.16),
  wall2: wall(1.27),

  pocket: {
    seconds: 0.85,
    peak: 0.82,
    room: HALL,
    make: (t) =>
      drop(t, 1, 19, [
        [0.075, 0.1, 0.8],
        [0.43, 0.24, 0.86],
        [0.475, 0.1, 0.94],
      ]),
  },
  pocket2: {
    seconds: 0.85,
    peak: 0.82,
    room: HALL,
    make: (t) =>
      drop(t, 0.92, 15, [
        [0.09, 0.12, 0.76],
        [0.36, 0.26, 0.9],
        [0.398, 0.12, 0.82],
        [0.44, 0.06, 0.96],
      ]),
  },

  /** The white ball is put down on the cloth. */
  place: { seconds: 0.2, peak: 0.4, room: TOUCH_ROOM, make: (t) => {
    t.ring(0, SLATE, 0.5, 1.6, 0.4);
    t.noise(0, 0.9, 0.008, 0.0012, 300, 1900);
    t.ring(0, BALL, 0.3, 0.8, 0.2);
  } },
  /** Solids or stripes: now they are yours. */
  group: {
    seconds: 1.4,
    peak: 0.68,
    room: [0.34, 0.8, 0.4],
    make: (t) => {
      t.mallet(0, 587.33, 0.36, 0.16);
      t.mallet(0.09, 739.99, 0.36, 0.16);
      t.mallet(0.18, 880, 0.42, 0.32);
      t.chime(0.19, 1760, 0.12, 0.34);
      t.swell(0.17, 293.66, 0.08, 0.05, 0.1, 0.7);
      t.swell(0.17, 440, 0.07, 0.05, 0.1, 0.7);
    },
  },
  foul: {
    seconds: 0.9,
    peak: 0.78,
    room: HALL,
    make: (t) => {
      cushion(t, 0, 0.5, 0.9);
      buzz(t, 0, 293.66, 0.36, 0.085);
      cushion(t, 0.18, 0.6, 0.76);
      buzz(t, 0.18, 220, 0.46, 0.16);
    },
  },
  turn: {
    seconds: 0.75,
    peak: 0.42,
    room: [0.32, 0.55, 0.4],
    make: (t) => {
      t.mallet(0, 587.33, 0.4, 0.1);
      t.mallet(0.095, 880, 0.46, 0.18);
    },
  },
  /** The balls are racked: they rattle in the triangle, and it slides off. */
  start: {
    seconds: 1.9,
    peak: 0.78,
    room: [0.34, 0.85, 0.42],
    make: (t) => {
      for (let i = 0; i < 11; i += 1) clack(t, 0.24 * Math.pow(i / 11, 0.8) + t.rng() * 0.012, 0.2 + t.rng() * 0.2, 0.8 + t.rng() * 0.26, 0.35);
      t.noise(0.24, 0.5, 0.05, 0.07, 280, 1500);
      cushion(t, 0.33, 0.26, 1.5);
      t.mallet(0.45, 293.66, 0.42, 0.24);
      t.mallet(0.55, 440, 0.42, 0.24);
      t.mallet(0.65, 587.33, 0.46, 0.4);
      t.swell(0.63, 146.83, 0.1, 0.07, 0.14, 0.85);
      t.swell(0.63, 220, 0.09, 0.07, 0.14, 0.85);
      t.swell(0.63, 369.99, 0.08, 0.07, 0.14, 0.85);
    },
  },
  win: {
    seconds: 4.2,
    peak: 0.88,
    room: [0.36, 1.2, 0.42],
    make: (t) => {
      const run = [587.33, 739.99, 880, 1174.7, 1480];
      for (let i = 0; i < run.length; i += 1) t.mallet(i * 0.092, run[i], 0.32, 0.22);
      const chord = [146.83, 293.66, 369.99, 440, 587.33];
      for (let i = 0; i < chord.length; i += 1) t.swell(0.44, chord[i], 0.135, 0.05, 0.62, 1.6);
      t.tone(0.44, 73.4, 0.3, 0.22, 0.003, 1.9);
      t.mallet(0.46, 1760, 0.34, 0.5);
      t.chime(0.56, 2349.3, 0.13, 0.5);
      t.chime(0.66, 2960, 0.1, 0.5);
      t.chime(0.76, 3520, 0.08, 0.55);
      t.applause(0.42, 3.4, 32, 2.6);
    },
  },
  lose: {
    seconds: 2.5,
    peak: 0.72,
    room: [0.38, 1.1, 0.5],
    make: (t) => {
      t.mallet(0, 440, 0.4, 0.28);
      t.mallet(0.23, 415.3, 0.4, 0.28);
      t.mallet(0.46, 392, 0.4, 0.3);
      t.mallet(0.72, 293.66, 0.46, 0.55);
      t.swell(0.68, 146.83, 0.17, 0.12, 0.2, 1.3);
      t.swell(0.68, 233.08, 0.1, 0.12, 0.2, 1.3);
      t.swell(0.68, 293.66, 0.08, 0.12, 0.2, 1.3);
    },
  },
  click: { seconds: 0.1, peak: 0.42, room: [0.12, 0.2, 0.5], make: (t) => {
    t.ring(0, CUE, 0.6, 1.5, 0.35);
    t.noise(0, 0.3, 0.002, 0.0004, 400, 3000);
  } },
  error: {
    seconds: 0.38,
    peak: 0.6,
    room: [0.18, 0.28, 0.5],
    make: (t) => {
      cushion(t, 0, 0.7, 1.4);
      buzz(t, 0, 277.18, 0.26, 0.036);
      cushion(t, 0.1, 0.8, 1.15);
      buzz(t, 0.1, 220, 0.32, 0.055);
    },
  },
};

const SOUND_NAMES = Object.keys(RECIPES);
const renderSound = (name, sampleRate) => render(RECIPES[name] || RECIPES.click, `pool ${name}`, sampleRate);

module.exports = { SOUND_NAMES, renderSound };
