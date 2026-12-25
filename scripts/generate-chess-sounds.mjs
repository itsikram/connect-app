// Writes the chess sounds as WAV files (44.1 kHz, mono, 16-bit) from the recipes
// the website plays directly (chess-sounds.mjs). Nothing is recorded, and the
// same recipes always give the same files.
//
//   node scripts/generate-chess-sounds.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderSound, SOUND_NAMES } from './chess-sounds.mjs';

const RATE = 44100;
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/assets/sounds/chess');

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
for (const name of SOUND_NAMES) {
  const samples = renderSound(name, RATE);
  const file = wav(samples);
  fs.writeFileSync(path.join(OUT, `${name}.wav`), file);
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  console.log(`${name.padEnd(8)} ${(samples.length / RATE).toFixed(2)} s  peak ${peak.toFixed(2)}  ${Math.round(file.length / 1024)} KB`);
}
