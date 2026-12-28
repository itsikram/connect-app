// Draws the icons of the home screen widgets from Connect's own icon set
// (src/components/icons/connectIcons.ts), for both phones:
//   Android  android/app/src/main/res/drawable/assistant_ic_*.xml
//   iPhone   modules/connect-assistant-widget/widget/Assets.xcassets/*.imageset
//
//   node scripts/assistant-widget-icons.js
//
// Run it again after one of these icons changed. Do not edit the results.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const ICONS = {
  sparkles: 'sparkles',
  mic: 'microphone',
  message: 'message',
  call: 'phone',
  updates: 'bell',
  tasks: 'check-circle',
  // The lists inside the widget, and Android's ask window.
  back: 'chevron-left',
  refresh: 'redo',
  circle: 'circle',
  add: 'plus',
  send: 'paper-plane',
  close: 'close',
  open: 'external-link',
  // The Notes, Health, Ludo and Music widgets.
  note: 'sticky-note',
  health: 'heart-pulse',
  drop: 'drop',
  steps: 'footsteps',
  sleep: 'moon',
  fire: 'fire',
  weight: 'weight',
  dice: 'dice',
  music: 'music',
  play: 'play',
  pause: 'pause',
  next: 'next',
  prev: 'prev',
  trash: 'trash',
  check: 'check',
};

const source = fs.readFileSync(path.join(root, 'src/components/icons/connectIcons.ts'), 'utf8');
const number = name => Number(source.match(new RegExp(`export const ${name} = ([\\d.]+)`))[1]);
const STROKE = number('STROKE');
const TINT = number('TINT');
const glyph = name => {
  const line = source.match(new RegExp(`^  '${name}': (\\{.*\\}),$`, 'm'));
  if (!line) throw new Error(`No drawing called ${name} in connectIcons.ts`);
  const part = key => (line[1].match(new RegExp(`\\b${key}: '([^']*)'`)) || [])[1];
  return { body: part('b'), lines: part('s'), filled: part('f') };
};

const androidPath = (data, attributes) =>
  `    <path\n${Object.entries(attributes)
    .map(([key, value]) => `        android:${key}="${value}"\n`)
    .join('')}        android:pathData="${data}" />\n`;
const LINE = {
  strokeColor: '#FFFFFFFF',
  strokeWidth: STROKE,
  strokeLineCap: 'round',
  strokeLineJoin: 'round',
};
const androidVector = ({ body, lines, filled }) =>
  `<?xml version="1.0" encoding="utf-8"?>
<!-- Made by scripts/assistant-widget-icons.js. Do not edit. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
${body ? androidPath(body, { fillColor: '#FFFFFFFF', fillAlpha: TINT, ...LINE }) : ''}${
    lines ? androidPath(lines, LINE) : ''
  }${filled ? androidPath(filled, { fillColor: '#FFFFFFFF' }) : ''}</vector>
`;

const stroke = `stroke="#000" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round"`;
const svg = ({ body, lines, filled }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${
    body ? `<path d="${body}" fill="#000" fill-opacity="${TINT}" ${stroke}/>` : ''
  }${lines ? `<path d="${lines}" fill="none" ${stroke}/>` : ''}${
    filled ? `<path d="${filled}" fill="#000"/>` : ''
  }</svg>\n`;

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const info = { author: 'xcode', version: 1 };
const drawables = path.join(root, 'android/app/src/main/res/drawable');
const assets = path.join(root, 'modules/connect-assistant-widget/widget/Assets.xcassets');

write(path.join(assets, 'Contents.json'), json({ info }));
for (const [name, icon] of Object.entries(ICONS)) {
  const drawing = glyph(icon);
  write(path.join(drawables, `assistant_ic_${name}.xml`), androidVector(drawing));
  const set = path.join(assets, `${name}.imageset`);
  write(path.join(set, `${name}.svg`), svg(drawing));
  write(
    path.join(set, 'Contents.json'),
    json({
      images: [{ filename: `${name}.svg`, idiom: 'universal' }],
      info,
      properties: { 'preserves-vector-representation': true, 'template-rendering-intent': 'template' },
    }),
  );
}
console.log(`${Object.keys(ICONS).length} icons written for Android and iPhone.`);
