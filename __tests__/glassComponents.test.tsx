import React from 'react';
import { Text } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { ThemeContext } from '../src/contexts/ThemeContext';
import { themes } from '../src/theme/colors';
import {
  BelowGlassHeader,
  GlassBackground,
  GlassButton,
  GlassCard,
  GlassFAB,
  GlassIconButton,
  GlassInput,
  GlassSheet,
  GlassToolbar,
} from '../src/components/glass';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const theme = (isDarkMode: boolean) =>
  ({ colors: isDarkMode ? themes.dark : themes.light, isDarkMode } as any);

const renderIn = (isDarkMode: boolean, node: React.ReactElement) => {
  let tree: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <ThemeContext.Provider value={theme(isDarkMode)}>{node}</ThemeContext.Provider>,
    );
  });
  return tree!;
};

describe.each([true, false])('glass components (dark=%s)', isDarkMode => {
  it('render their content in every wrapper', () => {
    const onPress = jest.fn();
    const tree = renderIn(
      isDarkMode,
      <GlassBackground>
        <BelowGlassHeader>
          <GlassToolbar>
            <Text>toolbar</Text>
          </GlassToolbar>
          <GlassCard>
            <Text>card</Text>
          </GlassCard>
          <GlassCard look="lite">
            <Text>lite</Text>
          </GlassCard>
          <GlassButton title="Save" onPress={onPress} />
          <GlassButton title="Go" tone="tinted" onPress={onPress} />
          <GlassIconButton accessibilityLabel="Back" onPress={onPress}>
            <Text>icon</Text>
          </GlassIconButton>
          <GlassFAB accessibilityLabel="New" onPress={onPress}>
            <Text>fab</Text>
          </GlassFAB>
          <GlassInput placeholder="Search" />
          <GlassSheet visible>
            <Text>sheet</Text>
          </GlassSheet>
        </BelowGlassHeader>
      </GlassBackground>,
    );
    for (const label of ['toolbar', 'card', 'lite', 'Save', 'Go', 'icon', 'fab', 'sheet']) {
      expect(tree.root.findAllByProps({ children: label }).length).toBeGreaterThan(0);
    }
  });

  it('presses through to onPress', () => {
    const onPress = jest.fn();
    const tree = renderIn(isDarkMode, <GlassButton title="Tap" onPress={onPress} />);
    const pressable = tree.root.findAll(node => typeof node.props.onPress === 'function')[0];
    ReactTestRenderer.act(() => pressable.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
