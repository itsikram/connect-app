// Writes the sounds of Carrom and 8 Ball Pool as WAV files (44.1 kHz, mono,
// 16-bit) from the recipes the website plays directly (src/lib/gameSounds/).
// Nothing is recorded, and the same recipes always give the same files.
//
//   node scripts/generate-game-sounds.js
const fs = require('fs');
const path = require('path');

const RATE = 44100;
const app = path.join(__dirname, '..');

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

for (const game of ['carrom', 'pool']) {
  const { SOUND_NAMES, renderSound } = require(`../src/lib/gameSounds/${game}`);
  const folder = path.join(app, 'src/assets/sounds', game);
  fs.mkdirSync(folder, { recursive: true });
  let bytes = 0;
  for (const name of SOUND_NAMES) {
    const data = wav(renderSound(name, RATE));
    fs.writeFileSync(path.join(folder, `${name}.wav`), data);
    bytes += data.length;
  }
  console.log(`${game}: ${SOUND_NAMES.length} sounds, ${Math.round(bytes / 1024)} KB`);
}
