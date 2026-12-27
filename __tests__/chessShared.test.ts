/**
 * What chess shares with the website and the server: the copies are current
 * (scripts/sync-chess.js), every sound is there, and the computer opponent
 * plays legal moves in short stretches.
 */
import fs from 'fs';
import path from 'path';
import { Chess } from 'chess.js';
import { chooseMove } from '../src/lib/chess/engine';

const APP = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const COPIES = [...read(path.join(APP, 'scripts/sync-chess.js')).matchAll(/\['([^']+)', '([^']+)'\]/g)].map((m) => [m[1], m[2]]);

test('there are five shared files', () => expect(COPIES).toHaveLength(5));
COPIES.forEach(([from, to]) => {
  const original = path.resolve(APP, '..', from);
  (fs.existsSync(original) ? test : test.skip)(`${to} is the same as ${from}`, () => {
    expect(read(path.join(APP, to))).toBe(read(original));
  });
});

test('every sound in the recipes has its file, and the app loads them all', () => {
  const recipes = read(path.join(APP, 'scripts/chess-sounds.mjs'));
  const names = fs.readdirSync(path.join(APP, 'src/assets/sounds/chess')).map((file) => file.replace(/\.wav$/, ''));
  const hook = read(path.join(APP, 'src/lib/chess/useChessAudio.ts'));
  expect(names).toHaveLength(13);
  names.forEach((name) => {
    expect(recipes).toContain(`${name}`);
    expect(hook).toContain(`chess/${name}.wav`);
  });
});

test('the computer thinks in short stretches and still answers legally', async () => {
  let started = Date.now();
  let longest = 0;
  let pauses = 0;
  const chess = new Chess('r2q1rk1/ppp2ppp/2npbn2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 6 8');
  const move = await chooseMove({
    fen: chess.fen(),
    level: 'hard',
    budgetMs: 700,
    sliceMs: 12,
    pause: () => {
      longest = Math.max(longest, Date.now() - started);
      pauses += 1;
      return new Promise((resolve) =>
        setTimeout(() => {
          started = Date.now();
          resolve();
        }, 0),
      );
    },
  });
  expect(() => chess.move(move as any)).not.toThrow();
  expect(pauses).toBeGreaterThan(5);
  // Generous: this computer runs other tests at the same time.
  expect(longest).toBeLessThan(400);
});
