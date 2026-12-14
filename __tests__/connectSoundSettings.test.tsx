// The chat User info "Sounds for …" card: shows both pickers, marks the
// current choices, and saves a pick for this connection.
import React from 'react';
import renderer, { act } from 'react-test-renderer';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) },
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/contexts/ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      primary: '#29b1a9',
      surface: { secondary: '#222' },
      border: { primary: '#333' },
      text: { primary: '#fff', secondary: '#aaa' },
    },
  }),
}));
jest.mock('../src/contexts/SettingsContext', () => ({
  useSettings: () => ({ settings: { ringtone: '3' } }),
}));
const mockPlay = jest.fn(async (..._args: unknown[]) => {});
jest.mock('../src/lib/connectSounds', () => ({
  ...jest.requireActual('../src/utils/connectSoundIds'),
  playSoundPreview: (...args: unknown[]) => mockPlay(...args),
  stopSoundPreview: jest.fn(async () => {}),
}));
jest.mock('../src/lib/ringtoneAssets', () => ({
  RINGTONE_OPTIONS: [
    { label: 'Default Ringtone', value: '1' },
    { label: 'Phone ringtone bells', value: '2' },
    { label: 'Telephone Ringtone', value: '3' },
    { label: 'Telephone Ringtone 2', value: '4' },
    { label: 'Phone ringtone office', value: '5' },
  ],
  normalizeRingtoneId: (v: unknown) => String(Number(v) || 1),
}));

import ConnectSoundSettings from '../src/components/ConnectSoundSettings';
import { DEFAULT_CONNECT_CHAT_SETTINGS } from '../src/utils/chatThemes';

const option = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.find(
    (node) =>
      node.props.accessibilityRole === 'radio' &&
      typeof node.props.onPress === 'function' &&
      (node.props.accessibilityLabel === label || String(node.props.accessibilityLabel).startsWith(`${label}, `)),
  );

test('shows the pickers and saves picks for this connection', async () => {
  const updateSettings = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <ConnectSoundSettings
        connectName="Rafi Ahmed"
        settings={{ ...DEFAULT_CONNECT_CHAT_SETTINGS, ringtone: null, notificationSound: 'pop' }}
        updateSettings={updateSettings}
      />,
    );
  });

  const texts = tree.root
    .findAll((node) => (node.type as unknown) === 'Text')
    .map((node) => node.children.filter((c) => typeof c === 'string').join(''));
  expect(texts).toContain('Sounds for Rafi');
  // "My default" shows the account ringtone (3).
  expect(option(tree, 'My default').props.accessibilityLabel).toBe('My default, Telephone Ringtone');
  expect(option(tree, 'My default').props.accessibilityState).toEqual({ selected: true });
  expect(option(tree, 'Pop').props.accessibilityState).toEqual({ selected: true });

  await act(async () => {
    option(tree, 'Phone ringtone office').props.onPress();
  });
  expect(updateSettings).toHaveBeenLastCalledWith({ ringtone: 5 });
  expect(mockPlay).toHaveBeenLastCalledWith('ringtone', '5', expect.any(Function));

  await act(async () => {
    option(tree, 'Bell').props.onPress();
  });
  expect(updateSettings).toHaveBeenLastCalledWith({ notificationSound: 'bell' });
  expect(mockPlay).toHaveBeenLastCalledWith('message', 'bell', expect.any(Function));

  await act(async () => {
    option(tree, 'Default').props.onPress();
  });
  expect(updateSettings).toHaveBeenLastCalledWith({ notificationSound: null });
});
