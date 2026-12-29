/** The sound files of Carrom and 8 Ball Pool: made from the recipes, all there, and fit to be played. */
import fs from 'fs';
import path from 'path';

const mockUse = jest.fn((_set: any) => ({ soundsEnabled: true, playSound: () => {}, toggleSounds: () => {} }));
jest.mock('../src/lib/gameAudio', () => ({ useGameAudio: (set: any) => mockUse(set) }));

/* eslint-disable import/first */
import { useCarromAudio } from '../src/lib/carrom/useCarromAudio';
import { useParlorAudio } from '../src/lib/parlor/useParlorAudio';
import { VOICES } from '../src/lib/gameSounds/heard';

const APP = path.join(__dirname, '..');
const GAMES: [string, () => void, string][] = [
  ['carrom', () => useCarromAudio(), 'src/lib/carrom/useCarromAudio.ts'],
  ['pool', () => useParlorAudio('pool'), 'src/lib/parlor/useParlorAudio.ts'],
];

const read = (game: string, name: string) => {
  const file = fs.readFileSync(path.join(APP, 'src/assets/sounds', game, `${name}.wav`));
  const samples: number[] = [];
  for (let at = 44; at < file.length; at += 2) samples.push(file.readInt16LE(at) / 32767);
  return { file, samples, seconds: samples.length / file.readUInt32LE(24), peak: samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0) };
};

describe.each(GAMES)('%s', (game, use, code) => {
  const files = fs.readdirSync(path.join(APP, 'src/assets/sounds', game)).map((file) => file.replace('.wav', ''));
  const { SOUND_NAMES, renderSound } = require(`../src/lib/gameSounds/${game}`);

  test('every sound of the recipes has its file, and every file is used', () => {
    mockUse.mockClear();
    use();
    const set = mockUse.mock.calls[0][0];
    expect([...files].sort()).toEqual([...SOUND_NAMES].sort());
    // The tests see every WAV file as the same number, so the names come from the code.
    const text = fs.readFileSync(path.join(APP, code), 'utf8');
    const asked = [...text.matchAll(new RegExp(`sounds/${game}/(\\w+)\\.wav`, 'g'))].map((match) => match[1]);
    expect([...asked].sort()).toEqual([...files].sort());
    Object.keys(set.sources).forEach((name) => expect(text).toContain(`${name}: require('../../assets/sounds/${game}/${name}.wav')`));
    Object.entries(VOICES).forEach(([name, more]) => expect(set.voices[name]).toHaveLength(more.length));
  });

  test('it opens few enough sounds for Android, which has about 40 for the whole app', () => {
    // Coming straight from Ludo, its 16 may still be open for a moment (see gameAudio.ts).
    expect(files.length).toBeLessThanOrEqual(23);
  });

  test('the files are what the recipes make now', () => {
    ['hit', 'pocket', 'place'].forEach((name) => {
      const { samples } = read(game, name);
      const made: Float32Array = renderSound(name, 44100);
      expect(samples).toHaveLength(made.length);
      expect(samples.every((value, i) => Math.abs(value - made[i]) < 0.0001)).toBe(true);
    });
  });

  test('mono 44.1 kHz, not clipped, and they start and end at rest', () => {
    files.forEach((name) => {
      const { file, samples, peak } = read(game, name);
      expect([file.toString('latin1', 0, 4), file.readUInt16LE(22), file.readUInt32LE(24), file.readUInt16LE(34)]).toEqual(['RIFF', 1, 44100, 16]);
      expect(peak).toBeGreaterThan(0.3);
      expect(peak).toBeLessThan(0.93);
      expect(Math.abs(samples.reduce((sum, value) => sum + value, 0) / samples.length)).toBeLessThan(0.001);
      expect(Math.abs(samples[0])).toBeLessThan(0.01);
      expect(Math.max(...samples.slice(-20).map(Math.abs))).toBeLessThan(0.01);
    });
  });

  test('touches are over quickly, and each recording is its own', () => {
    ['hit_soft', 'hit', 'hit2', 'hit3', 'hit_hard'].forEach((name) => expect(read(game, name).seconds).toBeLessThanOrEqual(0.2));
    expect(new Set(files.map((name) => read(game, name).file.toString('latin1'))).size).toBe(files.length);
  });
});
