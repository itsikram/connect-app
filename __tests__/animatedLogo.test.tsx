import React from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import AnimatedLogo from '../src/components/AnimatedLogo';

// The first render loads a lot of modules.
jest.setTimeout(60000);

describe('AnimatedLogo', () => {
  let timing: jest.SpyInstance;
  let finishers: Array<(result: { finished: boolean }) => void>;

  beforeEach(() => {
    jest.useFakeTimers();
    finishers = [];
    timing = jest.spyOn(Animated, 'timing').mockImplementation(
      () =>
        ({
          start: (done: any) => finishers.push(done),
          stop: jest.fn(),
          reset: jest.fn(),
        } as any),
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const render = (element: React.ReactElement) => {
    let tree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      tree = ReactTestRenderer.create(element);
    });
    return tree;
  };

  // Order matters: the entrance plays once per app start.
  it('plays the entrance once, then loops with a rest', () => {
    const first = render(<AnimatedLogo />);
    expect(timing).toHaveBeenCalledTimes(1);
    act(() => finishers[0]({ finished: true }));
    act(() => jest.advanceTimersByTime(500));
    expect(timing).toHaveBeenCalledTimes(2);

    const second = render(<AnimatedLogo />);
    expect(timing).toHaveBeenCalledTimes(2);
    act(() => first.unmount());
    act(() => second.unmount());
    act(() => jest.advanceTimersByTime(20000));
    expect(timing).toHaveBeenCalledTimes(2);
  });

  it('rests while inactive and starts again when shown', () => {
    const tree = render(<AnimatedLogo active={false} />);
    act(() => jest.advanceTimersByTime(20000));
    expect(timing).not.toHaveBeenCalled();
    act(() => tree.update(<AnimatedLogo active />));
    act(() => jest.advanceTimersByTime(3500));
    expect(timing).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it('replays the entrance on screens that ask for it, but not on return', () => {
    const tree = render(<AnimatedLogo replay />);
    expect(timing).toHaveBeenCalledTimes(1);
    expect(timing.mock.calls[0][1].duration).toBe(2800);
    act(() => finishers[0]({ finished: true }));
    act(() => tree.update(<AnimatedLogo replay active={false} />));
    act(() => tree.update(<AnimatedLogo replay active />));
    act(() => jest.advanceTimersByTime(3500));
    expect(timing).toHaveBeenCalledTimes(2);
    expect(timing.mock.calls[1][1].duration).toBe(5400);
    act(() => tree.unmount());
  });

  it('keeps moving without a rest while loading', () => {
    const tree = render(<AnimatedLogo busy />);
    for (let i = 0; i < 4; i += 1) {
      act(() => finishers[i]({ finished: true }));
      act(() => jest.advanceTimersByTime(1));
    }
    expect(timing).toHaveBeenCalledTimes(5);
    act(() => tree.unmount());
  });

  it('lets the native side repeat the loading loop, and only that one', () => {
    const loading = render(<AnimatedLogo busy />);
    expect(timing.mock.calls[0][1].iterations).toBeUndefined();
    act(() => finishers[0]({ finished: true }));
    act(() => jest.advanceTimersByTime(1));
    expect(timing.mock.calls[1][1]).toMatchObject({ iterations: -1, useNativeDriver: true });
    act(() => loading.unmount());

    const idle = render(<AnimatedLogo replay />);
    act(() => finishers[2]({ finished: true }));
    act(() => jest.advanceTimersByTime(500));
    expect(timing).toHaveBeenCalledTimes(4);
    expect(timing.mock.calls[3][1].iterations).toBeUndefined();
    act(() => idle.unmount());
  });

  it('stays still with Reduce Motion on', async () => {
    const listeners: Array<(value: boolean) => void> = [];
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    jest
      .spyOn(AccessibilityInfo, 'addEventListener')
      .mockImplementation((_name: any, fn: any) => {
        listeners.push(fn);
        return { remove: jest.fn() } as any;
      });
    let Still: any;
    jest.isolateModules(() => {
      jest.doMock('react', () => React);
      Still = require('../src/components/AnimatedLogo').default;
    });
    const tree = render(<Still />);
    await act(async () => {
      await Promise.resolve();
    });
    timing.mockClear();
    act(() => jest.advanceTimersByTime(20000));
    expect(timing).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });
});
