/** The rules and shared modules in the app are the server's and the website's own files. */
declare const __dirname: string;
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const app = path.join(__dirname, '..');

test('every shared file is the same as where it comes from', () => {
  const out = execFileSync('node', [path.join(app, 'scripts/sync-parlor.js'), '--check'], { encoding: 'utf8' });
  expect(out.trim()).toBe('all copies are up to date');
});

test('every sound a game plays has its file', () => {
  const { GAME_SOUNDS } = require('../src/lib/parlor/sounds');
  Object.entries(GAME_SOUNDS as Record<string, string[]>).forEach(([game, names]) =>
    names.forEach((name) => {
      const file = path.join(app, `src/assets/sounds/parlor/${game}_${name}.wav`);
      expect(fs.readFileSync(file).subarray(0, 4).toString()).toBe('RIFF');
    }),
  );
});

test('the assistant opens and invites to each game, by the names the server offers', async () => {
  const { parseFastCommand } = require('../src/services/agentFastCommand');
  const said: [string, string][] = [
    ['play chor police', 'start_chor_police'],
    ['চোর পুলিশ খেলবো', 'start_chor_police'],
    ['open call break', 'start_call_break'],
    ['call bridge khelbo', 'start_call_break'],
    ['play 8 ball pool', 'start_pool'],
    ["let's play eight ball", 'start_pool'],
  ];
  said.forEach(([text, action]) => expect(parseFastCommand(text)?.action).toBe(action));
});
