/**
 * What carrom shares with the website and the server: the copies are current
 * (scripts/sync-carrom.js), every sound it asks for is there, and the computer
 * opponent finds a shot that counts, in short stretches.
 */
import fs from 'fs';
import path from 'path';
import { thinkAhead } from '../src/lib/carrom/bot';
import { shotProblem } from '../src/lib/carrom/physics';
import { newTable, playShot } from '../src/lib/carrom/rules';
import { soundFor } from '../src/lib/carrom/sounds';

const APP = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
// The lines with a third part are copies from the server to the website.
const COPIES = [...read(path.join(APP, 'scripts/sync-carrom.js')).matchAll(/\['([^']+)', '([^']+)'(, root)?\]/g)].map((m) => ({
  from: path.resolve(APP, '..', m[1]),
  to: path.resolve(APP, m[3] ? '..' : '.', m[2]),
  name: `${m[2]} is the same as ${m[1]}`,
}));

test('there are twelve shared files', () => expect(COPIES).toHaveLength(12));
COPIES.forEach(({ from, to, name }) => {
  // The build machine only has the app.
  (fs.existsSync(from) && fs.existsSync(path.dirname(to)) ? test : test.skip)(name, () => {
    expect(read(to)).toBe(read(from));
  });
});

test('every sound the table asks for is one the app has', () => {
  // (The sound files themselves are checked in carromSounds.test.ts.)
  const hook = read(path.join(APP, 'src/lib/carrom/useCarromAudio.ts'));
  const events: [string, any][] = [
    ['shot', { shot: { power: 500 } }],
    ['shot', { shot: { power: 900 } }],
    ['hit', { speed: 500 }],
    ['hit', { speed: 1000 }],
    ['hit', { speed: 2000 }],
    ['hit', { speed: 2000, count: 30 }],
    ['wall', { speed: 500 }],
    ['pocket', { kind: 'w' }],
    ['pocket', { kind: 'q' }],
    ['outcome', { outcome: { foul: 'striker' } }],
    ['outcome', { outcome: { foul: null, queen: 'covered', potted: [3], winner: null } }],
    ['turn', { seat: 0, again: false }],
    ['start', {}],
    ['rematch_offer', { seat: 1 }],
  ];
  const names = events.map(([kind, detail]) => soundFor(kind, detail, { me: 0, withPerson: true })![0]);
  [...names, 'win', 'lose', 'offer', 'click', 'error', 'place'].forEach((name) => expect(hook).toContain(`/${name}.wav`));
});

test('the computer thinks in short stretches, and can be told to stop', async () => {
  // The first shot needs no thought, so the pieces lie around already.
  const table = playShot(newTable('classic', ['w', 'b']), { x: 500, dx: 137, dy: -9999, power: 1000 }).table!;
  let turns = 0;
  const counting = setInterval(() => (turns += 1), 0);
  // A clock of its own: a fast computer thinks it all through in a few real slices.
  let clock = 0;
  const thinking = thinkAhead(table, 'hard', { sliceMs: 7, now: () => (clock += 7) });
  const shot = (await thinking.promise)!;
  clearInterval(counting);
  expect(shotProblem(table.pieces, table.turn, shot)).toBeNull();
  // The timer beside it got its turn again and again: so does the screen.
  expect(turns).toBeGreaterThan(5);

  const stopped = thinkAhead(table, 'hard', { sliceMs: 7 });
  stopped.cancel();
  expect(await stopped.promise).toBeNull();
}, 60000);
