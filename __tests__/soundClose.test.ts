const mockPlayers: any[] = [];
const mockLoaded = { isLoaded: true, currentTime: 0, duration: 2 };
let mockStatus: any = mockLoaded; // of the next player made

jest.mock('expo-audio', () => ({
  AudioQuality: {},
  IOSOutputFormat: {},
  RecordingPresets: { HIGH_QUALITY: {} },
  setAudioModeAsync: async () => undefined,
  createAudioPlayer: (source: any) => {
    const listeners = new Set<any>();
    const player: any = {
      source,
      released: false,
      removed: false,
      playing: false,
      currentStatus: mockStatus,
      addListener: (_name: string, listener: any) => {
        listeners.add(listener);
        return { remove: () => listeners.delete(listener) };
      },
      send: (status: any) => [...listeners].forEach((listener) => listener(status)),
      // As the native module does: a released player answers with an error.
      check: () => {
        if (player.released) throw new Error('Cannot use shared object that was already released');
      },
      play: () => { player.check(); player.playing = true; },
      pause: () => { player.check(); player.playing = false; },
      seekTo: async () => player.check(),
      replace: (next: any) => { player.check(); player.source = next; },
      remove: () => { player.check(); player.removed = true; },
      release: () => { player.released = true; },
    };
    mockPlayers.push(player);
    return player;
  },
}));
jest.mock('expo-audio/build/AudioModule', () => ({}));
jest.mock('expo-video', () => ({ useVideoPlayer: () => null, VideoView: () => null }));
jest.mock('../src/lib/expoGo', () => ({ isExpoGo: false }));
jest.mock('../src/lib/callSession', () => ({ isCallBusy: () => false }));

const { Audio } = require('../src/lib/avCompat');
const nextTurn = () => new Promise((done) => setTimeout(() => done(undefined), 5));

beforeEach(() => {
  mockPlayers.length = 0;
  mockStatus = mockLoaded;
});

test('closing a sound gives its channel back to the phone', async () => {
  const { sound } = await Audio.Sound.createAsync(1, { shouldPlay: true });
  await sound.unloadAsync();
  await nextTurn();
  expect(mockPlayers[0]).toMatchObject({ removed: true, released: true });
  // A second time is harmless.
  await expect(sound.unloadAsync()).resolves.toBeUndefined();
});

test('a closed sound does nothing and says it is not loaded', async () => {
  const { sound } = await Audio.Sound.createAsync(1);
  await sound.unloadAsync();
  await nextTurn();
  for (const call of ['playAsync', 'pauseAsync', 'stopAsync', 'replayAsync', 'getStatusAsync']) {
    expect((await sound[call]()).isLoaded).toBe(false);
  }
  expect((await sound.setPositionAsync(500)).isLoaded).toBe(false);
  expect((await sound.setVolumeAsync(1)).isLoaded).toBe(false);
  expect(() => sound.setOnPlaybackStatusUpdate(null)).not.toThrow();
});

test('closing it inside its own "finished" event waits until the event is over', async () => {
  let releasedInside: boolean | null = null;
  const { sound } = await Audio.Sound.createAsync(1, { shouldPlay: true }, (status: any) => {
    if (!status.didJustFinish) return;
    sound.unloadAsync();
    releasedInside = mockPlayers[0].released;
  });
  mockPlayers[0].send({ isLoaded: true, didJustFinish: true });
  expect(releasedInside).toBe(false);
  await nextTurn();
  expect(mockPlayers[0].released).toBe(true);
});

test('a closed sound can be loaded again and still reports', async () => {
  const seen: any[] = [];
  const sound = new Audio.Sound();
  sound.setOnPlaybackStatusUpdate((status: any) => seen.push(status.positionMillis));
  await sound.unloadAsync();
  await nextTurn();
  expect((await sound.loadAsync(2, { shouldPlay: true })).isLoaded).toBe(true);
  expect(mockPlayers).toHaveLength(2);
  expect(mockPlayers[1]).toMatchObject({ source: 2, playing: true, released: false });
  mockPlayers[1].send({ isLoaded: true, currentTime: 1.5 });
  expect(seen).toEqual([1500]);
});

test('a sound that cannot be loaded is closed as well', async () => {
  mockStatus = { isLoaded: false, error: 'no more tracks' };
  await expect(Audio.Sound.createAsync(1)).rejects.toThrow('no more tracks');
  await nextTurn();
  expect(mockPlayers[0]).toMatchObject({ removed: true, released: true });
});
