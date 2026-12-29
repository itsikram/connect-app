// Copies what Chor Police, Call Break and 8 Ball Pool share between the server,
// the website and the app, so a move means the same everywhere:
//   server/sockets/parlor/{core,police,callbreak,pool,poolPhysics}.js -> web/src/pages/parlor/lib/ and src/lib/parlor/
//   web/src/pages/parlor/lib/{device,poolBot,cards,words,sounds}.js   -> src/lib/parlor/
//   web/src/utils/gameSounds/{kit,heard,pool}.js                      -> src/lib/gameSounds/
//
// Run: node scripts/sync-parlor.js [folder that holds web/ and server/]
//      node scripts/sync-parlor.js --check   only says whether a copy is out of date
// Then, if sounds.js changed: node scripts/generate-parlor-sounds.mjs,
// and if a file of gameSounds changed: node scripts/generate-game-sounds.js
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const check = args.includes('--check');
const root = path.resolve(args.find((arg) => !arg.startsWith('--')) || path.join(__dirname, '../..'));
const app = path.join(__dirname, '..');

const SERVER = 'server/sockets/parlor';
const WEB = 'web/src/pages/parlor/lib';
const APP = 'src/lib/parlor';

const FILES = [];
['core', 'police', 'callbreak', 'pool', 'poolPhysics'].forEach((name) => {
  FILES.push([`${SERVER}/${name}.js`, `${WEB}/${name}.js`, root]);
  FILES.push([`${SERVER}/${name}.js`, `${APP}/${name}.js`, app]);
});
['device', 'poolBot', 'cards', 'words', 'sounds'].forEach((name) => {
  FILES.push([`${WEB}/${name}.js`, `${APP}/${name}.js`, app]);
});
['kit', 'heard', 'pool'].forEach((name) => {
  FILES.push([`web/src/utils/gameSounds/${name}.js`, `src/lib/gameSounds/${name}.js`, app]);
});

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

let stale = 0;
for (const [from, to, base] of FILES) {
  const source = path.join(root, from);
  if (!fs.existsSync(source)) {
    console.log(`missing: ${from}`);
    if (check) process.exitCode = 1;
    continue;
  }
  const text = read(source);
  const target = path.join(base, to);
  if (fs.existsSync(target) && read(target) === text) continue;
  stale += 1;
  if (!check) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  console.log(`${check ? 'out of date' : 'wrote'}: ${to}`);
}
if (!stale) console.log('all copies are up to date');
if (check && stale) process.exitCode = 1;
