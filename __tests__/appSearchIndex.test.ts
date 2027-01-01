// The header search's own list: it knows every Menu tile, everything in it can
// be opened, and people find things by the words they use for them.
import fs from 'fs';
import path from 'path';
import { APP_SEARCH_ITEMS, availableAppSearchItems } from '../src/data/appSearchIndex';
import { SETTINGS_SECTIONS } from '../src/components/settings/sections';
import { searchAppItems, suggestAppItems } from '../src/utils/appSearch';
import { CONNECT_ICONS, FA_NAMES } from '../src/components/icons/connectIcons';

const read = (file: string) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const menu = read('src/screens/Menu.tsx');
const app = read('App.tsx');
const everything = availableAppSearchItems('android', {
  walletEnabled: true,
  recoveryEnabled: true,
  bugReports: true,
  subscriptionEnabled: true,
  assistantWidgets: true,
});
const find = (query: string) => searchAppItems(everything, query).map((item) => item.label);

it('has an id, a name, a line under it and an icon the app has, for each item', () => {
  const icons = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/FontAwesome5Free_meta.json');
  const ids = APP_SEARCH_ITEMS.map((item) => item.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const item of APP_SEARCH_ITEMS) {
    expect(item.label && item.hint && item.colors.length === 2).toBeTruthy();
    // A brand's logo comes from the icon pack, every other icon is one of ours.
    const drawn = item.brand ? icons.brands.includes(item.faIcon) : FA_NAMES[item.faIcon] in CONNECT_ICONS;
    expect([item.id, drawn]).toEqual([item.id, true]);
    expect([item.id, Boolean(item.target) !== Boolean(item.action)]).toEqual([item.id, true]);
  }
});

it('knows every tile of the Menu, and opens the same page as the tile', () => {
  const sections = menu.slice(menu.indexOf('const SECTIONS'), menu.indexOf('const COMING_SOON_IDS'));
  const tiles = [...sections.matchAll(/ids: \[([^\]]*)\]/g)].flatMap((m) =>
    [...m[1].matchAll(/'([^']+)'/g)].map((id) => id[1]),
  );
  expect(tiles.length).toBeGreaterThan(30);
  const known = new Map(APP_SEARCH_ITEMS.filter((i) => i.id.startsWith('screen:')).map((i) => [i.id.slice(7), i]));
  expect(tiles.filter((id) => !known.has(id))).toEqual([]);

  const actions = menu.slice(menu.indexOf('const actions'), menu.indexOf('const isAvailable'));
  const pages = [...actions.matchAll(/^\s+'?([\w-]+)'?: menu\('(\w+)'\)/gm)];
  expect(pages.length).toBeGreaterThan(20);
  for (const [, id, page] of pages) {
    expect([id, known.get(id)?.target?.[1]?.screen]).toEqual([id, page]);
  }
});

it('only opens pages the app has', () => {
  const stackOf = (tab: string) => {
    const start = app.indexOf(`function ${tab}Stack()`);
    return app.slice(start, app.indexOf('</Stack.Navigator>', start));
  };
  for (const { id, target } of APP_SEARCH_ITEMS) {
    if (!target) continue;
    const [tab, options] = target;
    const page = String(options?.screen);
    expect([id, new RegExp(`name="${page}"`).test(stackOf(tab))]).toEqual([id, true]);
  }
});

it('knows every section of Settings', () => {
  for (const { id } of SETTINGS_SECTIONS) {
    const item = APP_SEARCH_ITEMS.find((entry) => entry.id === `settings:${id}`);
    expect(item?.target).toEqual(['Menu', { screen: 'Settings', initial: false, params: { tab: id } }]);
    expect(APP_SEARCH_ITEMS.some((entry) => entry.id.startsWith(`setting:${id}:`))).toBe(true);
  }
});

it('leaves out what this phone or the admin panel has switched off', () => {
  const labels = (os: string, flags = {}) => availableAppSearchItems(os, flags).map((item) => item.label);
  expect(labels('ios')).not.toContain('Ad blocker');
  expect(labels('ios')).toContain('Use less data');
  expect(labels('android')).not.toContain('Use less data');
  expect(labels('ios')).not.toContain('Full-screen call');
  expect(labels('ios')).not.toContain('Unlock with fingerprint or face');
  expect(labels('android')).toContain('Ad blocker');
  expect(labels('android')).not.toContain('Wallet');
  expect(labels('android')).not.toContain('Craving SOS');
  expect(labels('android', { walletEnabled: true })).toContain('Wallet');
  expect(labels('ios')).not.toContain('Home screen widgets');
  expect(labels('ios', { assistantWidgets: true })).toContain('Home screen widgets');
});

it('marks everything about recovery as private', () => {
  const recovery = APP_SEARCH_ITEMS.filter((item) => item.tile === 'recovery');
  expect(recovery).toHaveLength(8);
  expect(recovery.every((item) => item.private && item.flag === 'recoveryEnabled')).toBe(true);
});

it.each([
  ['dark mode', 'Theme'],
  ['how to change my password', 'Password'],
  ['ringtone', 'Ringtone'],
  ['widget', 'Home screen widgets'],
  ['notes widget', 'Home screen widgets'],
  ['health widget', 'Home screen widgets'],
  ['ludo widget', 'Home screen widgets'],
  ['music widget', 'Home screen widgets'],
  ['notes', 'Notes'],
  ['music', 'Media Player'],
  ['log out', 'Log out'],
  ['sign out', 'Log out'],
  ['bp', 'Blood pressure'],
  ['todo', 'Tasks'],
  ['calendar', 'Calendar'],
  ['google calendar', 'Google Calendar'],
  ['fingerprint', 'Unlock with fingerprint or face'],
  ['who can see my posts', 'Who can see your posts'],
  ['mic', 'Microphone permission'],
  ['clear cache', 'Clear temporary files'],
  ['delete account', 'Delete account'],
  ['battery', 'Background activity'],
  ['new post', 'Create post'],
  ['call', 'Voice and video calls'],
  ['ludu', 'Ludo'],
  ['chess', 'Chess'],
  ['carom', 'Carrom'],
  ['ক্যারম', 'Carrom'],
  ['পাসওয়ার্ড', 'Password'],
  ['বন্ধু', 'Connects'],
])('“%s” finds %s first', (query, label) => {
  expect(find(query)[0]).toBe(label);
});

it('leaves tags and people to the server', () => {
  expect(find('#theme')).toEqual([]);
  expect(find('@settings')).toEqual([]);
  expect(find('zzqqx')).toEqual([]);
});

it('looks only at names for a single letter', () => {
  expect(find('n').every((label) => label.toLowerCase().split(/[\s-]/).some((word) => word.startsWith('n')))).toBe(true);
});

it('suggests what a small typing mistake meant', () => {
  const near = (query: string) => suggestAppItems(everything, query).map((item) => item.label);
  expect(near('notificatons')[0]).toBe('Notifications');
  expect(near('pasword')[0]).toBe('Password');
  expect(near('langauge')).toContain('Voice language');
  expect(near('zzqqx')).toEqual([]);
});
