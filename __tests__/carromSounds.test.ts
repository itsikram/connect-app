import fs from 'fs';
import path from 'path';

const mockUse = jest.fn((_set: any) => ({ soundsEnabled: true, playSound: () => {}, toggleSounds: () => {} }));
jest.mock('../src/lib/gameAudio', () => ({ useGameAudio: (set: any) => mockUse(set) }));

// eslint-disable-next-line import/first
import { useCarromAudio } from '../src/lib/carrom/useCarromAudio';

const APP = path.join(__dirname, '..');
const FOLDER = path.join(APP, 'src/assets/sounds/carrom');
const NAMES = ['strike', 'hit', 'wall', 'pocket', 'queen', 'foul', 'turn', 'start', 'win', 'lose', 'offer', 'click', 'error'];
const files = fs.readdirSync(FOLDER).map((file) => file.replace('.wav', ''));

const read = (name: string) => {
  const file = fs.readFileSync(path.join(FOLDER, `${name}.wav`));
  const samples: number[] = [];
  for (let at = 44; at < file.length; at += 2) samples.push(file.readInt16LE(at) / 32767);
  return { file, samples, seconds: samples.length / file.readUInt32LE(24), peak: samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0) };
};

test('every sound of the game has its file, and every file is used', () => {
  useCarromAudio();
  const set = mockUse.mock.calls[0][0];
  expect(Object.keys(set.sources).sort()).toEqual([...NAMES].sort());
  // The tests see every WAV file as the same number, so the names come from the code.
  const code = fs.readFileSync(path.join(APP, 'src/lib/carrom/useCarromAudio.ts'), 'utf8');
  const asked = [...code.matchAll(/sounds\/carrom\/(\w+)\.wav/g)].map((match) => match[1]);
  expect([...asked].sort()).toEqual([...files].sort());
  NAMES.forEach((name) => expect(code).toContain(`${name}: require('../../assets/sounds/carrom/${name}.wav')`));
});

test('it opens few enough sounds for Android, which has about 40 for the whole app', () => {
  // Ludo keeps 16 open; coming straight from there both sets are open for a moment.
  expect(files.length).toBeLessThanOrEqual(16);
});

test('the files are mono 44.1 kHz, not clipped, and start and end at rest', () => {
  files.forEach((name) => {
    const { file, samples, peak } = read(name);
    expect([file.toString('latin1', 0, 4), file.readUInt16LE(22), file.readUInt32LE(24), file.readUInt16LE(34)]).toEqual(['RIFF', 1, 44100, 16]);
    expect(peak).toBeGreaterThan(0.1);
    expect(peak).toBeLessThan(0.98);
    expect(Math.abs(samples.reduce((sum, value) => sum + value, 0) / samples.length)).toBeLessThan(0.001);
    expect(Math.abs(samples[0])).toBeLessThan(0.01);
    expect(Math.max(...samples.slice(-20).map(Math.abs))).toBeLessThan(0.01);
  });
});

test('touches are over quickly, and each recording of them is its own', () => {
  ['hit', 'hit2', 'hit3'].forEach((name) => {
    expect(read(name).seconds).toBeGreaterThanOrEqual(0.04);
    expect(read(name).seconds).toBeLessThanOrEqual(0.07);
  });
  ['wall', 'wall2'].forEach((name) => expect(read(name).seconds).toBeLessThanOrEqual(0.105));
  expect(new Set(files.map((name) => read(name).file.toString('latin1'))).size).toBe(files.length);
});
