// Opening links to the website (src/lib/appLinks.ts): once, only for someone
// signed in and past the app lock, and never in a circle with the browser.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

jest.setTimeout(30000);
const initialOS = Platform.OS;
const SITE = 'https://connect-bd.online';

type Os = 'android' | 'ios';
let tree: renderer.ReactTestRenderer | undefined;
let clock = 1_000_000;

const load = (os: Os, { firstLink = null as string | null, restarted = false } = {}) => {
  jest.resetModules();
  const urlListeners = new Set<(event: { url: string }) => void>();
  const linking = {
    openURL: jest.fn(async (_url: string) => true),
    getInitialURL: jest.fn(async () => firstLink),
    addEventListener: (_event: string, listener: any) => {
      urlListeners.add(listener);
      return { remove: () => urlListeners.delete(listener) };
    },
  };
  const alert = jest.fn();
  jest.doMock('react', () => React);
  jest.doMock('react-native', () => ({
    Alert: { alert }, DeviceEventEmitter, Linking: linking, NativeModules, Platform,
  }));
  const navigate = jest.fn();
  jest.doMock('../src/lib/navigationService', () => ({ navigate }));
  const get = jest.fn();
  jest.doMock('../src/lib/api', () => ({ __esModule: true, default: { get } }));
  jest.doMock('../src/lib/accountVault', () => ({ getAccounts: () => ({ active: { profileId: 'me' } }) }));
  jest.doMock('../src/lib/accountOpen', () => ({ takeRestartMark: async () => restarted }));
  const waiting: string[] = [];
  const native = {
    take: jest.fn(async () => waiting.shift() ?? null),
    openInBrowser: jest.fn(async (_link: string) => true),
  };
  (Platform as any).OS = os;
  NativeModules.AppLinks = os === 'android' ? native : undefined;
  const lock = require('../src/lib/appLockState');
  const links = require('../src/lib/appLinks');
  const Probe = ({ signedIn }: { signedIn: boolean }) => {
    links.useAppLinks(signedIn);
    return null;
  };
  const step = (run: () => void) => act(async () => run());
  return {
    alert, get, linking, links, lock, native, navigate, step,
    show: (signedIn: boolean) =>
      step(() => {
        const element = React.createElement(Probe, { signedIn });
        if (tree) tree.update(element);
        else tree = renderer.create(element);
      }),
    /** A link was tapped on the phone; `told` when the app was running. */
    tap: (link: string, told = true) =>
      step(() => {
        if (os === 'ios') urlListeners.forEach(listener => listener({ url: link }));
        else {
          waiting.push(link);
          if (told) DeviceEventEmitter.emit('AppLinkReceived', null);
        }
      }),
  };
};
const post = (id: string) => ['Home', { screen: 'SinglePost', initial: false, params: { postId: id } }];

beforeEach(() => {
  clock = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
});
afterAll(() => {
  (Platform as any).OS = initialOS;
  delete NativeModules.AppLinks;
});

describe.each<Os>(['android', 'ios'])('a tapped link on %s', os => {
  it('opens its page, once', async () => {
    const app = load(os);
    app.lock.setAppLockDecided(true);
    await app.show(true);
    await app.tap(`${SITE}/post/1`);
    await app.tap(`${SITE}/post/2`);
    // The app is left and comes back.
    await app.step(() => app.lock.setAppLockDecided(false));
    await app.step(() => app.lock.setAppLockDecided(true));
    expect(app.navigate.mock.calls).toEqual([post('1'), post('2')]);
  });

  it('waits for the sign-in and the unlock', async () => {
    const app = load(os);
    await app.show(false);
    await app.tap(`${SITE}/post/1`);
    await app.show(true);
    await app.step(() => {
      app.lock.setAppLockShown(true);
      app.lock.setAppLockDecided(true);
    });
    expect(app.navigate).not.toHaveBeenCalled();
    await app.step(() => app.lock.setAppLockShown(false));
    expect(app.navigate.mock.calls).toEqual([post('1')]);
  });
});

it('Android: opens the link that started the app', async () => {
  const app = load('android');
  app.lock.setAppLockDecided(true);
  await app.tap(`${SITE}/post/1`, false);
  await app.show(true);
  expect(app.navigate.mock.calls).toEqual([post('1')]);
});

it('Android: keeps the link when the app locks at that very moment, but not for ever', async () => {
  const app = load('android');
  app.lock.setAppLockDecided(true);
  await app.show(true);
  const lockWhileAsked = () =>
    app.native.take.mockImplementationOnce(async () => {
      app.lock.setAppLockShown(true);
      return `${SITE}/post/9`;
    });
  lockWhileAsked();
  await app.step(() => DeviceEventEmitter.emit('AppLinkReceived', null));
  expect(app.navigate).not.toHaveBeenCalled();
  clock += 60_000;
  await app.step(() => app.lock.setAppLockShown(false));
  expect(app.navigate.mock.calls).toEqual([post('9')]);

  lockWhileAsked();
  await app.step(() => DeviceEventEmitter.emit('AppLinkReceived', null));
  clock += 11 * 60_000;
  await app.step(() => app.lock.setAppLockShown(false));
  expect(app.navigate).toHaveBeenCalledTimes(1);
});

describe('iPhone: the link that started the app', () => {
  it('opens, once', async () => {
    const app = load('ios', { firstLink: `${SITE}/post/1` });
    app.lock.setAppLockDecided(true);
    await app.show(true);
    await app.show(false);
    await app.show(true);
    expect(app.navigate.mock.calls).toEqual([post('1')]);
  });
  it('does not open again when switching accounts restarts the code', async () => {
    const app = load('ios', { firstLink: `${SITE}/post/1`, restarted: true });
    app.lock.setAppLockDecided(true);
    await app.show(true);
    expect(app.navigate).not.toHaveBeenCalled();
  });
  it('is left alone when it belongs to a widget or the share extension', async () => {
    const app = load('ios', { firstLink: 'connect://assistant/ask' });
    app.lock.setAppLockDecided(true);
    await app.show(true);
    await app.tap('connect://expo-sharing');
    expect(app.navigate).not.toHaveBeenCalled();
    expect(app.linking.openURL).not.toHaveBeenCalled();
  });
});

describe('people', () => {
  const open = async (page: string, answer: Promise<any>) => {
    const app = load('android');
    app.get.mockReturnValue(answer);
    await app.step(() => expect(app.links.openAppLink(`${SITE}${page}`)).toBe(true));
    return app;
  };
  const rahim = { _id: 'r1', fullName: 'Rahim', profilePic: 'p.png' };

  it('opens a profile by its name', async () => {
    const app = await open('/rahim', Promise.resolve({ data: rahim }));
    expect(app.get).toHaveBeenCalledWith('/profile', { params: { profileId: 'rahim', lite: 1 } });
    expect(app.navigate.mock.calls).toEqual([['Home', { screen: 'ConnectProfile', initial: false, params: { connectId: 'r1' } }]]);
  });
  it('opens the chat', async () => {
    const app = await open('/message/r1', Promise.resolve({ data: rahim }));
    expect(app.navigate.mock.calls).toEqual([['Message', { screen: 'SingleMessage', initial: false, params: { connect: rahim } }]]);
  });
  it('opens my own page, on the tab that was asked for', async () => {
    const app = await open('/ikram/videos', Promise.resolve({ data: { _id: 'me' } }));
    expect(app.navigate.mock.calls).toEqual([['Menu', { screen: 'MyProfile', initial: false, params: { tab: 'Videos' } }]]);
  });
  it('sends a name nobody has to the browser: it may be a new page', async () => {
    const app = await open('/offers', Promise.reject({ response: { status: 404 } }));
    expect(app.navigate).not.toHaveBeenCalled();
    expect(app.native.openInBrowser).toHaveBeenCalledWith(`${SITE}/offers`);
  });
  it('says so when there is no connection', async () => {
    const app = await open('/rahim', Promise.reject(new Error('Network Error')));
    expect(app.alert).toHaveBeenCalledWith('Link not opened', expect.stringContaining('internet'));
    expect(app.native.openInBrowser).not.toHaveBeenCalled();
  });
  it('drops a slow answer when another link was opened meanwhile', async () => {
    const app = load('android');
    let answer: (value: any) => void = () => {};
    app.get.mockReturnValue(new Promise(resolve => { answer = resolve; }));
    app.links.openAppLink(`${SITE}/rahim`);
    app.links.openAppLink(`${SITE}/post/5`);
    await app.step(() => answer({ data: rahim }));
    expect(app.navigate.mock.calls).toEqual([post('5')]);
  });
});

describe('pages only the website has', () => {
  it('Android: go to the browser itself, never back to this app', async () => {
    const app = load('android');
    await app.step(() => app.links.openAppLink(`${SITE}/download-app`));
    expect(app.native.openInBrowser).toHaveBeenCalledWith(`${SITE}/download-app`);
    expect(app.linking.openURL).not.toHaveBeenCalled();
  });
  it('iPhone: go to Safari', async () => {
    const app = load('ios');
    await app.step(() => app.links.openAppLink('connect://groups'));
    expect(app.linking.openURL).toHaveBeenCalledWith(`${SITE}/groups`);
  });
});

it('links inside chats and posts: ours open here, others in the browser', async () => {
  const app = load('android');
  const { openLink } = require('../src/lib/linkText');
  await app.step(() => {
    openLink(`${SITE}/post/3`);
    openLink('www.connect-bd.online/watch/4');
    openLink('https://example.com/post/3');
  });
  expect(app.navigate.mock.calls).toEqual([
    post('3'),
    ['Videos', { screen: 'SingleWatch', initial: false, params: { watchId: '4' } }],
  ]);
  expect(app.linking.openURL.mock.calls).toEqual([['https://example.com/post/3']]);
});

it('search opens on the page on screen when that has a header', async () => {
  const app = load('android');
  const { onSearchRequest, takeSearchRequest } = require('../src/lib/appLinkSignals');
  const opened: (string | null)[] = [];
  const header = onSearchRequest(() => opened.push(takeSearchRequest()));
  app.links.openAppLink(`${SITE}/search?input=dhaka`);
  header.remove();
  expect(opened).toEqual(['dhaka']);
  expect(app.navigate).not.toHaveBeenCalled();
});

it('search opens on Home, whose header has it, when no page on screen has one', async () => {
  const app = load('android');
  const { takeSearchRequest } = require('../src/lib/appLinkSignals');
  app.links.openAppLink(`${SITE}/search?input=dhaka`);
  expect(app.navigate.mock.calls).toEqual([['Home', { screen: 'HomeMain' }]]);
  expect(takeSearchRequest()).toBe('dhaka');
  expect(takeSearchRequest()).toBeNull();
  app.links.openAppLink(`${SITE}/search?input=dhaka`);
  clock += 16_000;
  expect(takeSearchRequest()).toBeNull();
});

it('closes what covers the page before it opens, but not for the browser', async () => {
  const app = load('android');
  const { APP_LINK_OPENS } = require('../src/lib/appLinkSignals');
  const opened: number[] = [];
  const sub = DeviceEventEmitter.addListener(APP_LINK_OPENS, () => opened.push(app.navigate.mock.calls.length));
  await app.step(() => {
    app.links.openAppLink(`${SITE}/post/3`);
    app.links.openAppLink(`${SITE}/privacy`);
  });
  sub.remove();
  expect(opened).toEqual([0]);
});
