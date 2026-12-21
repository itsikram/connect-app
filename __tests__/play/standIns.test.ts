// The files that take another file's place in the Google Play version. The
// type check only sees the originals, so a missing export would not show up
// before the app crashes on a phone.
import fs from 'fs';
import path from 'path';

const { LEFT_OUT_SCREENS, ROOT, playFile, withStore } = require('../../scripts/play/storeBuild');

const SRC = path.join(ROOT, 'src');
const relative = (file: string) => path.relative(ROOT, file).replace(/\\/g, '/');
const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return /(?<!\.d)\.tsx?$/.test(entry.name) ? [full] : [];
  });
const files = [...sources(SRC), path.join(ROOT, 'App.tsx')];
const standIns = files.filter((file) => /\.play\.tsx?$/.test(file));
const text = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

/** The source file a relative import leads to. */
const target = (from: string, request: string) => {
  const base = path.resolve(path.dirname(from), request);
  return [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')].find((file) =>
    fs.existsSync(file),
  );
};

/** Every value (not type) a file imports from the app's own files. */
const imports = (file: string) =>
  [...text(file).matchAll(/^import\s+(?!type\s)([^;'"]+?)\s+from\s+['"](\.[^'"]+)['"]/gm)].flatMap(
    ([, what, request]) => {
      const to = target(file, request);
      if (!to) return [];
      const named = what.match(/\{([\s\S]*)\}/)?.[1] ?? '';
      const names = named
        .split(',')
        .map((name) => name.trim())
        .filter((name) => name && !name.startsWith('type '))
        .map((name) => name.split(/\s+as\s+/)[0]);
      if (!/^[{*]/.test(what.trim())) names.push('default');
      return names.map((name) => ({ to, name }));
    },
  );

test('every left-out screen and every original of a stand-in exists', () => {
  for (const screen of LEFT_OUT_SCREENS) expect([screen, fs.existsSync(path.join(ROOT, screen))]).toEqual([screen, true]);
  expect(standIns.length).toBeGreaterThanOrEqual(8);
  for (const file of standIns) {
    const original = ['ts', 'tsx'].map((ext) => file.replace(/\.play\.tsx?$/, `.${ext}`)).find((f) => fs.existsSync(f));
    expect([relative(file), Boolean(original)]).toEqual([relative(file), true]);
    expect(playFile(original)).toBe(file);
  }
});

test('stand-ins have everything the rest of the Play version takes from them', () => {
  // Everything reachable from App.tsx, the way the bundler sees it.
  const seen = new Set<string>();
  const queue = [path.join(ROOT, 'App.tsx')];
  const missing: string[] = [];
  while (queue.length) {
    const file = playFile(queue.pop()!);
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, request] of text(file).matchAll(/(?:from|import\(|require\(|import)\s*['"](\.[^'"]+)['"]/g)) {
      const to = target(file, request);
      if (to) queue.push(to);
    }
    for (const { to, name } of imports(file)) {
      const used = playFile(to);
      if (used === to || LEFT_OUT_SCREENS.has(relative(to))) continue;
      const source = text(used);
      const found =
        name === 'default'
          ? /export default /.test(source)
          : new RegExp(`export (?:const|function|async function|type|interface) ${name}\\b`).test(source) ||
            new RegExp(`export (?:type )?\\{[^}]*\\b${name}\\b`).test(source);
      if (!found) missing.push(`${relative(used)} has no ${name} for ${relative(file)}`);
    }
  }
  expect(seen.size).toBeGreaterThan(200);
  expect(missing).toEqual([]);

  // And none of the banned code is reachable.
  const reachable = [...seen].map(relative);
  for (const banned of [
    'src/lib/vpnProxy.ts',
    'src/lib/adBlock.ts',
    'src/lib/fbDownload.ts',
    'src/lib/bpCuffNative.ts',
    'src/lib/ytDownload.ts',
    'src/lib/ytDownloadManager.ts',
    'src/lib/appUpdate.ts',
    'src/screens/YouTubeScreen.tsx',
    'src/screens/WalletScreen.tsx',
    'src/screens/recovery/Coach.tsx',
  ]) {
    expect(fs.existsSync(path.join(ROOT, banned))).toBe(true);
    expect(reachable).not.toContain(banned);
  }
});

test('only the Play build changes how files are found', () => {
  const config = { resolver: {}, cacheVersion: 'x' };
  expect(withStore(config, 'website')).toBe(config);
  const play = withStore(config, 'play');
  expect(play.cacheVersion).toBe('x-play');
  const context = { resolveRequest: (_: unknown, name: string) => ({ type: 'sourceFile', filePath: path.join(ROOT, name) }) };
  const find = (name: string) => relative(play.resolver.resolveRequest(context, name, 'android').filePath);
  expect(find('src/screens/WalletScreen.tsx')).toBe('src/screens/NotInPlayVersion.tsx');
  expect(find('src/config/store.ts')).toBe('src/config/store.play.ts');
  expect(find('src/lib/api.ts')).toBe('src/lib/api.ts');
  expect(find('node_modules/react/index.js')).toBe('node_modules/react/index.js');
  const empty = { resolveRequest: () => ({ type: 'empty' }) };
  expect(play.resolver.resolveRequest(empty, 'fs', 'android')).toEqual({ type: 'empty' });
});
