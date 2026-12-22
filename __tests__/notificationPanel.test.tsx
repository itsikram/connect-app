// The header's notification list on an iPhone with Liquid Glass: the feed must
// not show through it, so the list paints its own background there too.
import React from 'react';
import { StyleSheet } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import NotificationPanel from '../src/components/header/NotificationPanel';
import { getGlassMode } from '../src/components/glass/GlassSurface';
import { ThemeContext } from '../src/contexts/ThemeContext';
import { GLASS } from '../src/theme/glass';
import { themes } from '../src/theme/colors';

jest.mock('expo-glass-effect', () => ({
  GlassView: 'GlassView',
  isGlassEffectAPIAvailable: () => true,
  isLiquidGlassAvailable: () => true,
}));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => {
  const ReactActual = require('react');
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  return { useSafeAreaInsets: () => insets, SafeAreaInsetsContext: ReactActual.createContext(insets) };
});
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });

// The first render loads a lot of modules.
jest.setTimeout(60000);

const nothing = () => {};

it.each([true, false])('has a background of its own over the feed (dark=%s)', isDarkMode => {
  expect(getGlassMode()).toBe('liquid');
  let tree: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(
      <ThemeContext.Provider value={{ colors: isDarkMode ? themes.dark : themes.light, isDarkMode } as any}>
        <NotificationPanel
          visible
          notifications={[{ _id: '1', text: 'Rahima: hello', isSeen: false, timestamp: Date.now() }]}
          ludoInvites={[]}
          onClose={nothing}
          onOpen={nothing}
          onMore={nothing}
          onMarkAllRead={nothing}
          onClearAll={nothing}
          onAcceptInvite={nothing}
          onRejectInvite={nothing}
        />
      </ThemeContext.Provider>,
    );
  });
  const background = GLASS[isDarkMode ? 'dark' : 'light'].fallback.sheet;
  const panels = tree!.root.findAll(
    node => typeof node.type === 'string' && StyleSheet.flatten(node.props.style)?.backgroundColor === background,
  );
  expect(panels).toHaveLength(1);
  // The title and the list are inside it.
  expect(JSON.stringify(panels[0].findAll(node => (node.type as any) === 'Text').map(node => node.props.children)))
    .toMatch(/Notifications.*Rahima: hello/);
  expect(tree!.root.findAll(node => (node.type as any) === 'GlassView')).toHaveLength(0);
  act(() => tree.unmount());
});
