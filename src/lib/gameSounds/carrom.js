// The sounds of Carrom: small hard discs on a big powdered plywood board with
// a hardwood frame and nets in its corners. See ./kit.js.
// eslint-disable-next-line strict -- this file also runs in Node
"use strict";

const { render } = require("./kit");

// What rings: [Hz, how loud, seconds to fade].
const DISC = [
  [890, 0.2, 0.0075],
  [2350, 0.34, 0.0095],
  [3480, 0.5, 0.008],
  [5150, 0.44, 0.0055],
  [7300, 0.3, 0.0036],
  [9900, 0.16, 0.0022],
];
const BOARD = [
  [152, 0.3, 0.028],
  [236, 0.4, 0.024],
  [368, 0.46, 0.019],
  [571, 0.4, 0.014],
  [893, 0.28, 0.01],
  [1390, 0.14, 0.006],
];
const FRAME = [
  [274, 0.26, 0.026],
  [447, 0.46, 0.021],
  [731, 0.54, 0.0155],
  [1190, 0.42, 0.0105],
  [1940, 0.27, 0.0065],
  [3050, 0.16, 0.004],
];

/** Disc on disc. The harder, the shorter the push and the brighter the sound. */
const disc = (t, at, gain, pitch, hard) => {
  t.push(at, (0.36 - 0.19 * hard) / pitch, gain * (0.6 + 0.4 * hard));
  t.ring(at, DISC, gain, pitch, hard);
  t.ring(at, BOARD, gain * (0.07 + 0.09 * hard), 1.1, 0.4);
};

/** Disc on the frame: the whole board answers. */
const frame = (t, at, gain, pitch, hard) => {
  t.push(at, 0.7 - 0.25 * hard, gain * 0.32);
  t.ring(at, FRAME, gain, pitch, hard);
  t.ring(at, BOARD, gain * 0.3, 1, 0.4);
  t.noise(at, gain * 0.9, 0.0032, 0.0004, 500, 4200);
};

/** Over the edge, into the net, against the pieces that lie there already. */
const drop = (t, pitch, clicks) => {
  frame(t, 0, 0.5, 1.22 * pitch, 0.5);
  t.tone(0.016, 196 * pitch, 0.24, 0.04, 0.004, 1.5);
  t.noise(0.012, 1.7, 0.045, 0.022, 420, 2100); // the net takes it
  t.noise(0.05, 0.7, 0.06, 0.03, 1100, 4600); // and rustles
  for (let i = 0; i < clicks.length; i += 1) disc(t, clicks[i][0], clicks[i][1], clicks[i][2] * pitch, 0.45);
};

/** Two low notes that rub against each other: something is wrong. */
const buzz = (t, at, hz, gain, decay) => {
  t.tone(at, hz, gain, decay, 0.004, 1.06);
  t.tone(at, hz * 1.059, gain * 0.62, decay * 0.95, 0.004, 1.06);
  t.tone(at, hz * 2, gain * 0.42, decay * 0.7, 0.003);
  t.tone(at, hz * 3, gain * 0.24, decay * 0.5, 0.002);
};

/** The finger lets go of the heavy striker, and it hisses away over the powder. */
const strike = (t, hard) => {
  t.noise(0, 1.1, 0.0026, 0.0003, 900, 4200); // the nail
  t.push(0, 0.5 - 0.16 * hard, 0.6);
  t.ring(0.0006, DISC, 0.62, 0.66, 0.35 + 0.4 * hard);
  t.ring(0, BOARD, 0.34 + 0.2 * hard, 1.06, 0.45);
  t.tone(0, 118, 0.14 * hard, 0.045, 0.002, 1.7);
  t.noise(0.012, 0.22 + 0.34 * hard, 0.09 + 0.09 * hard, 0.03, 850, 3600);
};

const HIT_ROOM = [0.24, 0.24, 0.5];
const BIG_ROOM = [0.28, 0.4, 0.5];
const hit = (hard, pitch, peak) => ({ seconds: 0.15, peak, room: HIT_ROOM, make: (t) => disc(t, 0, 1, pitch, hard) });
const wall = (pitch) => ({ seconds: 0.2, peak: 0.62, room: HIT_ROOM, make: (t) => frame(t, 0, 1, pitch, 0.6) });

const RECIPES = {
  strike: { seconds: 0.34, peak: 0.7, room: HIT_ROOM, make: (t) => strike(t, 0.25) },
  strike_hard: { seconds: 0.5, peak: 0.86, room: HIT_ROOM, make: (t) => strike(t, 1) },

  // Many of these fall together in one shot, so they stay well under full volume.
  hit_soft: hit(0.16, 0.92, 0.5),
  hit: hit(0.55, 1, 0.6),
  hit2: hit(0.55, 0.93, 0.6),
  hit3: hit(0.58, 1.07, 0.6),
  hit_hard: hit(1, 0.98, 0.7),
  // The striker breaks up the whole crown of pieces.
  break: {
    seconds: 0.42,
    peak: 0.88,
    room: BIG_ROOM,
    make: (t) => {
      disc(t, 0, 1, 0.82, 1);
      t.ring(0, BOARD, 0.5, 0.9, 0.5);
      t.tone(0, 112, 0.2, 0.05, 0.001, 1.8);
      for (let i = 0; i < 13; i += 1) {
        const at = 0.004 + 0.075 * Math.pow((i + t.rng()) / 13, 1.5);
        disc(t, at, 0.62 * Math.exp(-at * 20) + 0.08, 0.86 + t.rng() * 0.34, 0.85 - at * 5);
      }
    },
  },

  wall: wall(1),
  wall2: wall(1.09),

  pocket: {
    seconds: 0.46,
    peak: 0.8,
    room: BIG_ROOM,
    make: (t) =>
      drop(t, 1, [
        [0.096, 0.42, 0.72],
        [0.138, 0.28, 0.83],
        [0.171, 0.17, 0.66],
        [0.214, 0.1, 0.78],
      ]),
  },
  pocket2: {
    seconds: 0.46,
    peak: 0.8,
    room: BIG_ROOM,
    make: (t) =>
      drop(t, 0.93, [
        [0.084, 0.38, 0.8],
        [0.121, 0.22, 0.7],
        [0.187, 0.2, 0.86],
      ]),
  },
  /** The red queen falls: the pocket, and a shine over it. */
  queen: {
    seconds: 1.5,
    peak: 0.84,
    room: [0.34, 0.8, 0.35],
    make: (t) => {
      drop(t, 1, [
        [0.096, 0.4, 0.72],
        [0.138, 0.24, 0.83],
      ]);
      t.chime(0.16, 1318.5, 0.26, 0.24); // E6
      t.chime(0.235, 1661.2, 0.25, 0.26); // G#6
      t.chime(0.31, 1975.5, 0.25, 0.34); // B6
      t.chime(0.385, 2637, 0.17, 0.42); // E7
    },
  },
  /** She is covered and yours. */
  cover: {
    seconds: 2,
    peak: 0.82,
    room: [0.36, 0.95, 0.35],
    make: (t) => {
      t.mallet(0, 659.25, 0.34, 0.2);
      t.mallet(0.085, 830.6, 0.34, 0.2);
      t.mallet(0.17, 987.8, 0.36, 0.24);
      t.mallet(0.255, 1318.5, 0.4, 0.36);
      t.swell(0.24, 329.63, 0.13, 0.05, 0.22, 0.9);
      t.swell(0.24, 415.3, 0.11, 0.05, 0.22, 0.9);
      t.swell(0.24, 493.88, 0.11, 0.05, 0.22, 0.9);
      t.chime(0.3, 2637, 0.12, 0.4);
      t.chime(0.39, 3322.4, 0.07, 0.36);
    },
  },

  /** The striker is put down on the line. */
  place: { seconds: 0.16, peak: 0.34, room: HIT_ROOM, make: (t) => {
    disc(t, 0, 0.8, 0.62, 0.14);
    t.ring(0, BOARD, 0.5, 1.6, 0.35);
    disc(t, 0.021, 0.16, 0.66, 0.1);
  } },
  foul: {
    seconds: 0.8,
    peak: 0.78,
    room: BIG_ROOM,
    make: (t) => {
      frame(t, 0, 0.5, 0.7, 0.3);
      buzz(t, 0, 311.13, 0.36, 0.08);
      frame(t, 0.17, 0.6, 0.6, 0.3);
      buzz(t, 0.17, 233.08, 0.46, 0.15);
    },
  },
  turn: {
    seconds: 0.7,
    peak: 0.42,
    room: [0.3, 0.5, 0.4],
    make: (t) => {
      t.mallet(0, 659.25, 0.4, 0.1);
      t.mallet(0.095, 987.8, 0.46, 0.17);
    },
  },
  /** The pieces are set up, and off it goes. */
  start: {
    seconds: 1.7,
    peak: 0.78,
    room: [0.34, 0.8, 0.4],
    make: (t) => {
      const falls = [0, 0.052, 0.097, 0.136, 0.17, 0.2, 0.226];
      for (let i = 0; i < falls.length; i += 1) disc(t, falls[i], 0.2 + i * 0.03, 0.74 + t.rng() * 0.28, 0.35);
      t.mallet(0.3, 392, 0.42, 0.24);
      t.mallet(0.4, 523.25, 0.42, 0.24);
      t.mallet(0.5, 783.99, 0.46, 0.38);
      t.swell(0.48, 261.63, 0.1, 0.07, 0.14, 0.8);
      t.swell(0.48, 329.63, 0.09, 0.07, 0.14, 0.8);
      t.swell(0.48, 392, 0.09, 0.07, 0.14, 0.8);
    },
  },
  win: {
    seconds: 4,
    peak: 0.88,
    room: [0.34, 1.1, 0.4],
    make: (t) => {
      const run = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      for (let i = 0; i < run.length; i += 1) t.mallet(i * 0.092, run[i], 0.32, 0.22);
      const chord = [130.81, 261.63, 329.63, 392, 523.25];
      for (let i = 0; i < chord.length; i += 1) t.swell(0.44, chord[i], 0.135, 0.05, 0.62, 1.5);
      t.tone(0.44, 65.4, 0.3, 0.22, 0.003, 1.9);
      t.mallet(0.46, 1568, 0.34, 0.5);
      t.chime(0.56, 2093, 0.13, 0.5);
      t.chime(0.66, 2637, 0.1, 0.5);
      t.chime(0.76, 3136, 0.08, 0.55);
      t.applause(0.42, 3.2, 26, 2.5);
    },
  },
  lose: {
    seconds: 2.4,
    peak: 0.72,
    room: [0.36, 1, 0.5],
    make: (t) => {
      t.mallet(0, 440, 0.4, 0.28);
      t.mallet(0.22, 392, 0.4, 0.28);
      t.mallet(0.44, 349.23, 0.4, 0.3);
      t.mallet(0.7, 293.66, 0.46, 0.5);
      t.swell(0.66, 146.83, 0.17, 0.12, 0.2, 1.2);
      t.swell(0.66, 220, 0.11, 0.12, 0.2, 1.2);
      t.swell(0.66, 349.23, 0.08, 0.12, 0.2, 1.2);
    },
  },
  /** The other player would like another game. */
  offer: {
    seconds: 1.1,
    peak: 0.62,
    room: [0.32, 0.7, 0.4],
    make: (t) => {
      t.mallet(0, 587.33, 0.4, 0.15);
      t.mallet(0.12, 880, 0.4, 0.15);
      t.mallet(0.24, 1174.7, 0.42, 0.26);
    },
  },
  click: { seconds: 0.1, peak: 0.42, room: [0.12, 0.2, 0.5], make: (t) => frame(t, 0, 0.6, 1.9, 0.3) },
  error: {
    seconds: 0.36,
    peak: 0.6,
    room: [0.16, 0.24, 0.5],
    make: (t) => {
      t.ring(0, BOARD, 0.6, 1.5, 0.4);
      buzz(t, 0, 293.66, 0.26, 0.036);
      t.ring(0.1, BOARD, 0.7, 1.25, 0.4);
      buzz(t, 0.1, 233.08, 0.32, 0.055);
    },
  },
};

const SOUND_NAMES = Object.keys(RECIPES);
const renderSound = (name, sampleRate) => render(RECIPES[name] || RECIPES.click, `carrom ${name}`, sampleRate);

module.exports = { SOUND_NAMES, renderSound };
