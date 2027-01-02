// The Settings list and its sections: every control saves what it says, and a
// change the server refuses goes back.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Alert } from 'react-native';

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => { mockStorage.set(k, v); }),
    removeItem: jest.fn(async (k: string) => { mockStorage.delete(k); }),
  },
}));
const mockServer = { setting: {} as any, fail: false, drive: {} as any };
const mockPost = jest.fn(async (url: string, body: any): Promise<any> => {
  if (mockServer.fail) throw new Error('offline');
  if (url.includes('setting/update')) Object.assign(mockServer.setting, body);
  if (url === '/profile/update') return { status: 200, data: { ...mockProfile.value, ...body } };
  return { status: 200, data: { ...mockServer.setting } };
});
const mockPut = jest.fn(async (_url: string, body: any) => { Object.assign(mockServer.drive, body); return { data: {} }; });
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: {
    post: (url: string, body: any) => mockPost(url, body),
    put: (url: string, body: any) => mockPut(url, body),
    get: async (url: string) => ({ status: 200, data: { ...(url.includes('drive') ? mockServer.drive : mockServer.setting) } }),
    delete: async () => ({}),
  },
  pushAPI: { unregisterAllOtherTokens: jest.fn(async () => ({})) },
  userAPI: { getProfile: jest.fn() },
}));
const mockProfile = { value: {} as any };
const mockDispatch = jest.fn((action: any) => { if (action?.saved) mockProfile.value = action.saved; });
jest.mock('react-redux', () => ({
  useSelector: (pick: any) => pick({ profile: mockProfile.value }),
  useDispatch: () => mockDispatch,
}));
jest.mock('../src/reducers/profileReducer', () => ({ setProfile: (saved: any) => ({ saved }) }));
jest.mock('../src/contexts/AuthContext', () => ({
  AuthContext: require('react').createContext({ user: { profile: 'p1' } }),
}));
const mockSetTheme = jest.fn();
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return {
    useTheme: () => ({ colors: themes.dark, isDarkMode: true, currentTheme: 'dark', setTheme: mockSetTheme }),
  };
});
const mockToast = { showSuccess: jest.fn(), showError: jest.fn(), showInfo: jest.fn() };
jest.mock('../src/contexts/ToastContext', () => ({ useToast: () => mockToast }));
const mockLocation = { status: 'granted', asked: 0 };
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: async () => {
    mockLocation.asked += 1;
    return { status: mockLocation.status };
  },
}));
jest.mock('../src/lib/connectSounds', () => ({ persistConnectSoundsMap: jest.fn() }));
const mockPreview = jest.fn(async (_id: string) => {});
jest.mock('../src/lib/ringtoneAssets', () => ({
  RINGTONE_OPTIONS: [{ label: 'Default Ringtone', value: '1' }, { label: 'Bells', value: '2' }],
  normalizeRingtoneId: (v: any) => String(Number(v) || 1),
  persistRingtonePreference: jest.fn(async () => '1'),
  playRingtonePreview: (id: string) => mockPreview(id),
  stopRingtonePreview: jest.fn(async () => {}),
}));
jest.mock('../src/lib/push', () => ({ getOrCreateFcmToken: async () => 'this-phone' }));
const mockPermission = { granted: true, canAskAgain: true };
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: async () => ({ ...mockPermission }),
  requestPermissionsAsync: async () => { mockPermission.granted = true; return { granted: true }; },
}));
jest.mock('expo-image-picker', () => ({ MediaTypeOptions: {}, launchImageLibraryAsync: jest.fn() }));
jest.mock('../src/utils/imageUpload', () => ({ compatibleImagePickerOptions: {}, normalizeImageAsset: (a: any) => a }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockDeleted: string[] = [];
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  documentDirectory: 'file:///documents/',
  readDirectoryAsync: async () => ['a.jpg', 'busy', 'b.mp4'],
  deleteAsync: async (path: string) => {
    if (path.includes('busy')) throw new Error('in use');
    mockDeleted.push(path);
  },
}));
const mockWidgets = { has: false, can: false, add: jest.fn(async (_kind: string) => true) };
jest.mock('../src/lib/assistantWidget', () => ({
  hasAssistantWidgets: () => mockWidgets.has,
  canAddAssistantWidget: async () => mockWidgets.can,
  addAssistantWidget: (kind: string) => mockWidgets.add(kind),
}));
const mockNav = { push: jest.fn(), navigate: jest.fn() };
const mockRoute = { params: undefined as any };
jest.mock('../src/assistant/assistantState', () => {
  const state = {
    allowed: true, loaded: true, voiceEnabled: true,
    assistant: { name: 'Maya', callMe: '', language: 'both', style: 'friendly', setupDone: true },
    voice: { choice: 'device', label: '', note: '' },
  };
  return {
    useAssistant: () => state, getAssistant: () => state, onAssistantChange: () => () => {}, onVoiceGone: () => () => {},
    refreshAssistant: async () => state,
    listMemories: async () => ({ memories: [], max: 500 }),
    listVoices: async () => ({ ready: [], mine: null, connects: [], allowed: [], charactersToday: 0, charactersPerDay: 3000 }),
  };
});
jest.mock('../src/components/assistant/SampleButton', () => 'SampleButton');
jest.mock('../src/components/assistant/VoiceMaker', () => 'VoiceMaker');
jest.mock('@react-navigation/native', () => ({ useNavigation: () => mockNav, useRoute: () => mockRoute }));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('../src/components/VoiceTextInput', () => 'VoiceTextInput');
jest.mock('../src/components/KeyboardSafeView', () => ({ children }: any) => children);
jest.mock('../src/components/ScreenHeader', () => 'ScreenHeader');
jest.mock('../src/components/glass', () => ({
  BelowGlassHeader: ({ children }: any) => children,
  useGlassHeaderInset: () => 60,
}));

import Settings from '../src/screens/Settings';
import { findSettingsSection, SETTINGS_SECTIONS } from '../src/components/settings/sections';
import { SettingsProvider } from '../src/contexts/SettingsContext';

jest.setTimeout(60000);
let tree: renderer.ReactTestRenderer;
const open = async (tab?: string) => {
  mockRoute.params = tab ? { tab } : undefined;
  await act(async () => {
    tree = renderer.create(<SettingsProvider><Settings /></SettingsProvider>);
  });
};
const find = (label: string, prop = 'accessibilityLabel') =>
  tree.root.findAll((n) => n.props?.[prop] === label && (n.props.onPress || n.props.onValueChange || n.props.onChangeText))[0];
const press = (label: string) => act(async () => { await find(label).props.onPress(); });
const flip = (label: string, value: boolean) => act(async () => { await find(label).props.onValueChange(value); });
const type = (label: string, text: string) => act(async () => { find(label).props.onChangeText(text); });
const shows = (text: string) =>
  tree.root.findAll((n) => typeof n.type === 'string' && [n.props.children].flat().includes(text)).length > 0;

beforeEach(() => {
  jest.clearAllMocks();
  mockStorage.clear();
  mockDeleted.length = 0;
  Object.assign(mockPermission, { granted: true, canAskAgain: true });
  mockServer.fail = false;
  Object.assign(mockWidgets, { has: false, can: false });
  mockServer.setting = { isShareLocation: true, postVisibility: 'public', connectRequestVisibility: 'public', themeMode: 'dark', language: 'eng', ringtone: 1, showIsTyping: true };
  mockServer.drive = { available: true, connected: true, enabled: false, email: 'ann@example.com' };
  mockProfile.value = { _id: 'p1', username: 'ann', nickname: '', schools: [{ name: 'Dhaka College', degree: 'HSC' }], user: { firstName: 'Ann', surname: 'Lee' } };
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => act(async () => tree?.unmount()));

it('lists the sections, each opening as its own page', async () => {
  await open();
  for (const item of SETTINGS_SECTIONS) {
    await press(`${item.title}. ${item.hint}`);
    expect(mockNav.push).toHaveBeenLastCalledWith('Settings', { tab: item.id });
  }
});

it('keeps older links working', () => {
  expect(findSettingsSection('sound')?.id).toBe('preference');
  expect(findSettingsSection('cache')?.id).toBe('storage');
  expect(findSettingsSection('permissions')?.id).toBe('permissions');
  expect(findSettingsSection(undefined)).toBeNull();
});

it('saves a switch at once, sending only that setting', async () => {
  await open('privacy');
  await flip('Share my location', false);
  expect(mockPost).toHaveBeenLastCalledWith('/setting/update', { isShareLocation: false });
  expect(find('Share my location').props.value).toBe(false);
  expect(tree.root.findAll((n) => n.props?.accessibilityLabel === 'Saved').length).toBeGreaterThan(0);
});

it('People nearby is off until chosen; turning it on asks the phone for the location first', async () => {
  mockLocation.asked = 0;
  mockLocation.status = 'granted';
  mockServer.setting = { ...mockServer.setting, nearbyPeople: 'ask' };
  await open('privacy');
  expect(find('People nearby').props.value).toBe(false);
  await flip('People nearby', true);
  expect(mockLocation.asked).toBe(1);
  expect(mockPost).toHaveBeenLastCalledWith('/setting/update', { nearbyPeople: true });
  expect(find('People nearby').props.value).toBe(true);
  expect(mockToast.showInfo).not.toHaveBeenCalled();
  await flip('People nearby', false);
  expect(mockLocation.asked).toBe(1);
  expect(mockPost).toHaveBeenLastCalledWith('/setting/update', { nearbyPeople: false });
  expect(find('People nearby').props.value).toBe(false);
});

it('People nearby says so when the phone does not allow the location', async () => {
  mockLocation.status = 'denied';
  await open('privacy');
  await flip('People nearby', true);
  expect(mockPost).toHaveBeenLastCalledWith('/setting/update', { nearbyPeople: true });
  expect(mockToast.showInfo).toHaveBeenCalledTimes(1);
});

it('leaves face mode on when another setting changes', async () => {
  mockServer.setting.isShareEmotion = true;
  await open('privacy');
  await flip('Share my location', false);
  expect(mockServer.setting.isShareEmotion).toBe(true);
});

it('puts a refused change back and says so', async () => {
  await open('privacy');
  mockServer.fail = true;
  await flip('Share my location', false);
  expect(find('Share my location').props.value).toBe(true);
  expect(JSON.parse(mockStorage.get('@app_settings_p1')!).isShareLocation).toBe(true);
  expect(mockToast.showError).toHaveBeenCalled();
});

it('goes back to the saved value when two quick changes both fail', async () => {
  await open('preference');
  mockServer.setting.ringtone = 1;
  mockServer.fail = true;
  await press('Ringtone: Default Ringtone');
  await act(async () => {
    const rows = () => tree.root.findAll((n) => n.props?.onChange && n.props?.options && n.props?.label === 'Ringtone')[0];
    const first = rows().props.onChange('2');
    const second = rows().props.onChange('3');
    await Promise.all([first, second]);
  });
  expect(String(JSON.parse(mockStorage.get('@app_settings_p1')!).ringtone)).toBe('1');
});

it('saves who can see posts and send requests', async () => {
  await open('privacy');
  await press('Who can see your posts: Everyone');
  await press('Only me');
  expect(mockServer.setting.postVisibility).toBe('om');
  await press('Who can send you connect requests: Everyone');
  await press('Connects of your connects');
  expect(mockServer.setting.connectRequestVisibility).toBe('fof');
});

it('opens and closes the help of a setting', async () => {
  await open('privacy');
  const tip = find('Share my location').props.accessibilityHint;
  expect(shows(tip)).toBe(false);
  await press('Help: Share my location');
  expect(shows(tip)).toBe(true);
  await press('Help: Share my location');
  expect(shows(tip)).toBe(false);
});

it('offers only alerts that are really sent, and can stop other devices', async () => {
  await open('notification');
  const switches = tree.root.findAll((n) => n.props?.label && n.props.onValueChange);
  expect(switches.map((n) => n.props.label)).toEqual([
    'New messages', 'Connect requests', 'Accepted requests',
    'Unread messages', 'Connect requests', 'Accepted requests',
  ]);
  await act(async () => { await tree.root.findAll((n) => n.props?.label === 'Accepted requests' && n.props.onValueChange)[1].props.onValueChange(true); });
  expect(mockServer.setting.connectRequestAcceptedEmail).toBe(true);
  await press('Stop alerts there');
  const buttons = (Alert.alert as jest.Mock).mock.calls.at(-1)[2];
  await act(async () => { await buttons[1].onPress(); });
  expect(require('../src/lib/api').pushAPI.unregisterAllOtherTokens).toHaveBeenCalledWith('this-phone', undefined);
});

it('offers to turn notifications on when the phone blocks them', async () => {
  mockPermission.granted = false;
  await open('notification');
  await press('Turn on');
  expect(mockPermission.granted).toBe(true);
  expect(find('Turn on')).toBeUndefined();
});

it('changes the theme, and goes back when it was not saved', async () => {
  await open('preference');
  await press('Light');
  expect(mockSetTheme).toHaveBeenLastCalledWith('light');
  expect(mockServer.setting.themeMode).toBe('light');
  mockServer.fail = true;
  await press('Automatic');
  expect(mockSetTheme).toHaveBeenLastCalledWith('dark');
});

it('saves the voice language and the ringtone, playing a sample', async () => {
  await open('preference');
  await press('বাংলা');
  expect(mockServer.setting.language).toBe('bn');
  await press('Ringtone: Default Ringtone');
  await press('Bells');
  expect(mockServer.setting.ringtone).toBe('2');
  expect(mockPreview).toHaveBeenCalledWith('2');
  await press('Stop ringtone');
  expect(find('Play ringtone')).toBeTruthy();
});

describe('home screen widgets', () => {
  it('are left out of a build that has none', async () => {
    await open('preference');
    expect(shows('Home screen widgets')).toBe(false);
  });

  it('can be added one by one, and say how to when the phone does not take part', async () => {
    Object.assign(mockWidgets, { has: true, can: true });
    await open('preference');
    await press('Add the Ask bar widget to the home screen');
    expect(mockWidgets.add).toHaveBeenLastCalledWith('bar');
    expect(mockToast.showInfo).not.toHaveBeenCalled();
    mockWidgets.add.mockResolvedValueOnce(false);
    await press('Add the Talk to Connect AI widget to the home screen');
    expect(mockWidgets.add).toHaveBeenLastCalledWith('talk');
    expect(mockToast.showInfo).toHaveBeenCalledWith(expect.stringContaining('Touch and hold'));
    // The widgets of Notes, Health, Ludo and Music too.
    for (const [label, kind] of [['Notes', 'notes'], ['Health', 'health'], ['Ludo', 'ludo'], ['Music', 'music']]) {
      await press(`Add the ${label} widget to the home screen`);
      expect(mockWidgets.add).toHaveBeenLastCalledWith(kind);
    }
  });

  it('only explain themselves where the app cannot add them', async () => {
    mockWidgets.has = true;
    await open('preference');
    expect(shows('Use Connect from the home screen')).toBe(true);
    expect(find('Add the Ask bar widget to the home screen')).toBeUndefined();
    expect(find('Add the Music widget to the home screen')).toBeUndefined();
  });
});

it('saves the chat switches', async () => {
  await open('message');
  await flip("Show when I'm typing", false);
  expect(mockServer.setting.showIsTyping).toBe(false);
  await flip('Face mode', true);
  expect(mockServer.setting.isShareEmotion).toBe(true);
});

it('shows the Save bar only after a change, and Undo drops it', async () => {
  await open('profile');
  expect(find('Save')).toBeUndefined();
  await type('Nickname', 'Annie');
  expect(find('Save')).toBeTruthy();
  await press('Undo');
  expect(find('Nickname').props.value).toBe('');
  expect(find('Save')).toBeUndefined();
});

it('saves the profile, also without a surname, and drops empty schools', async () => {
  await open('profile');
  await type('Surname', '');
  await press('Add workplace');
  await type('Company', 'Connect');
  await press('Add school');
  await press('Remove school 1');
  await press('Save');
  expect(mockPost).toHaveBeenLastCalledWith('/profile/update', expect.objectContaining({
    firstName: 'Ann', surname: '', username: 'ann', schools: [], workPlaces: [{ name: 'Connect', designation: '' }],
  }));
});

it('asks for a first name instead of sending an empty one', async () => {
  await open('profile');
  await type('First name', ' ');
  await press('Save');
  expect(mockPost).not.toHaveBeenCalledWith('/profile/update', expect.anything());
  expect(mockToast.showError).toHaveBeenCalledWith('Please enter your first name');
});

it('switches Google Drive and clears only temporary files', async () => {
  await open('storage');
  await flip('Keep new chat files here', true);
  expect(mockPut).toHaveBeenCalledWith('/personal-drive', { enabled: true });
  await press('Clear temporary files');
  expect(mockDeleted).toEqual(['file:///cache/a.jpg', 'file:///cache/b.mp4']);
  expect(mockToast.showSuccess).toHaveBeenCalledWith('Temporary files cleared');
});

it('lets an iPhone choose when to use less data, and keeps it on the phone', async () => {
  const { resetDataSaver } = require('../src/lib/dataSaver');
  const { Platform } = require('react-native');
  const os = Platform.OS;
  const radio = (label: string) =>
    tree.root.findAll((n: any) => n.props?.accessibilityRole === 'radio' && n.props.accessibilityLabel === label && n.props.onPress);
  try {
    Platform.OS = 'ios';
    await open('storage');
    expect(radio('On mobile data')[0].props.accessibilityState).toEqual({ checked: true });
    await act(async () => radio('Always')[0].props.onPress());
    expect(radio('Always')[0].props.accessibilityState).toEqual({ checked: true });
    expect(mockStorage.get('connect.dataSaver')).toBe('always');
    await act(async () => tree.unmount());

    Platform.OS = 'android';
    await open('storage');
    expect(radio('On mobile data')).toHaveLength(0);
  } finally {
    Platform.OS = os;
    await act(async () => resetDataSaver());
  }
});
