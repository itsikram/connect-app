import React from 'react';
import { Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { EmojiReact, REACT_TYPES } from '../src/components/post/ReactIcons';
import { REACT_ART } from '../src/components/post/reactArt';
import { QUICK_REACTION_PRESETS } from '../src/utils/chatThemes';

// The test renderer has no native views, so motion runs on the JS driver here.
jest.mock('react-native/src/private/animated/NativeAnimatedHelper', () => {
  const actual = jest.requireActual('react-native/src/private/animated/NativeAnimatedHelper');
  const helper = actual.default || actual;
  helper.shouldUseNativeDriver = () => false;
  return actual;
});

const drawsAsText = (emoji: string) => {
  let tree: any;
  act(() => {
    tree = renderer.create(<EmojiReact emoji={emoji} />);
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

describe('moving reactions', () => {
  const { Animated, AccessibilityInfo } = require('react-native');
  const { ReactIcon, ReactPicker, PlacedReactIcons } = require('../src/components/post/ReactIcons');
  const { REACT_PARTS, REACT_MOTIONS } = require('../src/components/post/reactArt');
  const { motionStyle } = require('../src/lib/motion');
  const CHAT = ['adore', 'inlove', 'kissing', 'fire', 'lips'];

  const mount = (element: React.ReactElement) => {
    let tree: any;
    act(() => {
      tree = renderer.create(element);
    });
    return tree;
  };

  test('every reaction has moving parts with a motion that starts and ends at rest', () => {
    [...REACT_TYPES, ...CHAT].forEach(type => {
      const live = REACT_PARTS[type];
      expect([type, live.parts.length > 0]).toEqual([type, true]);
      live.parts.forEach((part: any) => {
        const motion = REACT_MOTIONS[part.motion];
        expect([type, part.motion, !!motion]).toEqual([type, part.motion, true]);
        expect(motion.frames[0][0]).toBe(0);
        expect(motion.frames[motion.frames.length - 1][0]).toBe(1);
        expect(part.ox).toBeGreaterThanOrEqual(0);
        expect(part.ox).toBeLessThanOrEqual(16);
      });
    });
  });

  test('a still reaction is one drawing; a live one adds a layer per moving part', () => {
    const still = mount(<ReactIcon type="love" size={28} />);
    expect(still.root.findAllByType(Animated.View)).toHaveLength(0);
    act(() => still.unmount());
    const live = mount(<ReactIcon type="wow" size={28} live />);
    expect(live.root.findAllByType(Animated.View).length).toBe(REACT_PARTS.wow.parts.length);
    act(() => live.unmount());
  });

  test('the picker shows all six with their faces moving', () => {
    const tree = mount(<ReactPicker onSelect={() => {}} backgroundColor="#fff" borderColor="#ccc" />);
    const layers = tree.root.findAllByType(Animated.View).length;
    const parts = REACT_TYPES.reduce((n, type) => n + REACT_PARTS[type].parts.length, 0);
    // Per reaction its button (TouchableOpacity is an Animated.View) and its
    // pop-in, plus one layer per moving part.
    expect(layers).toBe(REACT_TYPES.length * 2 + parts);
    act(() => tree.unmount());
  });

  test('reactions a post already had stay still, new ones pop in', () => {
    const tree = mount(<PlacedReactIcons placedReacts={['like']} />);
    expect(tree.root.findAllByType(Animated.View)).toHaveLength(0);
    act(() => tree.update(<PlacedReactIcons placedReacts={['like', 'haha']} />));
    expect(tree.root.findAllByType(Animated.View)).toHaveLength(1);
    act(() => tree.unmount());
  });

  test('with reduce motion on, nothing moves', () => {
    // lib/motion listens for the setting; tell it the phone turned it on.
    require('../src/lib/motion').isReduceMotion();
    const calls = (AccessibilityInfo.addEventListener as any).mock.calls;
    const changed = calls.filter((call: any[]) => call[0] === 'reduceMotionChanged').map((call: any[]) => call[1]);
    expect(changed.length).toBeGreaterThan(0);
    act(() => changed.forEach((listener: any) => listener(true)));
    const tree = mount(<ReactIcon type="haha" size={28} live />);
    expect(tree.root.findAllByType(Animated.View)).toHaveLength(0);
    act(() => tree.unmount());
    act(() => changed.forEach((listener: any) => listener(false)));
  });

  test('motion styles use only transform and opacity (native driver)', () => {
    Object.values(REACT_MOTIONS).forEach((motion: any) => {
      const style = motionStyle(new Animated.Value(0), motion.frames, { unit: 2, phase: 0.3 });
      Object.keys(style).forEach(key => expect(['transform', 'opacity']).toContain(key));
    });
  });
});
