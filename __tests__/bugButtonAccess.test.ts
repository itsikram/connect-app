type Reporter = typeof import('../src/lib/bugReport/reporterState');

const mockGet = jest.fn();
jest.mock('../src/lib/api', () => ({ __esModule: true, default: { get: mockGet } }));
const mockStored = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStored.get(key) ?? null,
    setItem: async (key: string, value: string) => void mockStored.set(key, value),
  },
}));

const { act, create } = require('react-test-renderer');
const React = require('react');

const start = () => {
  let reporter!: Reporter;
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    reporter = require('../src/lib/bugReport/reporterState');
  });
  const seen: { current: { allowed: boolean; on: boolean } } = { current: null as any };
  const Probe = () => {
    seen.current = reporter.useReporterState();
    return null;
  };
  act(() => void create(React.createElement(Probe)));
  return { reporter, seen };
};
const answer = (allowed: boolean) => mockGet.mockResolvedValue({ data: { allowed } });

beforeEach(() => {
  mockStored.clear();
  mockGet.mockReset();
});

it('is on by itself for someone on the list, and hidden only on their word', async () => {
  answer(true);
  const { reporter, seen } = start();
  await act(async () => reporter.setReporterAccount('a'));
  expect(mockGet).toHaveBeenCalledWith('/bug-reports/access');
  expect(seen.current).toMatchObject({ allowed: true, on: true });
  act(() => reporter.setBugButtonOn(false));
  expect(seen.current).toMatchObject({ allowed: true, on: false });
  // Still hidden after the app is opened again.
  const next = start();
  await act(async () => next.reporter.setReporterAccount('a'));
  expect(next.seen.current).toMatchObject({ allowed: true, on: false });
});

it('shows nothing to anyone else, also where it was switched on before the list existed', async () => {
  mockStored.set('connect_bug_button', '1');
  answer(false);
  const { reporter, seen } = start();
  await act(async () => reporter.setReporterAccount('b'));
  expect(seen.current).toMatchObject({ allowed: false, on: false });
});

it('keeps the last answer without a connection, for that account only', async () => {
  mockStored.set('connect_bug_button_for', 'a');
  mockGet.mockRejectedValue(new Error('offline'));
  const { reporter, seen } = start();
  await act(async () => reporter.setReporterAccount('a'));
  expect(seen.current.on).toBe(true);
  await act(async () => reporter.setReporterAccount('b'));
  expect(seen.current).toMatchObject({ allowed: false, on: false });
});

it('goes at the next check when the person is taken off the list', async () => {
  answer(true);
  const { reporter, seen } = start();
  await act(async () => reporter.setReporterAccount('a'));
  answer(false);
  await act(async () => reporter.checkBugAccess(true));
  expect(seen.current).toMatchObject({ allowed: false, on: false });
  expect(mockStored.get('connect_bug_button_for')).toBe('');
});

it('does not use a late answer about the account before', async () => {
  let late: (value: any) => void = () => {};
  mockGet.mockReturnValueOnce(new Promise<any>(resolve => {
    late = resolve;
  }));
  const { reporter, seen } = start();
  let first!: Promise<void>;
  await act(async () => {
    first = reporter.setReporterAccount('a');
    await new Promise(resolve => setImmediate(resolve));
  });
  answer(false);
  await act(async () => reporter.setReporterAccount('b'));
  await act(async () => {
    late({ data: { allowed: true } });
    await first;
  });
  expect(seen.current).toMatchObject({ allowed: false, on: false });
});
