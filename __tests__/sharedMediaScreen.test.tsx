// Chat → Shared media: photos, files and links two people sent each other.
import React from 'react';
import { Alert, Linking, Text, TextInput } from 'react-native';
import renderer, { act } from 'react-test-renderer';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockParams: any;
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack, canGoBack: () => true }),
  useRoute: () => ({ params: mockParams }),
}));
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('react-redux', () => ({ useSelector: (fn: any) => fn({ profile: { _id: 'me' } }) }));
const mockGet = jest.fn();
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { get: (...a: any[]) => mockGet(...a) } }));
jest.mock('../src/components/ScreenHeader', () => 'ScreenHeader');
jest.mock('../src/components/skeleton/Skeleton', () => ({ SkeletonBlock: 'SkeletonBlock' }));
jest.mock('../src/components/MinimizedCallBar', () => ({ MINIMIZED_CALL_BAR_HEIGHT: 64, MINIMIZED_CALL_BAR_TOP_GAP: 10 }));
jest.mock('../src/contexts/CallMinimizeContext', () => ({ useCallMinimize: () => ({ minimizedCalls: [] }) }));
jest.mock('../src/contexts/ThemeContext', () => {
  const { themes } = jest.requireActual('../src/theme/colors');
  return { useTheme: () => ({ isDarkMode: true, colors: themes.dark }) };
});
const mockDriveFile = { uri: 'file:///d/notes.txt', name: 'notes.txt', dispose: jest.fn() };
const mockLoadDrive = jest.fn(async (..._: any[]) => mockDriveFile);
const mockShare = jest.fn(async (..._: any[]) => {});
jest.mock('../src/lib/privateChatFiles', () => ({
  driveChatFile: (url: any) => /^drive-chat:([a-f0-9]{32}):(image|file|voice)$/.exec(url || ''),
  loadDriveChatFile: (...a: any[]) => mockLoadDrive(...a),
  shareDriveChatFile: (...a: any[]) => mockShare(...a),
}));
jest.mock('../src/lib/speakMessagePlayback', () => ({ stopSpokenPlayback: async () => {} }));
jest.mock('../src/hooks/useComposerLiveTranscribe', () => ({ restoreChatPlaybackAudioMode: async () => {} }));
const mockSound = { pauseAsync: jest.fn(async () => {}), playAsync: jest.fn(async () => {}), unloadAsync: jest.fn(async () => {}) };
const mockPlay = jest.fn(async (..._: any[]) => mockSound);
jest.mock('../src/lib/voiceMessageAudio', () => ({ createPlayableVoiceSound: (...a: any[]) => mockPlay(...a) }));
const mockSave = jest.fn(async (_url: string) => {});
jest.mock('../src/lib/savePhoto', () => ({ savePhoto: (url: string) => mockSave(url) }));

import { enqueueDownload } from '../src/lib/downloadQueue';
import SharedMediaScreen from '../src/screens/SharedMediaScreen';
import SharedPhotoScreen from '../src/screens/SharedPhotoScreen';

const timestamp = new Date().toISOString();
const drive = `drive-chat:${'a'.repeat(32)}:file`;
const MESSAGES = [
  { _id: 'p1', senderId: 'ana', attachment: 'https://x.com/p1.png', timestamp },
  { _id: 'p2', senderId: 'me', attachment: 'https://x.com/p2.png', message: 'Our trip to the river', timestamp },
  { _id: 'v1', senderId: 'ana', attachment: 'https://x.com/v.m4a', messageType: 'audio', timestamp },
  { _id: 'f1', senderId: 'me', attachment: 'https://x.com/Bill.pdf', timestamp },
  { _id: 'd1', senderId: 'ana', attachment: drive, timestamp },
  { _id: 'l1', senderId: 'ana', message: 'https://www.youtube.com/watch?v=1', timestamp },
];

let tree: renderer.ReactTestRenderer;
const mount = async (Screen: React.ComponentType, params: any) => {
  mockParams = params;
  await act(async () => {
    tree = renderer.create(<Screen />);
  });
};
const open = (data: any = MESSAGES) => {
  if (data instanceof Error) mockGet.mockRejectedValue(data);
  else mockGet.mockResolvedValue({ data });
  return mount(SharedMediaScreen, { connectId: 'ana', connectName: 'Ana Rahman' });
};
const texts = () =>
  tree.root.findAllByType(Text).map(node => [node.props.children].flat(3).filter(x => typeof x !== 'object').join('')).join('\n');
const wording = (node: renderer.ReactTestInstance) =>
  node.props.accessibilityLabel ||
  node.findAllByType(Text).map(text => [text.props.children].flat().join('')).join(' ');
const button = (label: RegExp) => {
  const found = tree.root.findAll(
    node => typeof node.props.onPress === 'function' && !node.props.disabled && label.test(wording(node)),
  );
  if (!found.length) throw new Error(`No button ${label}`);
  // Down to the one that can be pressed, not a component of ours around it
  return found[found.length - 1];
};
const press = async (label: RegExp) => {
  await act(async () => {
    await button(label).props.onPress();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  act(() => tree?.unmount());
  jest.restoreAllMocks();
});

test('opens on the photos with a count for each tab', async () => {
  await open();
  expect(mockGet).toHaveBeenCalledWith('/message/media', expect.objectContaining({ params: { profileId: 'ana', all: 1 } }));
  expect(button(/^Photos, 2$/).props.accessibilityState).toEqual({ selected: true });
  button(/^Files, 3$/);
  button(/^Links, 1$/);
  expect(texts()).toContain('This month');
  expect(tree.root.findByType('ScreenHeader' as any).props.subtitle).toBe('You and Ana Rahman');
});

test('a tapped photo opens full screen at its own place, with who sent it', async () => {
  await open();
  await press(/^Photo · You/);
  const [screen, params] = mockNavigate.mock.calls[0];
  expect(screen).toBe('SharedPhoto');
  expect(params.index).toBe(1);
  expect(params.photos.map((p: any) => p.url)).toEqual(['https://x.com/p1.png', 'https://x.com/p2.png']);
  expect(params.photos[1].caption).toMatch(/^You · /);
});

test('files open, private ones are fetched signed in, and a failed one says so', async () => {
  await open();
  await press(/^Files, 3$/);
  await press(/^Bill\.pdf · PDF · You/);
  expect(Linking.openURL).toHaveBeenCalledWith('https://x.com/Bill.pdf');
  jest.useFakeTimers();
  await press(/^Drive file/);
  jest.useRealTimers();
  expect(mockLoadDrive).toHaveBeenCalledWith(drive);
  expect(mockShare).toHaveBeenCalledWith(mockDriveFile);
  mockLoadDrive.mockRejectedValueOnce(new Error('offline'));
  await press(/^Drive file/);
  expect(texts()).toContain('Not available. Tap to try again');
});

test('a voice message plays, pauses, and stops when another tab opens', async () => {
  await open();
  await press(/^Files, 3$/);
  await press(/^Play Voice message/);
  const status = mockPlay.mock.calls[0][2];
  act(() => status({ isLoaded: true, positionMillis: 1200, durationMillis: 9000 }));
  expect(texts()).toContain('0:01 / 0:09');
  await press(/^Pause Voice message/);
  expect(mockSound.pauseAsync).toHaveBeenCalled();
  await press(/^Play Voice message/);
  expect(mockSound.playAsync).toHaveBeenCalled();
  expect(mockPlay).toHaveBeenCalledTimes(1);
  await press(/^Links, 1$/);
  expect(mockSound.unloadAsync).toHaveBeenCalled();
});

test('links show their site and open it', async () => {
  await open();
  await press(/^Links, 1$/);
  expect(texts()).toContain('watch?v=1');
  await press(/^youtube\.com/);
  expect(Linking.openURL).toHaveBeenCalledWith('https://www.youtube.com/watch?v=1');
});

test('search counts in every tab and points to where the match is', async () => {
  await open();
  await press(/^Links, 1$/);
  act(() => tree.root.findByType(TextInput).props.onChangeText('river'));
  expect(texts()).toContain('No links match “river”.');
  await press(/^See 1 photo$/);
  button(/^Photos, 1$/);
  await press(/^Clear search$/);
  button(/^Photos, 2$/);
});

test('an empty chat says so in plain words and has nothing dead to press', async () => {
  await open([]);
  expect(texts()).toContain('No photos yet');
  expect(texts()).toContain('Photos you and Ana send each other will show up here.');
  expect(texts()).not.toMatch(/See \d|Export|Clear/);
});

test('a failed load can be tried again', async () => {
  await open(new Error('offline'));
  expect(texts()).toContain('Couldn’t load shared media');
  mockGet.mockResolvedValue({ data: MESSAGES });
  await press(/^Try again$/);
  button(/^Photos, 2$/);
});

describe('the full-screen photo', () => {
  const photos = ['a', 'b', 'c'].map(key => ({ key, url: `https://x.com/${key}.png`, caption: `Ana · ${key}` }));

  test('goes to the next and previous photo, and has no arrow past the ends', async () => {
    await mount(SharedPhotoScreen, { photos, index: 1 });
    expect(texts()).toContain('2 / 3');
    expect(texts()).toContain('Ana · b');
    await press(/^Next photo$/);
    expect(texts()).toContain('3 / 3');
    expect(() => button(/^Next photo$/)).toThrow();
    await press(/^Previous photo$/);
    expect(texts()).toContain('2 / 3');
    await press(/^Close photo$/);
    expect(mockGoBack).toHaveBeenCalled();
  });

  test('says so when the photo has to wait for another download', async () => {
    let finish = () => {};
    enqueueDownload('video', 'Video', () => new Promise<void>(resolve => (finish = resolve)));
    mockSave.mockImplementationOnce(url => enqueueDownload(url, 'Photo', async () => {}));
    await mount(SharedPhotoScreen, { photos, index: 0 });
    act(() => {
      button(/^Save photo$/).props.onPress();
    });
    expect(texts()).toContain('Waiting…');
    await act(async () => finish());
    expect(texts()).toContain('Saved');
  });

  test('saves the photo and says so; a failure explains what to do', async () => {
    await mount(SharedPhotoScreen, { photos, index: 0 });
    await press(/^Save photo$/);
    expect(mockSave).toHaveBeenCalledWith('https://x.com/a.png');
    expect(texts()).toContain('Saved');
    await press(/^Next photo$/);
    mockSave.mockRejectedValueOnce(new Error('no'));
    await press(/^Save photo$/);
    expect(Alert.alert).toHaveBeenCalledWith('Photo not saved', expect.any(String), expect.any(Array));
    button(/^Save photo$/);
  });
});
