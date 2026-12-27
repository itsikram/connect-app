// Copies the parts of carrom that the website, the server and the app share, so
// a shot ends the same way everywhere:
//   server/sockets/carrom/{physics,rules}.js                 -> web/src/pages/carrom/lib/ and src/lib/carrom/
//   server/sockets/carrom/core.js                            -> src/lib/carrom/core.js
//   web/src/pages/carrom/lib/{bot,tableFeed,art,words}.js    -> src/lib/carrom/
//   web/src/pages/carrom/lib/sounds.js                       -> scripts/carrom-sounds.mjs
// (core.js runs on the phone that hosts a nearby game.)
//
// Run: node scripts/sync-carrom.js [folder that holds web/ and server/]
//      node scripts/sync-carrom.js --check   only says whether a copy is out of date
// Then, if sounds.js changed: node scripts/generate-carrom-sounds.mjs
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const check = args.includes('--check');
const root = path.resolve(args.find((arg) => !arg.startsWith('--')) || path.join(__dirname, '../..'));
const app = path.join(__dirname, '..');

const FILES = [
  ['server/sockets/carrom/physics.js', 'web/src/pages/carrom/lib/physics.js', root],
  ['server/sockets/carrom/rules.js', 'web/src/pages/carrom/lib/rules.js', root],
  ['server/sockets/carrom/physics.js', 'src/lib/carrom/physics.js'],
  ['server/sockets/carrom/rules.js', 'src/lib/carrom/rules.js'],
  ['server/sockets/carrom/core.js', 'src/lib/carrom/core.js'],
  ['web/src/pages/carrom/lib/bot.js', 'src/lib/carrom/bot.js'],
  ['web/src/pages/carrom/lib/tableFeed.js', 'src/lib/carrom/tableFeed.js'],
  ['web/src/pages/carrom/lib/art.js', 'src/lib/carrom/art.js'],
  ['web/src/pages/carrom/lib/words.js', 'src/lib/carrom/words.js'],
  ['web/src/pages/carrom/lib/sounds.js', 'scripts/carrom-sounds.mjs'],
];

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

let stale = 0;
for (const [from, to, base = app] of FILES) {
  const text = read(path.join(root, from));
  const target = path.join(base, to);
  const same = fs.existsSync(target) && read(target) === text;
  if (same) continue;
  stale += 1;
  if (!check) fs.writeFileSync(target, text);
  console.log(`${check ? 'out of date' : 'wrote'}: ${to}`);
}
if (!stale) console.log('all copies are up to date');
if (check && stale) process.exitCode = 1;
