// Settings > Feed: order, topics, snoozed people and hidden posts each save
// at once, and a change the server refuses goes back.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockServer = { prefs: {} as any, fail: false, loadFails: false };
const mockPost = jest.fn(async (url: string, body: any): Promise<any> => {
  if (mockServer.fail) throw Object.assign(new Error('offline'), { response: undefined });
  if (url === '/feed/preferences') {
    if (body.order) mockServer.prefs.order = body.order;
    if (body.topics) mockServer.prefs.picked = body.topics;
    if (body.showHidden) mockServer.prefs.hiddenCount = 0;
    return { status: 200, data: { ...mockServer.prefs } };
  }
  if (url === '/feed/feedback' && body.action === 'unsnooze') {
    mockServer.prefs.snoozed = mockServer.prefs.snoozed.filter((p: any) => p._id !== body.authorId);
  }
  return { status: 200, data: { ok: true } };
});
const mockGet = jest.fn(async (_url: string): Promise<any> => {
  if (mockServer.loadFails) throw new Error('offline');
  return { status: 200, data: { ...mockServer.prefs } };
});
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: {
    post: (url: string, body: any) => mockPost(url, body),
    get: (url: string) => mockGet(url),
  },
}));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ colors: themes.dark, isDarkMode: true, currentTheme: 'dark' }) };
});
const mockToast = { showSuccess: jest.fn(), showError: jest.fn() };
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => mockToast }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/VoiceTextInput', () => 'VoiceTextInput');

import FeedSettings from '../src/components/settings/FeedSettings';
import { findSettingsSection, SETTINGS_SECTIONS } from '../src/components/settings/sections';

// The first render loads a lot of React Native; slow on a busy machine.
jest.setTimeout(60000);
let tree: renderer.ReactTestRenderer;
const open = async () => {
  await act(async () => {
    tree = renderer.create(<FeedSettings />);
  });
};
const find = (label: string) =>
  tree.root.findAll(n => n.props?.accessibilityLabel === label && n.props.onPress)[0];
const press = (label: string) => act(async () => { await find(label).props.onPress(); });
const text = () =>
  tree.root
    .findAll(n => (n.type as unknown) === 'Text')
    .map(n => [n.props.children].flat(Infinity).filter(c => typeof c === 'string' || typeof c === 'number').join(''))
    .join(' | ');

beforeEach(() => {
  jest.clearAllMocks();
  mockServer.fail = false;
  mockServer.loadFails = false;
  mockServer.prefs = {
    order: 'ranked',
    topics: [
      { key: 'sports', label: 'Sports' },
      { key: 'food', label: 'Food' },
      { key: 'tech', label: 'Technology' },
    ],
    picked: ['food'],
    learned: [{ key: 'tech', label: 'Technology' }],
    snoozed: [{ _id: 'p9', fullName: 'Rafi Khan', profilePic: null, until: '2027-01-17T10:00:00.000Z' }],
    hiddenCount: 3,
  };
});
afterEach(() => act(async () => tree?.unmount()));

it('is one of the settings sections, after Privacy', () => {
  const ids = SETTINGS_SECTIONS.map(item => item.id);
  expect(ids.indexOf('feed')).toBe(ids.indexOf('privacy') + 1);
  expect(findSettingsSection('feed')?.title).toBe('Feed');
});

it('shows what the server holds', async () => {
  await open();
  expect(mockGet).toHaveBeenCalledWith('/feed/preferences');
  expect(find('Best for you').props.accessibilityState).toEqual({ checked: true });
  expect(find('Food').props.accessibilityState).toEqual({ checked: true });
  expect(find('Sports').props.accessibilityState).toEqual({ checked: false });
  expect(text()).toContain('your feed also thinks you like: Technology.');
  expect(text()).toContain('Rafi Khan');
  expect(text()).toContain('Back in your feed on 17 Jan');
  expect(text()).toContain('3 hidden posts');
});

it('saves the order at once', async () => {
  await open();
  await press('Newest first');
  expect(mockPost).toHaveBeenLastCalledWith('/feed/preferences', { order: 'recent' });
  expect(find('Newest first').props.accessibilityState).toEqual({ checked: true });
});

it('adds and removes a topic, sending the whole choice', async () => {
  await open();
  await press('Sports');
  expect(mockPost).toHaveBeenLastCalledWith('/feed/preferences', { topics: ['food', 'sports'] });
  expect(find('Sports').props.accessibilityState).toEqual({ checked: true });
  await press('Food');
  expect(mockPost).toHaveBeenLastCalledWith('/feed/preferences', { topics: ['sports'] });
  expect(find('Food').props.accessibilityState).toEqual({ checked: false });
});

it('puts a refused change back and says so', async () => {
  await open();
  mockServer.fail = true;
  await press('Sports');
  expect(find('Sports').props.accessibilityState).toEqual({ checked: false });
  await press('Newest first');
  expect(find('Best for you').props.accessibilityState).toEqual({ checked: true });
  expect(mockToast.showError).toHaveBeenCalledTimes(2);
});

it('brings a snoozed person back', async () => {
  await open();
  await press('Show Rafi Khan again');
  expect(mockPost).toHaveBeenLastCalledWith('/feed/feedback', { action: 'unsnooze', authorId: 'p9' });
  expect(text()).not.toContain('Rafi Khan');
  expect(text()).toContain('Nobody is snoozed.');
});

it('shows hidden posts again, then has nothing left to show', async () => {
  await open();
  await press('Show hidden posts again');
  expect(mockPost).toHaveBeenLastCalledWith('/feed/preferences', { showHidden: true });
  expect(text()).toContain('No hidden posts');
  expect(find('Show hidden posts again').props.disabled).toBe(true);
});

it('offers to try again when loading fails', async () => {
  mockServer.loadFails = true;
  await open();
  expect(text()).toContain('Could not load your feed settings');
  mockServer.loadFails = false;
  await press('Try loading feed settings again');
  expect(find('Best for you').props.accessibilityState).toEqual({ checked: true });
});
