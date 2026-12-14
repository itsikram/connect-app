// The Catch me up banner: button -> loading -> summary, and the error path.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text, TouchableOpacity } from 'react-native';

jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/services/chatCatchUpService', () => {
  class CatchUpError extends Error {}
  return { CatchUpError, summarizeUnreadChat: jest.fn() };
});

import CatchUpBanner from '../src/components/CatchUpBanner';
import { CatchUpError, summarizeUnreadChat } from '../src/services/chatCatchUpService';

const summarize = summarizeUnreadChat as jest.Mock;
const colors = {
  primary: '#29b1a9',
  text: { primary: '#000', secondary: '#666' },
  surface: { primary: '#fff' },
  border: { primary: '#ddd' },
};
const messages = [{ message: 'a' }, { message: 'b' }, { message: 'c' }];

const allText = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAllByType(Text).map(node => [].concat(node.props.children).join('')).join('|');

const render = (onDismiss = jest.fn()) => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <CatchUpBanner
        messages={messages}
        connectName="Rafi"
        isDarkMode={false}
        colors={colors}
        onDismiss={onDismiss}
      />,
    );
  });
  return tree;
};

beforeEach(() => summarize.mockReset());

it('shows the unread count and the summary after a tap', async () => {
  summarize.mockResolvedValue('• Rafi asks about dinner');
  const tree = render();
  expect(allText(tree)).toContain('Catch me up · 3 unread');

  await act(async () => {
    tree.root.findAllByType(TouchableOpacity)[0].props.onPress();
  });
  expect(summarize).toHaveBeenCalledWith(messages, 'Rafi', expect.anything());
  expect(allText(tree)).toContain('• Rafi asks about dinner');
});

it('shows a friendly error with a retry', async () => {
  summarize.mockRejectedValue(new CatchUpError('AI is not set up on this server yet.'));
  const tree = render();
  await act(async () => {
    tree.root.findAllByType(TouchableOpacity)[0].props.onPress();
  });
  expect(allText(tree)).toContain('AI is not set up on this server yet.');
  expect(allText(tree)).toContain('Try again');
});

it('dismisses', () => {
  const onDismiss = jest.fn();
  const tree = render(onDismiss);
  act(() => {
    tree.root.findAllByType(TouchableOpacity)[1].props.onPress();
  });
  expect(onDismiss).toHaveBeenCalled();
});
