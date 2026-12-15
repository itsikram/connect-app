// Repeat playlist: on unless turned off, remembered, and the same in the Media
// Player screen and its pop-out.

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockStore.set(key, value);
    },
  },
}));

// A fresh copy of the setting, as when the app starts. React and the renderer
// are loaded again with it so the hooks belong to the same React.
const start = (...names: string[]) => {
  jest.resetModules();
  const React = require('react');
  const renderer = require('react-test-renderer');
  const { act } = renderer;
  const repeat = require('../src/lib/playerRepeat');
  const seen: Record<string, boolean> = {};
  const Probe = ({ name }: { name: string }) => {
    seen[name] = repeat.useRepeatPlaylist();
    return null;
  };
  const mount = async () => {
    await act(async () => {
      renderer.create(
        React.createElement(React.Fragment, null, ...names.map(name => React.createElement(Probe, { key: name, name }))),
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
  };
  return { seen, mount, act, set: repeat.setRepeatPlaylist as (next: boolean) => void };
};

describe('playerRepeat', () => {
  beforeEach(() => mockStore.clear());

  it('repeats the playlist by default', async () => {
    const app = start('page');
    await app.mount();
    expect(app.seen.page).toBe(true);
  });

  it('remembers that it was turned off', async () => {
    mockStore.set('mediaPlayerRepeat', 'off');
    const app = start('page');
    await app.mount();
    expect(app.seen.page).toBe(false);
  });

  it('switches the screen and the pop-out together and saves it', async () => {
    const app = start('page', 'popOut');
    await app.mount();
    await app.act(async () => app.set(false));
    expect(app.seen.page).toBe(false);
    expect(app.seen.popOut).toBe(false);
    expect(mockStore.get('mediaPlayerRepeat')).toBe('off');
    await app.act(async () => app.set(true));
    expect(app.seen.popOut).toBe(true);
    expect(mockStore.get('mediaPlayerRepeat')).toBe('on');
  });
});
