import React from 'react';
import { Alert, Animated, DeviceEventEmitter, FlatList } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import FacebookHeader, { HOME_SCROLL_TOP_EVENT } from '../src/components/FacebookHeader';
import { getHeaderPage } from '../src/components/header/headerPages';
import { getNotificationInfo } from '../src/components/header/notificationInfo';
import { HeaderVisibilityProvider, useHeaderVisibility } from '../src/contexts/HeaderVisibilityContext';
import { ThemeContext } from '../src/contexts/ThemeContext';
import { canOpenSearch, requestSearch } from '../src/lib/appLinkSignals';
import { themes } from '../src/theme/colors';

const mockHandlers: Record<string, (data: any) => void> = {};
const mockEmit = jest.fn();
const mockPost = jest.fn(async (..._args: any[]) => ({ data: {} }));
const mockNavigation = {
  getState: jest.fn(),
  navigate: jest.fn(),
  dispatch: jest.fn(),
};

// Is this header's tab the one on screen?
const mockScreen = { on: true, set: (_on: boolean) => {} };

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-safe-area-context', () => {
  const ReactActual = require('react');
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  return {
    useSafeAreaInsets: () => insets,
    SafeAreaInsetsContext: ReactActual.createContext(insets),
  };
});
jest.mock('@react-navigation/native', () => ({
  StackActions: { pop: () => ({ type: 'POP', payload: { count: 1 } }) },
  useNavigation: () => mockNavigation,
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactActual = require('react');
    const [onScreen, setOnScreen] = ReactActual.useState(mockScreen.on);
    mockScreen.set = setOnScreen;
    ReactActual.useEffect(() => (onScreen ? effect() : undefined), [effect, onScreen]);
  },
}));
jest.mock('react-redux', () => ({
  useSelector: (pick: any) => pick({ profile: { _id: 'me', profilePic: '' } }),
}));
jest.mock('../src/contexts/SocketContext', () => ({
  useSocket: () => ({
    isConnected: true,
    emit: (...args: any[]) => mockEmit(...args),
    on: (name: string, fn: any) => { mockHandlers[name] = fn; },
    off: jest.fn(),
  }),
}));
jest.mock('../src/lib/api', () => ({
  __esModule: true,
  default: { get: async () => ({ data: {} }), post: (...args: any[]) => mockPost(...args) },
}));
jest.mock('../src/components/SearchModal', () => 'SearchModal');
jest.mock('../src/components/ProfileImage', () => 'ProfileImage');
jest.mock('react-native-vector-icons/MaterialIcons', () => 'Icon', { virtual: true });

// The first render loads a lot of modules.
jest.setTimeout(60000);

let tree: ReactTestRenderer.ReactTestRenderer;
let visibility: ReturnType<typeof useHeaderVisibility>;
const Probe = () => {
  visibility = useHeaderVisibility();
  return null;
};

const render = async (props: React.ComponentProps<typeof FacebookHeader> = {}) => {
  await act(async () => {
    tree = ReactTestRenderer.create(
      <ThemeContext.Provider value={{ colors: themes.dark, isDarkMode: true } as any}>
        <HeaderVisibilityProvider>
          <Probe />
          <FacebookHeader {...props} />
        </HeaderVisibilityProvider>
      </ThemeContext.Provider>,
    );
  });
};
const button = (label: string | RegExp) =>
  tree.root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      (typeof label === 'string'
        ? node.props.accessibilityLabel === label
        : label.test(node.props.accessibilityLabel || '')),
  )[0];
const press = async (label: string | RegExp) => act(async () => button(label).props.onPress());
const panel = () => tree.root.findAll(node => typeof node.props.onMarkAllRead === 'function')[0];
const notice = (id: string, extra: any = {}) => ({
  _id: id,
  type: 'postReact',
  text: `Notice ${id}`,
  isSeen: false,
  timestamp: Date.now(),
  ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockScreen.on = true;
  mockNavigation.getState.mockReturnValue({ index: 0, routes: [{ name: 'Home' }] });
});
afterEach(async () => {
  await act(async () => tree?.unmount());
});

describe('which pages show the app header', () => {
  it('shows the logo on tab pages and a title on inner pages', () => {
    expect(getHeaderPage('Home')).toEqual({ show: true });
    expect(getHeaderPage('Connects', 'ConnectsMain')).toEqual({ show: true });
    expect(getHeaderPage('Home', 'SinglePost')).toEqual({ show: true, title: 'Post' });
    expect(getHeaderPage('Menu', 'Settings')).toEqual({ show: true, title: 'Settings' });
  });

  it('stays away from pages with their own top row', () => {
    for (const [tab, screen] of [
      ['Home', 'EditPost'],
      ['Home', 'Camera'],
      ['Videos', 'SingleWatch'],
      ['Menu', undefined],
      ['Menu', 'SinglePost'],
      ['Message', 'MessageList'],
      ['Login', undefined],
    ] as const) {
      expect(getHeaderPage(tab, screen).show).toBe(false);
    }
  });
});

describe('header actions', () => {
  it('logo scrolls Home to the top, and opens Home from another tab', async () => {
    const onTop = jest.fn();
    const subscription = DeviceEventEmitter.addListener(HOME_SCROLL_TOP_EVENT, onTop);
    await render();
    await press(/^Connect/);
    expect(onTop).toHaveBeenCalledTimes(1);
    expect(mockNavigation.navigate).not.toHaveBeenCalled();

    mockNavigation.getState.mockReturnValue({ index: 1, routes: [{ name: 'Home' }, { name: 'Connects' }] });
    await press(/^Connect/);
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Home', { screen: 'HomeMain' });
    subscription.remove();
  });

  it('back pops the inner page, or returns to the tab when there is nothing to pop', async () => {
    mockNavigation.getState.mockReturnValue({
      index: 0,
      routes: [{ name: 'Home', state: { key: 'stack-1', index: 1 } }],
    });
    await render({ title: 'Post' });
    await press('Go back');
    expect(mockNavigation.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'POP', target: 'stack-1' }),
    );

    mockNavigation.getState.mockReturnValue({
      index: 0,
      routes: [{ name: 'Menu', state: { key: 'stack-2', index: 0 } }],
    });
    await press('Go back');
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Menu', { screen: 'MenuHome' });
  });

  it('search, AI and profile open', async () => {
    const onOpenAIAgent = jest.fn();
    const onLongPressAIAgent = jest.fn();
    await render({ onOpenAIAgent, onLongPressAIAgent });
    await press('Search');
    expect(tree.root.findByType('SearchModal' as any).props.visible).toBe(true);
    await press('Open AI Agent');
    await act(async () => button('Open AI Agent').props.onLongPress());
    expect(onOpenAIAgent).toHaveBeenCalledTimes(1);
    expect(onLongPressAIAgent).toHaveBeenCalledTimes(1);
    await press('Your profile');
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Menu', { screen: 'MyProfile' });
  });
});

describe('notifications', () => {
  it('counts unread ones, without messages, and opens the target', async () => {
    await render();
    await act(async () =>
      mockHandlers.oldNotifications([
        notice('a', { data: { postId: 'a'.repeat(24) } }),
        notice('b', { type: 'message' }),
        notice('c', { isSeen: true }),
      ]),
    );
    expect(button(/^Notifications, 1 unread/)).toBeTruthy();

    await press(/^Notifications/);
    expect(panel().props.visible).toBe(true);
    expect(tree.root.findByType(FlatList).props.data).toHaveLength(3);

    await act(async () => panel().props.onOpen(panel().props.notifications[2]));
    expect(mockPost).toHaveBeenCalledWith('/notification/view', { notificationId: 'a' });
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Home', {
      screen: 'SinglePost',
      params: { postId: 'a'.repeat(24) },
    });
    expect(panel().props.visible).toBe(false);
  });

  it('marks all read, and deletes one from its options', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await render();
    await act(async () => mockHandlers.oldNotifications([notice('a'), notice('b')]));
    await press(/^Notifications/);

    await act(async () => panel().props.onMore(panel().props.notifications[0]));
    const remove = (alert.mock.calls[0][2] as any[]).find(option => option.text === 'Delete');
    expect(mockPost).not.toHaveBeenCalled();
    await act(async () => remove.onPress());
    expect(mockPost).toHaveBeenCalledWith('/notification/delete', { notificationId: 'b' });
    expect(panel().props.notifications.map((n: any) => n._id)).toEqual(['a']);

    await act(async () => panel().props.onMarkAllRead());
    expect(mockPost).toHaveBeenCalledWith('/notification/viewall', { profile: 'me' });
    expect(button('Notifications')).toBeTruthy();
    alert.mockRestore();
  });

  it('uses the types the server sends, and only real photos', () => {
    expect(getNotificationInfo({ type: 'connectReq' }).icon).toBe('person-add');
    expect(getNotificationInfo({ type: 'postReact', data: { reactType: 'love' } }).react).toBe('love');
    expect(getNotificationInfo({ type: 'unknown' }).icon).toBe('notifications');
    expect(getNotificationInfo({ icon: '/logo192.png' }).avatar).toBe('');
    expect(getNotificationInfo({ icon: 'https://example.com/a.jpg' }).avatar).toBe('https://example.com/a.jpg');
  });
});

describe('game invitations', () => {
  const GAMES = [
    ['ludo', 'LudoGame', { slotIndex: 2 }],
    ['chess', 'ChessGame', true],
    ['carrom', 'CarromGame', true],
  ] as const;
  const invite = (game: string) => ({ gameId: `${game}-1`, inviteId: `${game}-i`, from: 'karim', name: 'Karim', slotIndex: 2 });

  it.each(GAMES)('%s: asked for, accepted on its own screen, and turned down', async (game, screen, acceptInvite) => {
    await render();
    expect(mockEmit).toHaveBeenCalledWith(`${game}:invites:get`, {});
    await act(async () => mockHandlers[`${game}:invite`](invite(game)));
    await press(/^Notifications/);
    expect(panel().props.gameInvites).toEqual([{ ...invite(game), game }]);

    await act(async () => panel().props.onAcceptInvite(panel().props.gameInvites[0]));
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Menu', { screen, params: { gameId: `${game}-1`, acceptInvite } });
    expect(mockPost).toHaveBeenCalledWith(`/notification/resolve-${game}-invite`, { gameId: `${game}-1`, inviterId: 'karim' });
    expect(panel().props.gameInvites).toEqual([]);

    await act(async () => mockHandlers[`${game}:invites`]({ invites: [invite(game)] }));
    await act(async () => panel().props.onRejectInvite(panel().props.gameInvites[0]));
    expect(mockEmit).toHaveBeenCalledWith(`${game}:invites:dismiss`, { gameId: `${game}-1`, by: 'karim' });
    expect(panel().props.gameInvites).toEqual([]);
  });

  it("keeps the other games' invitations when one game's list arrives", async () => {
    await render();
    for (const [game] of GAMES) await act(async () => mockHandlers[`${game}:invite`](invite(game)));
    await act(async () => mockHandlers['chess:invites']({ invites: [] }));
    await press(/^Notifications/);
    expect(panel().props.gameInvites.map((item: any) => item.game).sort()).toEqual(['carrom', 'ludo']);
  });

  it.each(GAMES)('%s: a tap on its notification opens the game', async (game, screen) => {
    await render();
    const data = { gameId: `${game}-1`, inviterId: 'karim' };
    await act(async () => mockHandlers.oldNotifications([notice('g', { type: `${game}_invite`, data })]));
    await press(/^Notifications/);
    expect(panel().props.gameInvites).toEqual([expect.objectContaining({ game, gameId: `${game}-1`, from: 'karim' })]);
    await act(async () => panel().props.onOpen(panel().props.notifications[0]));
    expect(mockNavigation.navigate).toHaveBeenCalledWith('Menu', { screen, params: { gameId: `${game}-1` } });
    expect(getNotificationInfo({ type: `${game}_invite` }).label).toMatch(/invite$/);
  });
});

describe('hiding while scrolling', () => {
  const scrollTo = (y: number) =>
    act(async () => {
      visibility.onScroll({
        nativeEvent: {
          contentOffset: { x: 0, y },
          contentSize: { width: 360, height: 4000 },
          layoutMeasurement: { width: 360, height: 800 },
        },
      } as any);
    });

  it('goes down hidden, comes back on the way up and at the top', async () => {
    let offset = 0;
    await render();
    const timing = jest.spyOn(Animated, 'timing').mockImplementation(((value: any, config: any) => {
      if (value === visibility.translateY) offset = config.toValue;
      return { start: () => {}, stop: () => {}, reset: () => {} };
    }) as any);

    await scrollTo(30);
    expect(offset).toBe(0);
    await scrollTo(60);
    await scrollTo(300);
    expect(offset).toBeLessThan(-56);
    await scrollTo(296); // a twitch is not a scroll
    expect(offset).toBeLessThan(-56);
    await scrollTo(270);
    expect(offset).toBe(0);
    await scrollTo(3200);
    expect(offset).toBeLessThan(-56);
    await scrollTo(3260); // the bounce past the end settles back at 3200
    await scrollTo(3200);
    expect(offset).toBeLessThan(-56);
    await scrollTo(0);
    expect(offset).toBe(0);
    timing.mockRestore();
  });
});

describe('a search somebody asked for elsewhere', () => {
  const search = () => tree.root.findByType('SearchModal' as any).props;

  it('a hashtag opens it in the header on screen', async () => {
    await render();
    await act(async () => { DeviceEventEmitter.emit('open-hashtag-search', '#dhaka'); });
    expect(search()).toMatchObject({ visible: true, initialQuery: '#dhaka' });
  });

  it('the header of another tab stays closed, also later on', async () => {
    mockScreen.on = false;
    await render();
    await act(async () => { DeviceEventEmitter.emit('open-hashtag-search', '#dhaka'); });
    await act(async () => mockScreen.set(true));
    expect(search().visible).toBe(false);
  });

  it('on a page without a header it opens in the header of Home, unless the page has its own', async () => {
    mockScreen.on = false;
    await render({ blurTab: 'Home' });
    const leave = canOpenSearch(); // an open chat
    await act(async () => { DeviceEventEmitter.emit('open-hashtag-search', '#dhaka'); });
    expect(search().visible).toBe(false);
    leave();
    leave();
    await act(async () => { DeviceEventEmitter.emit('open-hashtag-search', '#dhaka'); });
    expect(search()).toMatchObject({ visible: true, initialQuery: '#dhaka' });
  });

  it('a link opens it as soon as its page is on screen, once', async () => {
    mockScreen.on = false;
    await render();
    await act(async () => requestSearch('river'));
    expect(search().visible).toBe(false);
    await act(async () => mockScreen.set(true));
    expect(search()).toMatchObject({ visible: true, initialQuery: 'river' });
    await act(async () => search().onClose());
    await act(async () => mockScreen.set(false));
    await act(async () => mockScreen.set(true));
    expect(search().visible).toBe(false);
  });
});
