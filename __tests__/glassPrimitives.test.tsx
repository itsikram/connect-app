// The Liquid Glass controls added for the iOS 26 look: switch, segmented
// control, list rows, menu and the glassAlert() fallback.
import React from 'react';
import { Alert, Text } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { ThemeContext } from '../src/contexts/ThemeContext';
import { themes } from '../src/theme/colors';
import {
  GlassListGroup,
  GlassListRow,
  GlassMenu,
  GlassMenuItem,
  GlassSegmented,
  GlassSwitch,
  GlassToast,
  glassAlert,
} from '../src/components/glass';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  SafeAreaProvider: ({ children }: any) => children,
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

// The outermost element with the role/label (Pressable passes its props
// down to the host view, so each control shows up more than once).
const outermost = (
  tree: ReactTestRenderer.ReactTestRenderer,
  match: (props: any) => boolean,
) =>
  tree.root.findAll(
    n => typeof n.type !== 'string' && !!n.props && match(n.props) && !(n.parent?.props && match(n.parent.props)),
  );
const byRole = (tree: ReactTestRenderer.ReactTestRenderer, role: string) =>
  outermost(tree, p => p.accessibilityRole === role);

describe.each([true, false])('glass primitives (dark=%s)', isDarkMode => {
  it('GlassSwitch is a switch that reports the new value', () => {
    const onValueChange = jest.fn();
    const tree = renderIn(
      isDarkMode,
      <GlassSwitch value={false} onValueChange={onValueChange} accessibilityLabel="Wi-Fi" />,
    );
    const node = byRole(tree, 'switch')[0];
    expect(node.props.accessibilityLabel).toBe('Wi-Fi');
    expect(node.props.accessibilityState).toEqual(expect.objectContaining({ checked: false }));
    ReactTestRenderer.act(() => node.props.onPress());
    expect(onValueChange).toHaveBeenCalledWith(true);
  });

  it('GlassSwitch does nothing while disabled', () => {
    const onValueChange = jest.fn();
    const tree = renderIn(
      isDarkMode,
      <GlassSwitch value onValueChange={onValueChange} disabled accessibilityLabel="Off" />,
    );
    const node = byRole(tree, 'switch')[0];
    expect(node.props.accessibilityState).toEqual(
      expect.objectContaining({ checked: true, disabled: true }),
    );
    ReactTestRenderer.act(() => node.props.onPress?.());
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('GlassSegmented marks the chosen segment and changes it', () => {
    const onChange = jest.fn();
    const tree = renderIn(
      isDarkMode,
      <GlassSegmented
        segments={[
          { value: 'day', label: 'Day' },
          { value: 'week', label: 'Week' },
        ]}
        value="day"
        onChange={onChange}
      />,
    );
    const tabs = byRole(tree, 'tab');
    expect(tabs.map(t => t.props.accessibilityState?.selected)).toEqual([true, false]);
    ReactTestRenderer.act(() => tabs[1].props.onPress());
    expect(onChange).toHaveBeenCalledWith('week');
  });

  it('GlassListRow and GlassMenuItem press through', () => {
    const onRow = jest.fn();
    const onItem = jest.fn();
    const tree = renderIn(
      isDarkMode,
      <>
        <GlassListGroup title="General">
          <GlassListRow title="About" icon="info" chevron onPress={onRow} />
          <GlassListRow title="Version" value="2.4.22" />
        </GlassListGroup>
        <GlassMenu visible>
          <GlassMenuItem label="Delete" destructive onPress={onItem} />
        </GlassMenu>
        <GlassToast title="Saved" message="All good" />
      </>,
    );
    const row = outermost(tree, p => p.accessibilityLabel === 'About' && !!p.onPress)[0];
    ReactTestRenderer.act(() => row.props.onPress());
    expect(onRow).toHaveBeenCalled();
    const item = byRole(tree, 'menuitem')[0];
    ReactTestRenderer.act(() => item.props.onPress());
    expect(onItem).toHaveBeenCalled();
    const texts = tree.root.findAllByType(Text).map(t => [].concat(t.props.children).join(''));
    expect(texts).toEqual(expect.arrayContaining(['General', 'About', '2.4.22', 'Delete', 'Saved']));
  });
});

it('glassAlert falls back to Alert.alert when no GlassAlertHost is mounted', () => {
  const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const buttons = [{ text: 'Cancel', style: 'cancel' as const }, { text: 'OK' }];
  glassAlert('Title', 'Message', buttons, { cancelable: true });
  expect(spy).toHaveBeenCalledWith('Title', 'Message', buttons, { cancelable: true });
  spy.mockRestore();
});
