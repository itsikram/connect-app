import React from 'react';
import { StyleSheet } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import GamePage from '../src/components/GamePage';

let mockInsets = { top: 24, bottom: 0, left: 0, right: 0 };
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => mockInsets }));

const frame = () => {
  let tree: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<GamePage style={{ backgroundColor: 'black' }} />); });
  return StyleSheet.flatten((tree!.toJSON() as any).props.style);
};

test('leaves the top to the app, and the bottom too where the app keeps it free', () => {
  // Android: the app pads both, and its insets say so.
  expect(frame()).toEqual({ flex: 1, backgroundColor: 'black', paddingBottom: 0 });
  // iPhone: the line at the bottom of the screen is the game's own business.
  mockInsets = { top: 47, bottom: 34, left: 0, right: 0 };
  expect(frame()).toEqual({ flex: 1, backgroundColor: 'black', paddingBottom: 34 });
});

test('the game screens do not use the native frame, which would leave the gap twice', () => {
  for (const file of ['ChessGameScreen.tsx', 'CarromGameScreen.tsx', 'LudoGameSVG.tsx']) {
    expect(jest.requireActual('fs').readFileSync(`src/screens/${file}`, 'utf8')).not.toContain('SafeAreaView');
  }
});
