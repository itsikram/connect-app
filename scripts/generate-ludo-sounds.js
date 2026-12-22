#!/usr/bin/env node
/**
 * Synthesises the Ludo sound effects for the Expo app.
 *
 *   node scripts/generate-ludo-sounds.js
 *
 * The set is meant to sound like a wooden board game on a table: wood taps,
 * mallet and bell tones in C major pentatonic, and a little room around them.
 * Everything is computed here (no samples, no dependencies) and all noise comes
 * from a seeded generator, so a re-run writes byte-identical files.
 *
 * Output: src/assets/sounds/ludo/<name>.wav, 44.1 kHz, mono, 16-bit PCM.
 * To change a sound, edit its recipe near the bottom and re-run.
 */
const fs = require('fs');
const path = require('path');

const OUT_DIR = path.resolve(__dirname, '../src/assets/sounds/ludo');
const SR = 44100;
const TAU = Math.PI * 2;
const FADE_IN = 0.005;
// Every sound starts after the fade-in, so the fade never dulls an attack.
const START = FADE_IN;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Seeded random numbers (mulberry32): the same seed gives the same sound. */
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

const rand = (rng, low, high) => low + (high - low) * rng();
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const fromDb = (db) => 10 ** (db / 20);
const toDb = (gain) => 20 * Math.log10(Math.max(gain, 1e-9));
const buffer = (seconds) => new Float64Array(Math.round(seconds * SR));
const peakOf = (x) => x.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
const rmsOf = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

/** 'A4' -> 440. */
const note = (name) => {
  const [, letter, sharp, octave] = /^([A-G])(#?)(\d)$/.exec(name);
  const semitone = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter] + (sharp ? 1 : 0);
  return 440 * 2 ** ((12 * (Number(octave) + 1) + semitone - 69) / 12);
};

/** Envelope of anything that is struck: a quick smooth rise, then an exponential decay. */
const strikeEnvelope = (t, attack, decay) =>
  (t < attack ? 0.5 - 0.5 * Math.cos((Math.PI * t) / attack) : 1) * Math.exp(-t / decay);

/** Second-order filter (RBJ cookbook): 'lowpass', 'highpass' or 'bandpass'. */
const biquad = (x, type, freq, q) => {
  const w = (TAU * freq) / SR;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0;
  let b1;
  let b2;
  if (type === 'lowpass') {
    b1 = 1 - cos;
    b0 = b2 = b1 / 2;
  } else if (type === 'highpass') {
    b1 = -(1 + cos);
    b0 = b2 = (1 + cos) / 2;
  } else {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  const y = new Float64Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const out = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = out;
    y[i] = out;
  }
  return y;
};

/** Adds `source` into `out` at time `at`, scaled so that its own peak becomes `amp`. */
const mixIn = (out, source, at, amp) => {
  const start = Math.round(at * SR);
  const gain = amp / (peakOf(source) || 1);
  const length = Math.min(source.length, out.length - start);
  for (let i = 0; i < length; i++) out[start + i] += gain * source[i];
};

// ---------------------------------------------------------------------------
// Voices
// ---------------------------------------------------------------------------

/**
 * One ringing mode: a sine that is struck and dies away. Every tap and tone
 * below is a handful of these. `bend(t)` may scale the pitch over time.
 */
const addPartial = (out, at, freq, amp, decay, { attack = 0.001, phase = 0, bend = null } = {}) => {
  if (freq > SR * 0.4) return;
  const start = Math.round(at * SR);
  const length = Math.min(out.length - start, Math.ceil(decay * 10 * SR));
  let angle = phase;
  for (let i = 0; i < length; i++) {
    const t = i / SR;
    out[start + i] += amp * strikeEnvelope(t, attack, decay) * Math.sin(angle);
    angle += (TAU * freq * (bend ? bend(t) : 1)) / SR;
  }
};

/** A very short burst of filtered noise: the moment of contact. `amp` is its peak. */
const addNoiseBurst = (out, at, rng, { amp, decay, freq, q = 0.9 }) => {
  const burst = new Float64Array(Math.ceil((decay * 10 + 0.003) * SR));
  for (let i = 0; i < burst.length; i++) {
    burst[i] = (rng() * 2 - 1) * strikeEnvelope(i / SR, 0.0003, decay);
  }
  mixIn(out, biquad(burst, 'bandpass', freq, q), at, amp);
};

/**
 * Wood knocking on wood: three quickly dying body modes plus the contact noise.
 * `pitch` is the lowest mode, `ring` how long it rings, `hard` (0..1) goes from
 * a muted thud to a crisp clack, `table` adds the low answer of the table top.
 */
const woodTap = (out, at, rng, { pitch, amp = 1, ring = 0.012, hard = 0.6, table = 0 }) => {
  const modes = [
    [1, 1, 1],
    [2.32 + rand(rng, -0.12, 0.12), 0.2 + 0.45 * hard, 0.6],
    [4.25 + rand(rng, -0.2, 0.2), 0.05 + 0.3 * hard, 0.35],
  ];
  for (const [ratio, level, decayScale] of modes) {
    addPartial(out, at, pitch * ratio, amp * level, ring * decayScale, {
      attack: 0.0004,
      phase: rand(rng, 0, TAU),
    });
  }
  addNoiseBurst(out, at, rng, {
    amp: amp * (0.25 + 0.6 * hard),
    decay: 0.001 + 0.003 * (1 - hard),
    freq: clamp(pitch * 2.6, 900, 5000),
  });
  if (table) addPartial(out, at, rand(rng, 170, 240), amp * table, 0.02, { attack: 0.002 });
};

// Bars and tines do not ring in whole-number harmonics; these ratios are what
// makes each one sound like itself. Per partial: [pitch ratio, level, decay scale].
const TIMBRES = {
  marimba: {
    partials: [[1, 1, 1], [3.98, 0.2, 0.3], [9.7, 0.05, 0.12]],
    attack: 0.0025,
    strike: { amp: 0.14, freq: 1500, decay: 0.004 },
  },
  kalimba: {
    partials: [[1, 1, 1], [2.02, 0.1, 0.6], [5.6, 0.25, 0.22], [11.3, 0.05, 0.1]],
    attack: 0.0012,
    strike: { amp: 0.12, freq: 3000, decay: 0.002 },
  },
  glock: {
    partials: [[1, 1, 1], [2.756, 0.34, 0.6], [5.404, 0.14, 0.32], [8.933, 0.04, 0.18]],
    attack: 0.0008,
    strike: { amp: 0.08, freq: 5000, decay: 0.0015 },
  },
  bell: {
    partials: [[1, 1, 1], [2.0, 0.42, 0.8], [3.0, 0.14, 0.55], [4.2, 0.1, 0.4], [5.43, 0.05, 0.28]],
    attack: 0.003,
    strike: { amp: 0.05, freq: 2200, decay: 0.004 },
  },
};

/**
 * One note on a mallet instrument. `decay` is how long the note itself rings
 * (overtones die sooner), `hardness` (0..1) is the mallet: soft ones excite
 * fewer overtones and land more gently. `beat` adds a second, slightly sharp
 * copy of the low partials so the note shimmers at about that many Hz.
 */
const mallet = (out, at, freq, rng, { timbre, amp = 1, decay, hardness = 0.6, beat = 0 }) => {
  const { partials, attack, strike } = TIMBRES[timbre];
  const cutoff = 1500 + 6000 * hardness;
  partials.forEach(([ratio, level, decayScale], index) => {
    const partial = freq * ratio;
    const gain = (amp * level) / Math.sqrt(1 + (partial / cutoff) ** 2);
    const options = { attack: attack * (1.7 - hardness) };
    addPartial(out, at, partial, gain, decay * decayScale, options);
    if (beat && index < 2) {
      addPartial(out, at, partial + beat * (index + 1), gain * 0.4, decay * decayScale, options);
    }
  });
  addNoiseBurst(out, at, rng, { ...strike, amp: (amp * strike.amp * hardness) / 0.6 });
};

/** A few tiny high pings scattered between `from` and `to`: the glitter on top. */
const SPARKLE_NOTES = ['C7', 'D7', 'E7', 'G7', 'A7', 'C8'].map(note);
const sparkle = (out, rng, { from, to, count, amp, decay = 0.05 }) => {
  for (let i = 0; i < count; i++) {
    const at = from + ((to - from) * (i + rng())) / count;
    addPartial(out, at, pick(rng, SPARKLE_NOTES), amp * rand(rng, 0.5, 1), decay, { attack: 0.001 });
  }
};

/** A soft breath of noise whose colour sweeps from `from` to `to` Hz. */
const whoosh = (out, at, rng, { duration, from, to, q = 1.4, amp }) => {
  const sweep = buffer(duration);
  let low = 0;
  let band = 0;
  for (let i = 0; i < sweep.length; i++) {
    const progress = i / sweep.length;
    const f = 2 * Math.sin((Math.PI * from * (to / from) ** progress) / SR);
    low += f * band;
    band += f * (rng() * 2 - 1 - low - band / q);
    sweep[i] = band * Math.sin(Math.PI * Math.sqrt(progress)) ** 2; // swells early, trails off
  }
  mixIn(out, sweep, at, amp);
};

// ---------------------------------------------------------------------------
// Room, master and file writing
// ---------------------------------------------------------------------------

const allpass = (x, delay, gain) => {
  const line = new Float64Array(Math.round(delay * SR));
  const y = new Float64Array(x.length);
  for (let i = 0, k = 0; i < x.length; i++, k = (k + 1) % line.length) {
    y[i] = line[k] - gain * x[i];
    line[k] = x[i] + gain * y[i];
  }
  return y;
};

/**
 * A small room: four early reflections (table top, near walls), then a short
 * tail from four delay lines that feed back into each other (a Householder
 * feedback delay network), which stays smooth where plain echoes would ring.
 * `size` scales the room, `rt60` is how long the tail takes to die, `mix` is
 * the level of the room against the dry sound (0.2 = 14 dB below it).
 */
const room = (dry, { mix, rt60, size }) => {
  const n = dry.length;
  const send = biquad(biquad(dry, 'lowpass', 6000, 0.707), 'highpass', 250, 0.707);
  const wet = new Float64Array(n);

  for (const [delay, gain] of [[0.0086, 0.6], [0.0158, -0.45], [0.0254, 0.35], [0.0342, -0.25]]) {
    const d = Math.round(delay * size * SR);
    for (let i = d; i < n; i++) wet[i] += gain * send[i - d];
  }

  const diffused = allpass(allpass(send, 0.0047, 0.6), 0.0019, 0.6);
  const lines = [0.0297, 0.0371, 0.0411, 0.0437].map((delay) => {
    const data = new Float64Array(Math.round(delay * size * SR));
    return { data, feedback: 10 ** ((-3 * data.length) / SR / rt60), echo: 0 };
  });
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (const line of lines) {
      // Each pass through the room loses a little more of its highs.
      line.echo = line.data[i % line.data.length] * 0.6 + line.echo * 0.4;
      sum += line.echo;
    }
    lines.forEach((line, k) => {
      wet[i] += (k % 2 ? -0.5 : 0.5) * line.echo;
      line.data[i % line.data.length] = diffused[i] + (line.echo - sum / 2) * line.feedback;
    });
  }

  const gain = (mix * rmsOf(dry)) / (rmsOf(wet) || 1);
  return dry.map((value, i) => value + gain * wet[i]);
};

/** Raised-cosine fades: 5 ms in, `fadeOut` seconds out, ending on exact silence. */
const fade = (x, fadeOut) => {
  const rise = Math.round(FADE_IN * SR);
  const fall = Math.round(fadeOut * SR);
  for (let i = 0; i < rise; i++) x[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / rise);
  for (let i = 0; i < fall; i++) x[x.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fall);
};

/** Room, DC removal, fades, then peak level: the last step of every recipe. */
const finish = (dry, { peakDb, fadeOut, room: roomOptions }) => {
  const x = biquad(room(dry, roomOptions), 'highpass', 30, 0.707);
  fade(x, fadeOut);
  const gain = fromDb(peakDb) / peakOf(x);
  return x.map((value) => value * gain);
};

const writeWav = (file, samples) => {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(Math.round(clamp(s, -1, 1) * 32767), i * 2));
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([header, data]));
};

// ---------------------------------------------------------------------------
// Recipes — one per sound. Notes stay in C major pentatonic (C D E G A).
// ---------------------------------------------------------------------------

const RECIPES = {
  // The die shaken and tumbling over wood: clacks that thin out and soften.
  diceRoll: (rng) => {
    const out = buffer(0.65);
    const clacks = 10;
    let at = START;
    let gap = 0.032;
    for (let i = 0; i < clacks; i++) {
      const amp = (1 - 0.7 * (i / (clacks - 1))) * rand(rng, 0.7, 1);
      woodTap(out, at, rng, {
        pitch: rand(rng, 700, 1100),
        amp: amp * 0.6,
        ring: rand(rng, 0.003, 0.006),
        hard: rand(rng, 0.8, 1),
        table: 0.3,
      });
      // The rattle of the die itself, a different colour on every bounce.
      addNoiseBurst(out, at, rng, {
        amp,
        decay: rand(rng, 0.003, 0.005),
        freq: rand(rng, 1600, 3200),
        q: 1.2,
      });
      at += gap * rand(rng, 0.8, 1.2);
      gap *= 1.12;
    }
    return finish(out, { peakDb: -2, fadeOut: 0.06, room: { mix: 0.3, rt60: 0.2, size: 0.45 } });
  },

  // The die settling: two soft knocks, the second quieter.
  diceLand: (rng) => {
    const out = buffer(0.22);
    woodTap(out, START, rng, { pitch: note('D5'), ring: 0.012, hard: 0.35, table: 0.6 });
    woodTap(out, START + 0.082, rng, { pitch: note('E5'), amp: 0.55, ring: 0.01, hard: 0.25, table: 0.4 });
    return finish(out, { peakDb: -5, fadeOut: 0.05, room: { mix: 0.2, rt60: 0.14, size: 0.4 } });
  },

  // One step of a token. Played up to six times in a row at rising speed, so it
  // is short and has one clear pitch (A5).
  pieceMove: (rng) => {
    const out = buffer(0.09);
    const pitch = note('A5');
    addPartial(out, START, pitch, 1, 0.012, { attack: 0.0006 });
    addPartial(out, START, pitch * 2.76, 0.32, 0.0045, { attack: 0.0004 });
    addPartial(out, START, pitch * 5.4, 0.1, 0.002, { attack: 0.0003 });
    addNoiseBurst(out, START, rng, { amp: 0.4, decay: 0.0012, freq: 3400, q: 0.8 });
    return finish(out, { peakDb: -9, fadeOut: 0.03, room: { mix: 0.12, rt60: 0.07, size: 0.3 } });
  },

  // A token leaves the yard: a breath of air and a quick flick up a fifth.
  pieceOut: (rng) => {
    const out = buffer(0.35);
    whoosh(out, START, rng, { duration: 0.16, from: 400, to: 2800, amp: 0.45 });
    mallet(out, START + 0.05, note('C5'), rng, { timbre: 'marimba', amp: 0.75, decay: 0.065 });
    mallet(out, START + 0.12, note('G5'), rng, { timbre: 'marimba', decay: 0.07 });
    return finish(out, { peakDb: -4, fadeOut: 0.09, room: { mix: 0.2, rt60: 0.25, size: 0.5 } });
  },

  // A token is knocked home: thump and crack, a small skitter, then a struck
  // tone that falls an octave (A4 to A3).
  capture: (rng) => {
    const out = buffer(0.55);
    const drop = (t) => 1 + 1.5 * Math.exp(-t / 0.025);
    addPartial(out, START, 78, 0.9, 0.075, { attack: 0.002, bend: drop });
    addPartial(out, START, 156, 0.4, 0.05, { attack: 0.002, bend: drop });
    woodTap(out, START, rng, { pitch: 620, amp: 0.9, ring: 0.014, hard: 0.9, table: 0.4 });
    woodTap(out, START + 0.07, rng, { pitch: 980, amp: 0.3, ring: 0.008, hard: 0.7 });
    const fall = (t) => 2 ** -Math.min(1, t / 0.28);
    [[1, 0.5], [2, 0.22], [3.98, 0.07]].forEach(([ratio, level]) => {
      addPartial(out, START + 0.12, note('A4') * ratio, level, 0.11 / Math.sqrt(ratio), {
        attack: 0.006,
        bend: fall,
      });
    });
    return finish(out, { peakDb: -1.5, fadeOut: 0.1, room: { mix: 0.18, rt60: 0.25, size: 0.55 } });
  },

  // A token reaches the centre: a bright rising arpeggio with glitter on top.
  pieceHome: (rng) => {
    const out = buffer(0.8);
    ['G5', 'C6', 'E6', 'G6'].forEach((name, i) => {
      mallet(out, START + i * 0.07, note(name), rng, {
        timbre: 'glock',
        amp: 0.7 + 0.1 * i,
        decay: 0.16,
        beat: 5,
      });
    });
    sparkle(out, rng, { from: 0.24, to: 0.5, count: 6, amp: 0.1 });
    return finish(out, { peakDb: -2.5, fadeOut: 0.28, room: { mix: 0.28, rt60: 0.5, size: 0.8 } });
  },

  // Landing on a star square: one soft bell and a faint sparkle.
  safeSpot: (rng) => {
    const out = buffer(0.3);
    mallet(out, START, note('E6'), rng, { timbre: 'glock', decay: 0.065, hardness: 0.4, beat: 6 });
    sparkle(out, rng, { from: 0.04, to: 0.15, count: 3, amp: 0.08, decay: 0.03 });
    return finish(out, { peakDb: -7, fadeOut: 0.1, room: { mix: 0.25, rt60: 0.3, size: 0.6 } });
  },

  // Rolled a six: two quick rising chimes (a major third), warmed by a marimba.
  rolledSix: (rng) => {
    const out = buffer(0.5);
    [['C', 0, 0.8, 4], ['E', 0.095, 1, 5]].forEach(([letter, delay, amp, beat]) => {
      mallet(out, START + delay, note(`${letter}6`), rng, { timbre: 'glock', amp, decay: 0.115, beat });
      mallet(out, START + delay, note(`${letter}5`), rng, { timbre: 'marimba', amp: amp * 0.35, decay: 0.07 });
    });
    return finish(out, { peakDb: -3, fadeOut: 0.16, room: { mix: 0.25, rt60: 0.4, size: 0.7 } });
  },

  // Third six in a row, turn lost: a gentle step down an A minor chord.
  threeSixes: (rng) => {
    const out = buffer(0.7);
    ['E5', 'C5', 'A4'].forEach((name, i) => {
      mallet(out, START + i * 0.155, note(name), rng, {
        timbre: 'marimba',
        amp: 1 - 0.1 * i,
        decay: 0.11 + 0.01 * i,
        hardness: 0.35,
      });
    });
    return finish(out, { peakDb: -7, fadeOut: 0.18, room: { mix: 0.22, rt60: 0.4, size: 0.7 } });
  },

  // Your turn: a warm bell rising a fourth (D5 to G5), calm but easy to notice.
  yourTurn: (rng) => {
    const out = buffer(0.45);
    mallet(out, START, note('D5'), rng, { timbre: 'bell', amp: 0.85, decay: 0.1, hardness: 0.5 });
    mallet(out, START + 0.13, note('G5'), rng, { timbre: 'bell', decay: 0.1, hardness: 0.5 });
    return finish(out, { peakDb: -5.5, fadeOut: 0.15, room: { mix: 0.22, rt60: 0.35, size: 0.7 } });
  },

  // The turn passes to someone else: one soft low tick, easy to ignore.
  turnChange: (rng) => {
    const out = buffer(0.15);
    mallet(out, START, note('C5'), rng, { timbre: 'marimba', decay: 0.028, hardness: 0.4 });
    return finish(out, { peakDb: -12, fadeOut: 0.05, room: { mix: 0.15, rt60: 0.1, size: 0.35 } });
  },

  // A tap on a button: a tiny soft click.
  buttonClick: (rng) => {
    const out = buffer(0.06);
    addPartial(out, START, 1250, 1, 0.004, { attack: 0.0004 });
    addPartial(out, START, 2900, 0.3, 0.002, { attack: 0.0003 });
    addNoiseBurst(out, START, rng, { amp: 0.7, decay: 0.0012, freq: 2600 });
    return finish(out, { peakDb: -11, fadeOut: 0.02, room: { mix: 0.1, rt60: 0.05, size: 0.3 } });
  },

  // A player joined the lobby: a soft pop, then two notes stepping up.
  join: (rng) => {
    const out = buffer(0.35);
    const rise = (t) => 1 + 1.4 * Math.min(1, t / 0.03);
    addPartial(out, START, 380, 1.2, 0.018, { attack: 0.001, bend: rise });
    addNoiseBurst(out, START, rng, { amp: 0.3, decay: 0.002, freq: 1800, q: 0.8 });
    mallet(out, START + 0.06, note('E5'), rng, { timbre: 'kalimba', amp: 0.7, decay: 0.06 });
    mallet(out, START + 0.135, note('A5'), rng, { timbre: 'kalimba', amp: 0.9, decay: 0.065 });
    return finish(out, { peakDb: -5, fadeOut: 0.1, room: { mix: 0.2, rt60: 0.25, size: 0.5 } });
  },

  // Victory: a run up the C major chord into a held chord that shimmers away.
  win: (rng) => {
    const out = buffer(2.2);
    ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'].forEach((name, i) => {
      const at = START + i * 0.08;
      mallet(out, at, note(name), rng, { timbre: 'glock', amp: 0.6 + 0.04 * i, decay: 0.16, beat: 4 });
      mallet(out, at, note(name), rng, { timbre: 'marimba', amp: 0.45, decay: 0.08 });
    });
    const chord = [
      ['C4', 'marimba', 0.55, 0.35, 0],
      ['G4', 'marimba', 0.4, 0.35, 0],
      ['C5', 'bell', 0.6, 0.7, 3],
      ['E5', 'bell', 0.55, 0.7, 4],
      ['G5', 'bell', 0.55, 0.7, 5],
      ['C6', 'glock', 0.6, 0.65, 6],
      ['E6', 'glock', 0.3, 0.5, 5],
      ['C7', 'glock', 0.14, 0.35, 7],
    ];
    chord.forEach(([name, timbre, amp, decay, beat], i) => {
      // Rolled from the bottom up, like a hand across the bars.
      mallet(out, START + 0.52 + i * 0.012, note(name), rng, { timbre, amp, decay, beat });
    });
    sparkle(out, rng, { from: 0.6, to: 1.6, count: 14, amp: 0.07, decay: 0.07 });
    return finish(out, { peakDb: -1.5, fadeOut: 0.6, room: { mix: 0.3, rt60: 0.8, size: 1 } });
  },

  // Game over without winning: four soft notes walking down to rest on C.
  lose: (rng) => {
    const out = buffer(1.2);
    ['G5', 'E5', 'D5', 'C5'].forEach((name, i) => {
      mallet(out, START + i * 0.18, note(name), rng, {
        timbre: 'marimba',
        amp: 1 - 0.07 * i,
        decay: i === 3 ? 0.2 : 0.15,
        hardness: 0.3,
      });
    });
    mallet(out, START + 0.54, note('C4'), rng, { timbre: 'marimba', amp: 0.4, decay: 0.22, hardness: 0.3 });
    return finish(out, { peakDb: -6, fadeOut: 0.3, room: { mix: 0.25, rt60: 0.5, size: 0.8 } });
  },

  // A tap that is not allowed: two short muted thuds.
  error: (rng) => {
    const out = buffer(0.18);
    woodTap(out, START, rng, { pitch: note('E4'), ring: 0.014, hard: 0.25 });
    woodTap(out, START + 0.075, rng, { pitch: note('E4'), amp: 0.85, ring: 0.014, hard: 0.25 });
    return finish(out, { peakDb: -6, fadeOut: 0.05, room: { mix: 0.12, rt60: 0.1, size: 0.35 } });
  },
};

// ---------------------------------------------------------------------------
// Report: nobody can hear a table, but the numbers show a sound's character.
// ---------------------------------------------------------------------------

/** Spectral centroid in Hz, weighted by energy: where the weight of the sound sits. */
const centroidOf = (x) => {
  let size = 1;
  while (size < x.length) size <<= 1;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  re.set(x);
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let span = 2; span <= size; span <<= 1) {
    const stepRe = Math.cos(-TAU / span);
    const stepIm = Math.sin(-TAU / span);
    for (let i = 0; i < size; i += span) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < span / 2; k++) {
        const a = i + k;
        const b = a + span / 2;
        const tRe = re[b] * wRe - im[b] * wIm;
        const tIm = re[b] * wIm + im[b] * wRe;
        re[b] = re[a] - tRe;
        im[b] = im[a] - tIm;
        re[a] += tRe;
        im[a] += tIm;
        [wRe, wIm] = [wRe * stepRe - wIm * stepIm, wRe * stepIm + wIm * stepRe];
      }
    }
  }
  let weighted = 0;
  let total = 0;
  for (let bin = 1; bin < size / 2; bin++) {
    const energy = re[bin] ** 2 + im[bin] ** 2;
    weighted += energy * ((bin * SR) / size);
    total += energy;
  }
  return weighted / total;
};

fs.mkdirSync(OUT_DIR, { recursive: true });
console.log('file              length   peak dBFS   RMS dBFS   centroid');
Object.entries(RECIPES).forEach(([name, recipe]) => {
  const samples = recipe(createRng(name));
  writeWav(path.join(OUT_DIR, `${name}.wav`), samples);
  console.log(
    [
      `${name}.wav`.padEnd(16),
      `${(samples.length / SR).toFixed(3)} s`.padStart(7),
      toDb(peakOf(samples)).toFixed(1).padStart(11),
      toDb(rmsOf(samples)).toFixed(1).padStart(10),
      `${Math.round(centroidOf(samples))} Hz`.padStart(10),
    ].join(' '),
  );
});
