// Menu → Ad blocker: the switch, the choices, the maker's own settings and the
// list of blocked names, with the native module (adblock/AdBlockModule.kt) faked.
import React from 'react';
import { Alert, DeviceEventEmitter, Platform, Text } from 'react-native';
import GlassSwitch from '../src/components/glass/GlassSwitch';
import renderer, { act } from 'react-test-renderer';
import type { AdBlockLog, AdBlockStatus } from '../src/lib/adBlock';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ canGoBack: () => true, goBack: jest.fn() }),
  useFocusEffect: (effect: any) => require('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/ScreenHeader', () => 'ScreenHeader');
jest.mock('../src/contexts/ThemeContext', () => ({
  useTheme: () => {
    const tone = { primary: '#111111', secondary: '#222222' };
    return { isDarkMode: true, colors: { gray: {}, background: tone, surface: tone, text: tone, border: tone } };
  },
}));

const OFF: AdBlockStatus = {
  status: 'off',
  problem: null,
  brand: 'xiaomi',
  brandLabel: 'Redmi',
  phoneAds: true,
  otherAds: true,
  blockedToday: 0,
  phoneBlockedToday: 0,
  blockedTotal: 0,
  listSize: 0,
  listsUpdatedAt: 0,
  updating: false,
  privateDns: null,
};
let mockStatus: AdBlockStatus;
let mockLog: AdBlockLog;
const mockNative = {
  getStatus: jest.fn(async () => mockStatus),
  start: jest.fn(async () => 'on'),
  stop: jest.fn(async () => null),
  setOptions: jest.fn(async (phoneAds: boolean, otherAds: boolean) => ({ ...mockStatus, phoneAds, otherAds })),
  getLog: jest.fn(async () => mockLog),
  setAllowed: jest.fn(async (name: string) => ({ recent: [], allowed: [name] })),
  updateLists: jest.fn(async () => true),
  installedPackages: jest.fn(async (names: string[]) => names.filter(n => n === 'com.xiaomi.mipicks')),
  openSettings: jest.fn(async () => true),
};

Platform.OS = 'android';
require('react-native').NativeModules.AdBlock = mockNative;
const { default: AdBlockerScreen } = require('../src/screens/AdBlockerScreen');
const { ALL_GUIDES, guideApps, guideFor } = require('../src/data/phoneAdGuides');

// The first render loads most of React Native, which is slow on a busy PC.
jest.setTimeout(60000);

let tree: renderer.ReactTestRenderer;
const mount = async () => {
  await act(async () => {
    tree = renderer.create(<AdBlockerScreen />);
  });
};
const text = () =>
  tree.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat(Infinity).join(''))
    .join('\n');
const byLabel = (label: string) =>
  tree.root.findAll(n => n.props.accessibilityLabel === label && (n.props.onPress || n.props.onValueChange))[0];
const change = (label: string, value: boolean) =>
  act(async () => {
    tree.root.findAllByType(GlassSwitch).find(n => n.props.accessibilityLabel === label)!.props.onValueChange(value);
  });
const press = (label: string) => act(async () => byLabel(label).props.onPress());

beforeEach(() => {
  jest.clearAllMocks();
  mockStatus = { ...OFF };
  mockLog = { recent: [], allowed: [] };
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => act(() => tree.unmount()));

test('turns on and follows the status the phone reports', async () => {
  await mount();
  expect(text()).toContain('Off. Ads from Redmi and other apps can show.');
  expect(text()).toContain('Android will ask to set up a VPN');
  await change('Block ads on this phone', true);
  expect(mockNative.start).toHaveBeenCalledTimes(1);
  act(() => DeviceEventEmitter.emit('adBlockStatus', { ...OFF, status: 'on', blockedToday: 1234, phoneBlockedToday: 34 }));
  expect(text()).toContain('On. 1,234 ad requests blocked today.');
  expect(text()).not.toContain('Android will ask');
  await change('Block ads on this phone', false);
  expect(mockNative.stop).toHaveBeenCalledTimes(1);
});

test('explains itself when the VPN question is refused', async () => {
  mockNative.start.mockResolvedValueOnce('denied');
  await mount();
  await change('Block ads on this phone', true);
  expect(Alert.alert).toHaveBeenCalledWith('Ad blocker is off', expect.stringContaining('tap OK'));
});

test('says why it went off, and warns about Private DNS', async () => {
  mockStatus = { ...OFF, problem: 'replaced' };
  await mount();
  expect(text()).toContain('another VPN was started');
  act(() => DeviceEventEmitter.emit('adBlockStatus', { ...OFF, status: 'on', privateDns: 'dns.example' }));
  expect(text()).not.toContain('another VPN was started');
  expect(text()).toContain('Private DNS (dns.example) is on');
  await press('Open network settings');
  expect(mockNative.openSettings).toHaveBeenCalledWith('network', null);
});

test('turning off both choices turns the blocker off, and on again blocks both', async () => {
  mockStatus = { ...OFF, status: 'on', otherAds: false };
  await mount();
  await change('Redmi ads', false);
  expect(mockNative.setOptions).toHaveBeenLastCalledWith(false, false);
  expect(mockNative.stop).toHaveBeenCalledTimes(1);
  act(() => DeviceEventEmitter.emit('adBlockStatus', { ...OFF, phoneAds: false, otherAds: false }));
  await change('Block ads on this phone', true);
  expect(mockNative.setOptions).toHaveBeenLastCalledWith(true, true);
  expect(mockNative.start).toHaveBeenCalledTimes(1);
});

test('shows only steps for apps on the phone, and opens their settings', async () => {
  await mount();
  expect(text()).toContain('Switch off the ad service (msa)');
  expect(text()).toContain('Settings › Privacy › Ad services › Personalized ad recommendations');
  expect(text()).toContain('Silence GetApps');
  expect(text()).not.toContain('Silence Mi Browser');
  await press('Silence GetApps: open notification settings');
  expect(mockNative.openSettings).toHaveBeenLastCalledWith('notifications', 'com.xiaomi.mipicks');
  await press('Delete your advertising ID: open settings');
  expect(mockNative.openSettings).toHaveBeenLastCalledWith('google-ads', null);
});

test('lets a blocked name through and blocks it again', async () => {
  mockLog = { recent: [{ name: 'ads.mi.com', phoneAd: true, count: 3, at: 1 }], allowed: [] };
  await mount();
  expect(text()).toContain('Redmi ad, 3 times');
  await press('Allow ads.mi.com');
  expect(mockNative.setAllowed).toHaveBeenLastCalledWith('ads.mi.com', true);
  await press('Block ads.mi.com again');
  expect(mockNative.setAllowed).toHaveBeenLastCalledWith('ads.mi.com', false);
});

test('every app in the guides can be seen by Connect, and every maker has a guide', async () => {
  await mount();
  const fs = require('fs');
  const native = require('path').resolve('android/app/src');
  const manifest = fs.readFileSync(`${native}/main/AndroidManifest.xml`, 'utf8');
  for (const app of ALL_GUIDES.flatMap(guideApps)) expect(manifest).toContain(`<package android:name="${app}" />`);
  const brands: string = fs.readFileSync(`${native}/website/java/com/connect/app/adblock/PhoneBrand.kt`, 'utf8');
  const ids = [...brands.matchAll(/^ {2}[A-Z]+\(\s*"([a-z]+)"/gm)].map(m => m[1]);
  expect(ids).toEqual(expect.arrayContaining(['xiaomi', 'samsung', 'realme', 'oneplus', 'oppo', 'vivo', 'honor', 'huawei', 'transsion', 'other']));
  for (const id of ids) expect(guideFor(id).length).toBeGreaterThan(id === 'other' ? 0 : 1);
});
