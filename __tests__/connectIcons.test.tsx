import React from 'react';
import renderer, { act } from 'react-test-renderer';
import Svg, { Path } from 'react-native-svg';
import { FontAwesome5, Ionicons, MaterialIcons } from '../src/components/icons/ConnectIcon';
import { APP_NAMES, COMMUNITY_NAMES, CONNECT_ICONS, FA_NAMES } from '../src/components/icons/connectIcons';
import { EmojiReact, ReactIcon } from '../src/components/post/ReactIcons';

// The test renderer has no native views, so motion runs on the JS driver here.
jest.mock('react-native/src/private/animated/NativeAnimatedHelper', () => {
  const actual = jest.requireActual('react-native/src/private/animated/NativeAnimatedHelper');
  const helper = actual.default || actual;
  helper.shouldUseNativeDriver = () => false;
  return actual;
});

declare const require: any;
declare const __dirname: string;
const fs = require('fs');
const path = require('path');
const { connectIconFile, withConnectIcons } = require('../scripts/connect-icons/resolver');

jest.mock('@expo/vector-icons/MaterialIcons', () => ({ __esModule: true, default: 'MaterialPack' }), { virtual: true });
jest.mock('@expo/vector-icons/FontAwesome5', () => ({ __esModule: true, default: 'FontAwesomePack' }), { virtual: true });

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const glyphs = (set: string) =>
  JSON.parse(
    fs.readFileSync(
      path.join(ROOT, `node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/${set}.json`),
      'utf8',
    ),
  );
const BRANDS = ['facebook', 'android', 'apple', 'google'];

const draw = (element: React.ReactElement) => {
  let tree: any;
  act(() => {
    tree = renderer.create(element);
  });
  return tree.root;
};

const sources = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry: any) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'assets' || entry.name === 'icons' ? [] : sources(file);
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });
// Names given to an icon: name="x", name={a ? 'x' : 'y'}, icon: 'x', icon="x".
const askedFor = (code: string) =>
  [...code.matchAll(/\b(?:name|icon|iconName)\s*[=:]\s*(?:["']([a-z0-9-]+)["']|\{([^{}]*)\})/g)].flatMap(m =>
    m[1] ? [m[1]] : [...m[2].matchAll(/["']([a-z0-9-]+)["']/g)].map(n => n[1]),
  );

test('every icon the screens ask for is drawn by us', () => {
  const material = glyphs('MaterialIcons');
  const community = glyphs('MaterialCommunityIcons');
  const missing = new Set<string>();
  sources(SRC).forEach(file => {
    const code = fs.readFileSync(file, 'utf8');
    const place = path.relative(SRC, file);
    if (/screens.(fitness|recovery)./.test(file)) {
      askedFor(code).filter(n => n in community && !COMMUNITY_NAMES[n]).forEach(n => missing.add(`${n} (${place})`));
    } else if (/vector-icons|Icon/.test(code)) {
      askedFor(code)
        .filter(n => n in material && !APP_NAMES[n] && !FA_NAMES[n] && !BRANDS.includes(n))
        .forEach(n => missing.add(`${n} (${place})`));
    }
  });
  expect([...missing]).toEqual([]);
});

test('every name leads to a drawing', () => {
  [APP_NAMES, COMMUNITY_NAMES, FA_NAMES].forEach(names =>
    Object.values(names).forEach(icon => expect(CONNECT_ICONS[icon]).toBeTruthy()),
  );
});

test('carrom has its drawing in every set the app asks', () => {
  [APP_NAMES, COMMUNITY_NAMES, FA_NAMES].forEach(names => expect(names.carrom).toBe('carrom'));
  // The board, the piece in the middle, and the four pockets.
  expect(Object.keys(CONNECT_ICONS.carrom)).toEqual(['b', 's', 'f']);
});

test('an icon takes its size and colour from its props or its style', () => {
  const byProps = draw(<MaterialIcons name="home" size={22} color="#fff" style={{ marginLeft: 4, textAlign: 'center' }} />);
  expect(byProps.findByType(Svg).props).toMatchObject({ width: 22, height: 22, style: { marginLeft: 4 } });
  expect(byProps.findAllByType(Path)[0].props).toMatchObject({ fill: '#fff', stroke: '#fff' });
  const byStyle = draw(<Ionicons name="chevron-back" style={{ fontSize: 30, color: 'red' }} />);
  expect(byStyle.findByType(Svg).props.width).toBe(30);
  expect(byStyle.findAllByType(Path)[0].props.stroke).toBe('red');
});

test('brand logos and names without a drawing come from the pack', () => {
  const unknown = draw(<MaterialIcons name="facebook" size={20} color="blue" />);
  expect(unknown.findByType('MaterialPack').props).toMatchObject({ name: 'facebook', size: 20, color: 'blue' });
  const brand = draw(<FontAwesome5 name="youtube" size={20} brand />);
  expect(brand.findByType('FontAwesomePack').props).toMatchObject({ name: 'youtube', brand: true });
  expect(draw(<FontAwesome5 name="cog" size={20} solid />).findAllByType(Svg)).toHaveLength(1);
});

test("the app's screens get our icons, libraries and the sets keep the pack", () => {
  const of = (from: string, name: string) => {
    const file = connectIconFile(ROOT, path.join(ROOT, from), name);
    return file && path.relative(SRC, file).split(path.sep).join('/');
  };
  expect(of('src/screens/Home.tsx', 'react-native-vector-icons/MaterialIcons')).toBe('components/icons/MaterialIcons.ts');
  expect(of('src/screens/Home.tsx', '@expo/vector-icons/Ionicons')).toBe('components/icons/Ionicons.ts');
  expect(of('App.tsx', '@expo/vector-icons')).toBe('components/icons/ConnectIcon.tsx');
  expect(of('src/components/icons/ConnectIcon.tsx', '@expo/vector-icons/MaterialIcons')).toBeNull();
  expect(of('node_modules/lib/index.js', '@expo/vector-icons')).toBeNull();
  expect(of('src/screens/Home.tsx', 'react-native')).toBeNull();
  ['MaterialIcons', 'Ionicons', 'MaterialCommunityIcons', 'FontAwesome5'].forEach(set =>
    expect(fs.existsSync(path.join(SRC, `components/icons/${set}.ts`))).toBe(true),
  );
  const asked: string[] = [];
  const config = withConnectIcons({ resolver: { resolveRequest: (_c: any, name: string) => asked.push(name) } }, ROOT);
  const context = { originModulePath: path.join(ROOT, 'src/a.tsx') };
  expect(config.resolver.resolveRequest(context, '@expo/vector-icons', 'android').type).toBe('sourceFile');
  config.resolver.resolveRequest(context, 'react', 'android');
  expect(asked).toEqual(['react']);
});

test('chat reactions we have a drawing for show it, other emoji stay', () => {
  expect(draw(<EmojiReact emoji="❤️" size={15} />).findByType(ReactIcon).props).toMatchObject({ type: 'love', size: 15 });
  expect(draw(<EmojiReact emoji="🙏" />).findAllByType(ReactIcon)).toHaveLength(0);
});

describe('icon motion', () => {
  const { Animated } = require('react-native');
  const { ICON_MOTIONS, ICON_MOTION_OF } = require('../src/components/icons/connectIcons');
  const { iconMotionOf } = require('../src/components/icons/ConnectIcon');

  test('every drawing has a motion that exists, or none on purpose', () => {
    Object.keys(CONNECT_ICONS).forEach(name => {
      const motion = ICON_MOTION_OF[name];
      if (motion !== null) expect([name, !!ICON_MOTIONS[motion ?? 'pop']]).toEqual([name, true]);
    });
    expect(iconMotionOf('bell')).toBe(ICON_MOTIONS.ring);
    expect(iconMotionOf('spinner')).toBeNull();
  });

  test('an icon stays a plain drawing until it changes, then moves once', () => {
    let tree: any;
    act(() => {
      tree = renderer.create(<MaterialIcons name="notifications-none" size={24} color="#000" />);
    });
    expect(tree.root.findAllByType(Animated.View)).toHaveLength(0);
    act(() => tree.update(<MaterialIcons name="notifications" size={24} color="#000" />));
    expect(tree.root.findAllByType(Animated.View).length).toBeGreaterThan(0);
    // A new colour alone (say, the theme) does not move it again.
    act(() => tree.unmount());
  });
});
