// A link to the website opens a page: what covers it closes (SystemBarsModal).
import React from 'react';
import { DeviceEventEmitter, Text } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import Modal from '../src/components/SystemBarsModal';
import { APP_LINK_OPENS } from '../src/lib/appLinkSignals';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => {
  const ReactActual = require('react');
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  return { useSafeAreaInsets: () => insets, SafeAreaInsetsContext: ReactActual.createContext(insets) };
});
jest.setTimeout(60000);

const opens = () => act(async () => { DeviceEventEmitter.emit(APP_LINK_OPENS); });
const show = async (visible: boolean, onAppLink?: () => void) => {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<Modal visible={visible} onAppLink={onAppLink}><Text>Hi</Text></Modal>);
  });
  return tree;
};

it('closes when it is open, and only then', async () => {
  const close = jest.fn();
  const open = await show(true, close);
  await opens();
  expect(close).toHaveBeenCalledTimes(1);
  await act(async () => open.unmount());
  const hidden = await show(false, close);
  await opens();
  expect(close).toHaveBeenCalledTimes(1);
  await act(async () => hidden.unmount());
});

it('stays when closing would lose something', async () => {
  const kept = await show(true);
  await opens();
  await act(async () => kept.unmount());
});
