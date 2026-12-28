// Writes the sounds of Chor Police, Call Break and 8 Ball Pool as WAV files
// (44.1 kHz, mono, 16-bit) from the recipes the website plays directly
// (src/lib/parlor/sounds.js). The same recipes always give the same files.
//
//   node scripts/generate-parlor-sounds.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { renderSound, GAME_SOUNDS } = require('../src/lib/parlor/sounds.js');

const RATE = 44100;
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/assets/sounds/parlor');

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
let bytes = 0;
let count = 0;
for (const [game, names] of Object.entries(GAME_SOUNDS)) {
  for (const name of names) {
    const data = wav(renderSound(name, RATE));
    fs.writeFileSync(path.join(OUT, `${game}_${name}.wav`), data);
    bytes += data.length;
    count += 1;
  }
}
console.log(`${count} sounds, ${Math.round(bytes / 1024)} KB`);
