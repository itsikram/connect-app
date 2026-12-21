import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { ChatReactIcon, REACT_TYPES } from '../src/components/post/ReactIcons';
import { REACT_ART } from '../src/components/post/reactArt';
import { QUICK_REACTION_PRESETS } from '../src/utils/chatThemes';

const drawsAsText = (emoji: string) => {
  let tree: any;
  act(() => {
    tree = renderer.create(<ChatReactIcon emoji={emoji} />);
  });
  const found = tree.root.findAllByType(Text).length > 0;
  act(() => tree.unmount());
  return found;
};

test('every reaction has a drawing', () => {
  REACT_TYPES.forEach(type => expect(REACT_ART[type]).toBeTruthy());
});

test('every reaction offered on a chat message is drawn, other emoji stay emoji', () => {
  QUICK_REACTION_PRESETS.slice(0, 8).forEach(emoji => expect([emoji, drawsAsText(emoji)]).toEqual([emoji, false]));
  expect(drawsAsText('🙏')).toBe(true);
});
