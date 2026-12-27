/**
 * The Ludo menu stays open underneath a game (React Navigation's push). Coming
 * back from "Save & exit" must show the game that was just saved.
 */
import React from 'react';
import renderer, { act } from 'react-test-renderer';

require('./ludo/expoMocks');
const { ClientContext } = require('./ludo/clientContext');

let mockFocused = true;
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: () => {},
  useIsFocused: () => mockFocused,
  useNavigation: () => ({ push: () => {}, goBack: () => {}, getState: () => null }),
  useRoute: () => ({ params: {} }),
}));

const LudoGameScreen = require('../src/screens/LudoGameScreen').default;

jest.setTimeout(60000);
const ME = 'a'.repeat(24);
const saved = { gameId: 'g-saved', status: 'paused', players: [{ name: 'Ana', profileId: ME, kind: 'human' }, { name: 'Computer 1', kind: 'bot' }], playerCount: 2, progress: 10, updatedAt: 1 };

// The menu's own animations stand still.
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('the menu asks for the saved games again when it comes back to the front', async () => {
  let games: any[] = [];
  const emit = jest.fn((event: string, _payload: any, ack?: (r: any) => void) => {
    if (event === 'ludo:games:get') ack?.({ ok: true, games });
  });
  const client = { profile: { _id: ME, fullName: 'Ana Test' }, notify: () => {} };
  const screen = () => (
    <ClientContext.Provider value={{ client, emit, on: () => {}, off: () => {}, isConnected: true }}>
      <LudoGameScreen />
    </ClientContext.Provider>
  );
  const asked = () => emit.mock.calls.filter(([event]) => event === 'ludo:games:get').length;
  let tree: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(screen()); });
  expect(asked()).toBe(1);
  const listed = () => tree.root.findAll((n) => n.props?.testID === 'ludo-game-g-saved').length > 0;
  expect(listed()).toBe(false);

  // A game opens on top, is saved, and the menu is back in front.
  mockFocused = false;
  await act(async () => { tree.update(screen()); });
  games = [saved];
  mockFocused = true;
  await act(async () => { tree.update(screen()); });
  expect(asked()).toBe(2);
  expect(listed()).toBe(true);
  act(() => tree.unmount());
});
