// The bottom tab bar slides away while a page scrolls down and comes back on
// the way up, together with the header or on its own.
import React from 'react';
import { Animated, StyleSheet } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import ProfessionalTabBar from '../src/components/ProfessionalTabBar';
import {
  HeaderVisibilityProvider,
  useHeaderVisibility,
  useTabBarScroll,
} from '../src/contexts/HeaderVisibilityContext';
import { ThemeContext } from '../src/contexts/ThemeContext';
import { themes } from '../src/theme/colors';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };
jest.mock('react-native-safe-area-context', () => {
  const ReactActual = require('react');
  return {
    useSafeAreaInsets: () => mockInsets,
    SafeAreaInsetsContext: ReactActual.createContext(mockInsets),
  };
});
let mockSystemBar = 0;
jest.mock('../src/components/SystemBarsModal', () => ({
  useRealSafeAreaInsets: () => ({ top: 0, right: 0, bottom: mockSystemBar, left: 0 }),
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });

jest.setTimeout(60000);

const tabs = ['Home', 'Menu'].map(name => ({ name, icon: 'bars', label: name, component: null }));
const state = { index: 0, routes: tabs.map(({ name }) => ({ key: name, name })) };
const descriptors = { Home: { options: {} }, Menu: { options: {} } };

let tree: ReactTestRenderer.ReactTestRenderer;
let visibility: ReturnType<typeof useHeaderVisibility>;
let list: ReturnType<typeof useTabBarScroll>;
let paged: ReturnType<typeof useTabBarScroll>;
const Page = () => {
  visibility = useHeaderVisibility();
  list = useTabBarScroll();
  paged = useTabBarScroll({ paged: true });
  return null;
};

const event = (y: number, content = 4000) =>
  ({
    nativeEvent: {
      contentOffset: { x: 0, y },
      contentSize: { width: 400, height: content },
      layoutMeasurement: { width: 400, height: 800 },
    },
  }) as any;
const scroll = (props: { onScroll?: any }, ...positions: number[]) =>
  act(() => positions.forEach(y => props.onScroll(event(y))));

/** How far down the bar is drawn now. */
const barOffset = () => {
  const bar = tree.root.findAll(
    node => node.props.pointerEvents === 'box-none' && node.props.style,
  )[0];
  const [{ translateY }] = StyleSheet.flatten(bar.props.style).transform as any;
  return typeof translateY === 'number' ? translateY : translateY.__getValue();
};
const headerOffset = () => (visibility.translateY as any).__getValue();

const render = async () => {
  await act(async () => {
    tree = ReactTestRenderer.create(
      <ThemeContext.Provider value={{ colors: themes.dark, isDarkMode: true } as any}>
        <HeaderVisibilityProvider>
          <Page />
          <ProfessionalTabBar state={state} descriptors={descriptors} navigation={{}} tabs={tabs} />
        </HeaderVisibilityProvider>
      </ThemeContext.Provider>,
    );
  });
};

beforeEach(async () => {
  mockSystemBar = 0;
  // Every move ends at once.
  jest.spyOn(Animated, 'timing').mockImplementation(
    (value: any, config: any) => ({ start: () => value.setValue(config.toValue) }) as any,
  );
  await render();
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  jest.restoreAllMocks();
});

it('goes with the header where the header hides', () => {
  scroll(visibility, 0, 100, 300);
  expect(barOffset()).toBeGreaterThan(64);
  expect(headerOffset()).toBeLessThan(0);
  scroll(visibility, 280);
  expect(barOffset()).toBe(0);
  expect(headerOffset()).toBe(0);
});

it('moves alone on pages whose header stays', () => {
  scroll(list, 0, 100, 300);
  expect(barOffset()).toBeGreaterThan(64);
  expect(headerOffset()).toBe(0);
  scroll(list, 280);
  expect(barOffset()).toBe(0);
});

it('comes back at the top, and when another page opens', () => {
  scroll(list, 100, 300, 20);
  expect(barOffset()).toBe(0);
  scroll(list, 100, 300);
  expect(barOffset()).toBeGreaterThan(0);
  act(() => visibility.show());
  expect(barOffset()).toBe(0);
});

it('stays hidden through the bounce at the end of a list', () => {
  scroll(list, 3000, 3200, 3260, 3200);
  expect(barOffset()).toBeGreaterThan(0);
});

it('on snapping pages only the finger counts', () => {
  scroll(paged, 0);
  paged.onScrollBeginDrag?.(event(0));
  scroll(paged, 90, 200);
  paged.onScrollEndDrag?.(event(200));
  scroll(paged, 500, 800);
  expect(barOffset()).toBeGreaterThan(0);
  // A short pull down, and the page snaps back.
  paged.onScrollBeginDrag?.(event(800));
  scroll(paged, 795, 770);
  expect(barOffset()).toBe(0);
  paged.onScrollEndDrag?.(event(770));
  scroll(paged, 780, 800);
  expect(barOffset()).toBe(0);
  // Snapping back to the first page always shows it.
  paged.onScrollBeginDrag?.(event(800));
  scroll(paged, 805, 830);
  expect(barOffset()).toBeGreaterThan(0);
  paged.onScrollEndDrag?.(event(830));
  scroll(paged, 0);
  expect(barOffset()).toBe(0);
});

it('clears the Android navigation bar under the app', async () => {
  scroll(list, 100, 300);
  const before = barOffset();
  await act(async () => tree.unmount());
  mockSystemBar = 48;
  await render();
  scroll(list, 100, 300);
  expect(barOffset()).toBe(before + 48);
});
