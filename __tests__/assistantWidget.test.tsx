// A tap on a Connect home screen widget (src/lib/assistantWidget.ts): opens
// the assistant, or the screen of a Notes, Health, Ludo or Music button, once,
// only for someone signed in and past the app lock. And what the app tells the
// widgets.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

jest.setTimeout(30000);
const initialOS = Platform.OS;

type Os = 'android' | 'ios';
let tree: renderer.ReactTestRenderer | undefined;
let clock = 1_000_000;

/** `old`: a build from before the widgets worked by themselves. */
const load = (os: Os, hasWidgets = true, old = false) => {
  // Only the app's own two modules start afresh; React and React Native stay.
  jest.resetModules();
  jest.doMock('react', () => React);
  jest.doMock('react-native', () => ({ DeviceEventEmitter, NativeModules, Platform }));
  const waiting: string[] = [];
  // What was typed or said in the widget's ask window (Android).
  const texts: string[] = [];
  const listeners: Record<string, Set<(event?: unknown) => void>> = {
    onLaunch: new Set(),
    onMusic: new Set(),
  };
  const native: Record<string, any> = {
    takeLaunch: jest.fn(async () => waiting.shift() ?? null),
    setLanguage: jest.fn(async () => {}),
    canAdd: jest.fn(async () => true),
    add: jest.fn(async () => true),
    addListener: (event: string, listener: (event?: unknown) => void) => {
      listeners[event].add(listener);
      return { remove: () => listeners[event].delete(listener) };
    },
  };
  if (!old) {
    Object.assign(native, {
      takeText: jest.fn(async () => texts.shift() ?? null),
      setPrivate: jest.fn(),
      setHealth: jest.fn(),
      setMusic: jest.fn(),
      setSession: jest.fn(async () => {}),
      refresh: jest.fn(),
      takeHealth: jest.fn(async () => '[]'),
      stopMusic: jest.fn(),
      takeMusic: jest.fn(async () => '{}'),
    });
  }
  jest.doMock('expo-modules-core', () => ({
    requireOptionalNativeModule: (name: string) =>
      os === 'ios' && hasWidgets && name === 'ConnectAssistantWidget' ? native : null,
  }));
  (Platform as any).OS = os;
  NativeModules.AssistantWidget = os === 'android' && hasWidgets ? native : undefined;
  const lock = require('../src/lib/appLockState');
  const widgets = require('../src/lib/assistantWidget');
  const opened: string[] = [];
  const screens: object[] = [];
  const Probe = ({ signedIn }: { signedIn: boolean }) => {
    widgets.useAssistantLaunch(
      signedIn,
      (launch: string, text?: string) => opened.push(text ? `${launch}: ${text}` : launch),
      (open: object) => screens.push(open),
    );
    return null;
  };
  const step = (run: () => void) => act(async () => run());
  return {
    lock, native, opened, screens, texts, widgets, step,
    /** A button of the Music widget, while the app runs. */
    press: (command: unknown) =>
      step(() => {
        if (os === 'android') DeviceEventEmitter.emit('AssistantWidgetMusic', { command });
        else listeners.onMusic.forEach(listener => listener({ command }));
      }),
    show: (signedIn: boolean) =>
      step(() => {
        const element = React.createElement(Probe, { signedIn });
        if (tree) tree.update(element);
        else tree = renderer.create(element);
      }),
    /** The native side got a tap; `told` when the app was running. */
    tap: (launch: string, told = true) =>
      step(() => {
        waiting.push(launch);
        if (!told) return;
        if (os === 'android') DeviceEventEmitter.emit('AssistantWidgetLaunch', null);
        else listeners.onLaunch.forEach(listener => listener());
      }),
  };
};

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
  delete NativeModules.AssistantWidget;
});

// "<kind>", "<kind>/<a>" or "<kind>/<a>/<b>", as the native sides hand it over.
const GOOD_SCREENS: [string, object][] = [
  ['notes', { kind: 'notes' }],
  ['note/new', { kind: 'note', a: 'new' }],
  ['note/64f0c0ffee64f0c0ffee64f0', { kind: 'note', a: '64f0c0ffee64f0c0ffee64f0' }],
  ['health', { kind: 'health' }],
  ['health/heart', { kind: 'health', a: 'heart' }],
  ['ludo', { kind: 'ludo' }],
  ['ludo/game_1', { kind: 'ludo', a: 'game_1' }],
  ['ludo/game-1/2', { kind: 'ludo', a: 'game-1', b: '2' }],
  ['music', { kind: 'music' }],
];
// Any app can open such a link: a part with other letters, too long, missing,
// or one too many drops the whole tap.
const BAD_LAUNCHES = [
  'ask/now',
  'tasks/1',
  'voice/x/y',
  'note',
  'notes/1',
  'music/next',
  'health/heart/now',
  'ludo/a/b/c',
  'note/a b',
  'note/../x',
  'note/',
  '/note',
  'note//x',
  'note/a?b=c',
  'note/%2e%2e',
  'health/héart',
  `ludo/${'x'.repeat(65)}`,
  'NOTE/new',
  'constructor',
  '__proto__',
  'photos',
];

describe.each<Os>(['android', 'ios'])('on %s', os => {
  it('opens what was tapped, once', async () => {
    const app = load(os);
    app.lock.setAppLockDecided(true);
    await app.show(true);
    await app.tap('tasks');
    await app.tap('voice');
    await app.step(() => app.lock.setAppLockDecided(false));
    await app.step(() => app.lock.setAppLockDecided(true));
    expect(app.opened).toEqual(['tasks', 'voice']);
  });

  it('keeps the tap that started the app until someone is signed in', async () => {
    const app = load(os);
    app.lock.setAppLockDecided(true);
    await app.tap('ask', false);
    await app.show(false);
    expect(app.opened).toEqual([]);
    await app.show(true);
    expect(app.opened).toEqual(['ask']);
  });

  it('waits until it is known whether the app locks, and then for the unlock', async () => {
    const app = load(os);
    await app.tap('message', false);
    await app.show(true);
    expect(app.opened).toEqual([]);
    await app.step(() => {
      app.lock.setAppLockShown(true);
      app.lock.setAppLockDecided(true);
    });
    expect(app.opened).toEqual([]);
    expect(app.native.takeLaunch).not.toHaveBeenCalled();
    await app.step(() => app.lock.setAppLockShown(false));
    expect(app.opened).toEqual(['message']);
  });

  it('keeps a tap when the app locks at that very moment, but not for ever', async () => {
    const app = load(os);
    app.lock.setAppLockDecided(true);
    await app.show(true);
    const lockWhileAsked = () =>
      app.native.takeLaunch.mockImplementationOnce(async () => {
        app.lock.setAppLockShown(true);
        return 'voice';
      });
    lockWhileAsked();
    await app.tap('ask'); // the native side answers "voice" once here
    expect(app.opened).toEqual([]);
    app.native.takeLaunch.mockImplementation(async () => null);
    clock += 60_000;
    await app.step(() => app.lock.setAppLockShown(false));
    expect(app.opened).toEqual(['voice']);

    lockWhileAsked();
    await app.tap('ask');
    clock += 6 * 60_000;
    await app.step(() => app.lock.setAppLockShown(false));
    expect(app.opened).toEqual(['voice']);
  });

  it('ignores anything that is not one of our buttons', async () => {
    const app = load(os);
    app.lock.setAppLockDecided(true);
    await app.show(true);
    for (const launch of ['send 100 to Bob', 'toString', '', 'ASK', ...BAD_LAUNCHES]) await app.tap(launch);
    expect(app.opened).toEqual([]);
    expect(app.screens).toEqual([]);
  });

  it('opens the screen of a Notes, Health, Ludo or Music button, never the assistant', async () => {
    const app = load(os);
    app.lock.setAppLockDecided(true);
    await app.show(true);
    for (const [launch] of GOOD_SCREENS) await app.tap(launch);
    expect(app.opened).toEqual([]);
    expect(app.screens).toEqual(GOOD_SCREENS.map(([, open]) => open));
  });

  it('keeps such a button waiting for the sign-in and the unlock too', async () => {
    const app = load(os);
    await app.tap('ludo/game_1/2', false);
    await app.show(false);
    await app.step(() => {
      app.lock.setAppLockShown(true);
      app.lock.setAppLockDecided(true);
    });
    await app.show(true);
    expect(app.native.takeLaunch).not.toHaveBeenCalled();
    await app.step(() => app.lock.setAppLockShown(false));
    expect(app.screens).toEqual([{ kind: 'ludo', a: 'game_1', b: '2' }]);
    expect(app.opened).toEqual([]);
  });

  it('brings along what was already asked in the widget: Android, and "ask" only', async () => {
    const app = load(os);
    app.lock.setAppLockDecided(true);
    await app.show(true);
    app.texts.push('  What is on today?  ');
    await app.tap('tasks');
    await app.tap('ask');
    await app.tap('ask');
    if (os === 'android') {
      expect(app.opened).toEqual(['tasks', 'ask: What is on today?', 'ask']);
      expect(app.native.takeText).toHaveBeenCalledTimes(2);
    } else {
      expect(app.opened).toEqual(['tasks', 'ask', 'ask']);
      expect(app.native.takeText).not.toHaveBeenCalled();
    }
  });

  it('works with a build from before the widgets worked by themselves', async () => {
    const app = load(os, true, true);
    app.lock.setAppLockDecided(true);
    await app.show(true);
    await app.tap('ask');
    await app.tap('music');
    expect(app.opened).toEqual(['ask']);
    expect(app.screens).toEqual([{ kind: 'music' }]);
    const w = app.widgets;
    expect(() => {
      w.setAssistantWidgetPrivate(true);
      w.setAssistantWidgetHealth('{}');
      w.setAssistantWidgetMusic('{}');
      w.setAssistantWidgetSession('{}');
      w.refreshAssistantWidgets();
      w.stopAssistantWidgetMusic();
    }).not.toThrow();
    await expect(w.takeAssistantText()).resolves.toBeNull();
    await expect(w.takeAssistantWidgetHealth('p1')).resolves.toBeNull();
    await expect(w.takeAssistantWidgetMusic()).resolves.toBeNull();
  });

  it('tells the widgets what the app knows, the same thing only once', async () => {
    const app = load(os);
    const w = app.widgets;
    w.setAssistantWidgetPrivate(true);
    w.setAssistantWidgetPrivate(false);
    w.setAssistantWidgetHealth('{"account":"p1"}');
    w.setAssistantWidgetHealth('{"account":"p1"}');
    w.setAssistantWidgetHealth('');
    w.setAssistantWidgetMusic('{"items":[]}');
    w.setAssistantWidgetMusic('{"items":[]}');
    w.refreshAssistantWidgets();
    expect(app.native.setPrivate.mock.calls).toEqual([[true], [false]]);
    expect(app.native.setHealth.mock.calls).toEqual([['{"account":"p1"}'], ['']]);
    expect(app.native.setMusic.mock.calls).toEqual([['{"items":[]}']]);
    expect(app.native.refresh).toHaveBeenCalledTimes(1);

    // The session is for the iPhone's widgets; the rest here is Android's.
    w.setAssistantWidgetSession('{"userId":"p1"}');
    w.setAssistantWidgetSession('{"userId":"p1"}');
    w.stopAssistantWidgetMusic();
    const typed = await w.takeAssistantWidgetHealth('p1');
    const progress = await w.takeAssistantWidgetMusic();
    if (os === 'ios') {
      expect(app.native.setSession.mock.calls).toEqual([['{"userId":"p1"}']]);
      expect(app.native.stopMusic).not.toHaveBeenCalled();
      expect([typed, progress]).toEqual([null, null]);
    } else {
      expect(app.native.setSession).not.toHaveBeenCalled();
      expect(app.native.stopMusic).toHaveBeenCalledTimes(1);
      expect(app.native.takeHealth.mock.calls).toEqual([['p1']]);
      expect([typed, progress]).toEqual(['[]', '{}']);
    }
  });

  it('passes on the buttons of the Music widget, and nothing else', async () => {
    const app = load(os);
    const pressed: string[] = [];
    const stop = app.widgets.onAssistantWidgetMusic((command: string) => pressed.push(command));
    for (const command of ['toggle', 'next', 'prev', 'stop', 'delete all', undefined]) await app.press(command);
    stop();
    await app.press('next');
    expect(pressed).toEqual(['toggle', 'next', 'prev']);
  });

  it('does nothing in a build without the widgets', async () => {
    const app = load(os, false);
    app.lock.setAppLockDecided(true);
    await app.show(true);
    expect(app.widgets.hasAssistantWidgets()).toBe(false);
    expect(() => app.widgets.setAssistantWidgetLanguage(true)).not.toThrow();
    await expect(app.widgets.takeAssistantLaunch()).resolves.toBeNull();
    await expect(app.widgets.takeWidgetLaunch()).resolves.toBeNull();
    await expect(app.widgets.canAddAssistantWidget()).resolves.toBe(false);
    expect(() => {
      app.widgets.setAssistantWidgetPrivate(true);
      app.widgets.setAssistantWidgetHealth('');
      app.widgets.setAssistantWidgetMusic('');
      app.widgets.setAssistantWidgetSession('');
      app.widgets.refreshAssistantWidgets();
      app.widgets.onAssistantWidgetMusic(() => {})();
    }).not.toThrow();
  });

  it('tells the widgets the language', () => {
    const app = load(os);
    app.widgets.setAssistantWidgetLanguage(true);
    app.widgets.setAssistantWidgetLanguage(false);
    expect(app.native.setLanguage.mock.calls).toEqual([['bn'], ['en']]);
  });
});

it('only sends questions by itself, never a message or a call', () => {
  const { assistantRequestFor } = load('ios').widgets;
  for (const bangla of [false, true]) {
    expect(assistantRequestFor('ask', bangla)).toEqual({ text: '', send: false });
    for (const launch of ['message', 'call']) {
      const request = assistantRequestFor(launch, bangla);
      expect(request.send).toBe(false);
      expect(request.text).toMatch(/ $/); // a name comes next
    }
    for (const launch of ['updates', 'tasks']) {
      expect(assistantRequestFor(launch, bangla)).toMatchObject({ send: true, text: expect.stringMatching(/\?$/) });
    }
  }
  expect(assistantRequestFor('tasks', true).text).toMatch(/[ঀ-৿]/);
});

it('asks at once what the person already typed or said in the widget', () => {
  const { assistantRequestFor } = load('android').widgets;
  expect(assistantRequestFor('ask', true, 'Is it raining?')).toEqual({ text: 'Is it raining?', send: true });
  // Only the ask window brings words along.
  expect(assistantRequestFor('message', false, 'Rahim')).toEqual({ text: 'Send a message to ', send: false });
  expect(assistantRequestFor('ask', false, '')).toEqual({ text: '', send: false });
});

it('keeps the words with a tap that has to wait for the unlock', async () => {
  const app = load('android');
  app.lock.setAppLockDecided(true);
  await app.show(true);
  app.native.takeLaunch.mockImplementationOnce(async () => {
    app.lock.setAppLockShown(true);
    return 'ask';
  });
  app.texts.push('Remind me at six');
  await app.tap('ask');
  expect(app.opened).toEqual([]);
  app.native.takeLaunch.mockImplementation(async () => null);
  await app.step(() => app.lock.setAppLockShown(false));
  expect(app.opened).toEqual(['ask: Remind me at six']);
});

it('reads a tap the same way everywhere', () => {
  const { parseWidgetLaunch } = load('ios').widgets;
  expect(parseWidgetLaunch('voice')).toEqual({ type: 'assistant', launch: 'voice' });
  for (const [launch, open] of GOOD_SCREENS) expect(parseWidgetLaunch(launch)).toEqual({ type: 'open', open });
  for (const launch of [...BAD_LAUNCHES, null, undefined, 7, {}, ['notes']]) {
    expect([launch, parseWidgetLaunch(launch)]).toEqual([launch, null]);
  }
});
