/** The board in Pass & play: a move or a turn of the board must not draw the pieces that stay where they are again. */
import React from 'react';
import { Animated } from 'react-native';
import { Board } from '../src/lib/chess/Board';
import { createBoardFeed } from '../src/lib/chess/boardFeed';

const TestRenderer = require('react-test-renderer');
const { act } = TestRenderer;

jest.useFakeTimers();

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const state = {
  gameId: 'g', epoch: 'e', version: 1, round: 1, status: 'playing', fen: START, turn: 'w', ply: 0, moves: [], lastMove: null, check: false,
};

test('a move draws one piece again, and turning the board none', () => {
  const feed = createBoardFeed();
  feed.push(state as any);
  const fixed = { size: 320, movable: 'w' as const, onMove: () => {}, bursts: [], onBurstDone: () => {}, result: null, shake: new Animated.Value(0), reduceMotion: true };
  const draw = (flipped: boolean) => <Board {...fixed} snapshot={feed.snapshot()} flipped={flipped} />;
  let view: any;
  act(() => {
    view = TestRenderer.create(draw(false));
  });
  // A component that is drawn again gets a new style list.
  const styles = (kind: string) =>
    new Map<string, unknown>(
      view.root
        .findAll((n: any) => typeof n.type === 'string' && String(n.props.testID || '').startsWith(`chess-${kind}-`))
        .map((n: any) => [n.props.testID, n.props.style]),
    );
  const drawnAgain = (kind: string, action: () => void) => {
    const before = styles(kind);
    act(action);
    return [...styles(kind)].filter(([id, style]) => before.get(id) !== style).map(([id]) => id);
  };
  expect(styles('piece').size).toBe(32);
  expect(styles('square').size).toBe(64);

  expect(drawnAgain('piece', () => view.update(draw(true)))).toEqual([]);
  expect(drawnAgain('square', () => view.update(draw(false)))).toEqual([]);
  expect(
    drawnAgain('piece', () => {
      feed.playLocal({ from: 'e2', to: 'e4' });
      view.update(draw(false));
    }),
  ).toEqual(['chess-piece-e4']);

  // The numbers follow the player's side.
  const words = () => view.root.findAll((n: any) => String(n.type) === 'Text').map((n: any) => n.props.children).join('');
  expect(words().startsWith('8a7b')).toBe(true);
  act(() => view.update(draw(true)));
  expect(words().startsWith('1h2g')).toBe(true);
  act(() => view.unmount());
  feed.dispose();
});
