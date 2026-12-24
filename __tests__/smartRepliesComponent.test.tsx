import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockFetch = jest.fn();
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/services/smartReplyService', () => {
  const actual = jest.requireActual('../src/services/smartReplyService');
  return { ...actual, fetchSmartReplies: (...args: any[]) => mockFetch(...args) };
});
jest.mock('../src/lib/api', () => ({ __esModule: true, default: {}, getAuthToken: jest.fn() }));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: {} }));
jest.mock('../src/services/agentActionCatalog', () => ({ describeAgentActionsForPrompt: () => '' }));
jest.mock('../src/services/agentSettings', () => ({ describeAgentSettingsForPrompt: () => '' }));
jest.mock('../src/services/agentRelations', () => ({ RELATIONSHIP_OPTIONS: [] }));

import SmartReplies from '../src/components/SmartReplies';

const colors = { accent: '#0af', recvBg: '#222', recvBorder: '#333', recvText: '#fff', meta: '#999' };
const fromThem = [{ _id: '1', senderId: 'them', message: 'Coming tonight?', messageType: 'text' }];

const byTestId = (tree: renderer.ReactTestRenderer, id: string) =>
  tree.root.findAll(node => node.props.testID === id && !!node.props.onPress, { deep: false });

describe('SmartReplies', () => {
  beforeEach(() => mockFetch.mockReset());

  it('does not call the AI until the user taps, then fills the composer with the pick', async () => {
    mockFetch.mockResolvedValue(['Yes, see you', 'Not tonight']);
    const onPick = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <SmartReplies messages={fromThem} myId="me" colors={colors} onPick={onPick} />,
      );
    });
    expect(mockFetch).not.toHaveBeenCalled();
    await act(async () => {
      byTestId(tree, 'smart-replies-trigger')[0].props.onPress();
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const chips = byTestId(tree, 'smart-reply-chip');
    expect(chips).toHaveLength(2);
    await act(async () => {
      chips[1].props.onPress();
    });
    expect(onPick).toHaveBeenCalledWith('Not tonight');
    expect(byTestId(tree, 'smart-reply-chip')).toHaveLength(0);
  });

  it('renders nothing when my own message is the latest or when hidden', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <SmartReplies
          messages={[{ _id: '2', senderId: 'me', message: 'hi', messageType: 'text' }]}
          myId="me"
          colors={colors}
          onPick={jest.fn()}
        />,
      );
    });
    expect(tree.toJSON()).toBeNull();
    await act(async () => {
      tree.update(<SmartReplies messages={fromThem} myId="me" colors={colors} onPick={jest.fn()} hidden />);
    });
    expect(tree.toJSON()).toBeNull();
  });

  it('has no button of its own when the screen keeps it in the + row, and answers its request', async () => {
    mockFetch.mockResolvedValue(['Yes, see you']);
    const props = { messages: fromThem, myId: 'me', colors, onPick: jest.fn(), showTrigger: false };
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<SmartReplies {...props} requestKey={0} />);
    });
    expect(tree.toJSON()).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
    await act(async () => {
      tree.update(<SmartReplies {...props} requestKey={1} />);
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(byTestId(tree, 'smart-reply-chip')).toHaveLength(1);
    // The same request again (a re-render) does not ask twice.
    await act(async () => {
      tree.update(<SmartReplies {...props} requestKey={1} />);
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    // Closing the suggestions leaves no button behind.
    await act(async () => {
      tree.root.findAll(node => node.props.accessibilityLabel === 'Hide suggestions' && !!node.props.onPress, { deep: false })[0].props.onPress();
    });
    expect(tree.toJSON()).toBeNull();
  });

  it('does not ask when there is nothing of theirs to answer', async () => {
    const mine = [{ _id: '2', senderId: 'me', message: 'hi', messageType: 'text' }];
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <SmartReplies messages={mine} myId="me" colors={colors} onPick={jest.fn()} showTrigger={false} requestKey={0} />,
      );
    });
    await act(async () => {
      tree.update(
        <SmartReplies messages={mine} myId="me" colors={colors} onPick={jest.fn()} showTrigger={false} requestKey={1} />,
      );
    });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(tree.toJSON()).toBeNull();
  });
});
