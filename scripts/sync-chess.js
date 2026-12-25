// Copies the parts of chess that the website, the server and the app share, so
// all three play by the same code:
//   web/src/pages/chess/lib/{engine,boardFeed,pieces}.js -> src/lib/chess/
//   web/src/pages/chess/lib/sounds.js                    -> scripts/chess-sounds.mjs
//   server/sockets/chess/core.js                         -> src/lib/chess/core.js
// (core.js runs on the phone that hosts a nearby game.)
//
// Run: node scripts/sync-chess.js [folder that holds web/ and server/]
//      node scripts/sync-chess.js --check   only says whether a copy is out of date
// Then, if sounds.js changed: node scripts/generate-chess-sounds.mjs
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const check = args.includes('--check');
const root = path.resolve(args.find((arg) => !arg.startsWith('--')) || path.join(__dirname, '../..'));
const app = path.join(__dirname, '..');

const FILES = [
  ['web/src/pages/chess/lib/engine.js', 'src/lib/chess/engine.js'],
  ['web/src/pages/chess/lib/boardFeed.js', 'src/lib/chess/boardFeed.js'],
  ['web/src/pages/chess/lib/pieces.js', 'src/lib/chess/pieces.js'],
  ['web/src/pages/chess/lib/sounds.js', 'scripts/chess-sounds.mjs'],
  ['server/sockets/chess/core.js', 'src/lib/chess/core.js'],
];

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

let stale = 0;
for (const [from, to] of FILES) {
  const text = read(path.join(root, from));
  const target = path.join(app, to);
  const same = fs.existsSync(target) && read(target) === text;
  if (same) continue;
  stale += 1;
  if (!check) fs.writeFileSync(target, text);
  console.log(`${check ? 'out of date' : 'wrote'}: ${to}`);
}
if (!stale) console.log('all copies are up to date');
if (check && stale) process.exitCode = 1;
