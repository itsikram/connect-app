// Writes the carrom sounds as WAV files (44.1 kHz, mono, 16-bit) from the recipes
// the website plays directly (carrom-sounds.mjs). Nothing is recorded, and the
// same recipes always give the same files.
//
//   node scripts/generate-carrom-sounds.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderSound, SOUND_NAMES } from './carrom-sounds.mjs';

const RATE = 44100;
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/assets/sounds/carrom');

// Several of these fall together in one shot. The website starts a new one each
// time, a little higher or lower; the app has a few files that take turns:
// [file, sound, pitch].
const MORE = [
  ['hit2', 'hit', 0.94],
  ['hit3', 'hit', 1.06],
  ['wall2', 'wall', 1.07],
];

const wav = (samples) => {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write('RIFF', 0);
  file.writeUInt32LE(36 + samples.length * 2, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20); // PCM
  file.writeUInt16LE(1, 22); // mono
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((value, i) => file.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + i * 2));
  return file;
};

fs.mkdirSync(OUT, { recursive: true });
for (const [file, name, pitch] of [...SOUND_NAMES.map((name) => [name, name, 1]), ...MORE]) {
  // Made for a slower or faster player, it comes out higher or lower at the usual speed.
  const samples = renderSound(name, Math.round(RATE / pitch));
  const data = wav(samples);
  fs.writeFileSync(path.join(OUT, `${file}.wav`), data);
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  console.log(`${file.padEnd(8)} ${(samples.length / RATE).toFixed(2)} s  peak ${peak.toFixed(2)}  ${Math.round(data.length / 1024)} KB`);
}
