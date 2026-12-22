jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

import { makeShuffleOrder, stepIndex } from '../src/lib/playerSettings';

describe('shuffle order', () => {
  it('holds every song once and starts with the one playing', () => {
    for (let length = 1; length < 9; length += 1) {
      for (let first = 0; first < length; first += 1) {
        const order = makeShuffleOrder(length, first);
        expect(order[0]).toBe(first);
        expect([...order].sort((a, b) => a - b)).toEqual([...Array(length).keys()]);
      }
    }
  });
});

describe('stepIndex', () => {
  it('goes through the list in order', () => {
    expect(stepIndex(3, 0, 1, false)).toBe(1);
    expect(stepIndex(3, 2, 1, false)).toBe(-1);
    expect(stepIndex(3, 2, 1, true)).toBe(0);
    expect(stepIndex(3, 0, -1, true)).toBe(2);
    expect(stepIndex(0, 0, 1, true)).toBe(-1);
  });

  it('follows the shuffle order and stops after its last song', () => {
    const order = [2, 0, 1];
    const played = [order[0]];
    let current = order[0];
    for (;;) {
      current = stepIndex(3, current, 1, false, order);
      if (current < 0) break;
      played.push(current);
    }
    expect(played).toEqual(order);
    expect(stepIndex(3, 1, 1, true, order)).toBe(2);
    expect(stepIndex(3, 2, -1, true, order)).toBe(1);
  });

  it('ignores an order of the wrong length', () => {
    expect(stepIndex(4, 1, 1, false, [2, 0, 1])).toBe(2);
  });
});
