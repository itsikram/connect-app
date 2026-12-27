// A tap on a Connect AI home screen widget (src/lib/assistantWidget.ts): opens
// the assistant once, only for someone signed in and past the app lock.
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';

jest.setTimeout(30000);
const initialOS = Platform.OS;

type Os = 'android' | 'ios';
let tree: renderer.ReactTestRenderer | undefined;
let clock = 1_000_000;

const load = (os: Os, hasWidgets = true) => {
  // Only the app's own two modules start afresh; React and React Native stay.
  jest.resetModules();
  jest.doMock('react', () => React);
  jest.doMock('react-native', () => ({ DeviceEventEmitter, NativeModules, Platform }));
  const waiting: string[] = [];
  const listeners = new Set<() => void>();
  const native = {
    takeLaunch: jest.fn(async () => waiting.shift() ?? null),
    setLanguage: jest.fn(async () => {}),
    canAdd: jest.fn(async () => true),
    add: jest.fn(async () => true),
    addListener: (_event: string, listener: () => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  jest.doMock('expo-modules-core', () => ({
    requireOptionalNativeModule: (name: string) =>
      os === 'ios' && hasWidgets && name === 'ConnectAssistantWidget' ? native : null,
  }));
  (Platform as any).OS = os;
  NativeModules.AssistantWidget = os === 'android' && hasWidgets ? native : undefined;
  const lock = require('../src/lib/appLockState');
  const widgets = require('../src/lib/assistantWidget');
  const opened: string[] = [];
  const Probe = ({ signedIn }: { signedIn: boolean }) => {
    widgets.useAssistantLaunch(signedIn, (launch: string) => opened.push(launch));
    return null;
  };
  const step = (run: () => void) => act(async () => run());
  return {
    lock, native, opened, widgets, step,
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
        else listeners.forEach(listener => listener());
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
    for (const launch of ['send 100 to Bob', 'toString', '', 'ASK']) await app.tap(launch);
    expect(app.opened).toEqual([]);
  });

  it('does nothing in a build without the widgets', async () => {
    const app = load(os, false);
    app.lock.setAppLockDecided(true);
    await app.show(true);
    expect(app.widgets.hasAssistantWidgets()).toBe(false);
    expect(() => app.widgets.setAssistantWidgetLanguage(true)).not.toThrow();
    await expect(app.widgets.takeAssistantLaunch()).resolves.toBeNull();
    await expect(app.widgets.canAddAssistantWidget()).resolves.toBe(false);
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
