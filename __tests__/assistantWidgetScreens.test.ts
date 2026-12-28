// Where the buttons of the Notes, Health, Ludo and Music home screen widgets
// lead (src/lib/widgetScreens.ts), also in the Google Play version, which has
// no Heart rate and no Blood pressure page.
const fs = require('fs');
const path = require('path');

const load = (play = false) => {
  jest.resetModules();
  jest.doMock('../src/config/store', () => ({ PLAY_STORE: play }));
  const navigate = jest.fn();
  jest.doMock('../src/lib/navigationService', () => ({ navigate }));
  const { parseWidgetLaunch } = require('../src/lib/assistantWidget');
  const { openWidgetScreen } = require('../src/lib/widgetScreens');
  /** Taps a widget button; gives what the app was asked to open. */
  return (launch: string) => {
    const tap = parseWidgetLaunch(launch);
    if (tap?.type !== 'open') return null;
    openWidgetScreen(tap.open);
    return navigate.mock.calls.pop();
  };
};

const inMenu = (screen: string, params?: object) => ['Menu', { screen, initial: false, params }];

const PAGES: [string, string, object?][] = [
  ['notes', 'Notes'],
  ['note/new', 'Notes', { create: true }],
  ['note/64f0c0ffee64f0c0ffee64f0', 'Notes', { noteId: '64f0c0ffee64f0c0ffee64f0' }],
  ['health', 'FitnessDashboard'],
  ['health/plan', 'FitnessOnboarding'],
  ['health/heart', 'HeartRate'],
  ['health/pressure', 'BloodPressure'],
  ['health/weight', 'FitnessWeight'],
  ['ludo', 'LudoGame', { gameId: null }],
  ['ludo/game_1', 'LudoGame', { gameId: 'game_1' }],
  ['ludo/game_1/0', 'LudoGame', { gameId: 'game_1', acceptInvite: { slotIndex: 0 } }],
  ['ludo/game_1/3', 'LudoGame', { gameId: 'game_1', acceptInvite: { slotIndex: 3 } }],
  ['music', 'MediaPlayer'],
];

it.each(PAGES.map(([launch, screen, params]) => ({ launch, screen, params })))('$launch opens $screen', ({ launch, screen, params }) => {
  expect(load()(launch)).toEqual(inMenu(screen, params));
});

it('opens pages the Menu really has', () => {
  const app: string = fs.readFileSync(path.join(__dirname, '..', 'App.tsx'), 'utf8');
  const start = app.indexOf('function MenuStack()');
  const menu = app.slice(start, app.indexOf('</Stack.Navigator>', start));
  for (const screen of new Set(PAGES.map(([, name]) => name))) {
    expect([screen, menu.includes(`name="${screen}"`)]).toEqual([screen, true]);
  }
});

it('opens the health page for a part of it that it does not know', () => {
  const open = load();
  for (const part of ['water', 'constructor', 'toString', '__proto__', 'HEART']) {
    expect(open(`health/${part}`)).toEqual(inMenu('FitnessDashboard'));
  }
});

it('only takes a seat from 0 to 3 as an accepted Ludo invitation', () => {
  const open = load();
  for (const seat of ['4', '-1', '03', 'x', '1e0']) {
    expect(open(`ludo/game_1/${seat}`)).toEqual(inMenu('LudoGame', { gameId: 'game_1' }));
  }
});

it('opens nothing for a tap that is not one of these buttons', () => {
  const open = load();
  for (const launch of ['ask', 'tasks', 'note', 'music/next', 'ludo/a/b/c', 'health/../heart', 'Settings']) {
    expect([launch, open(launch)]).toEqual([launch, null]);
  }
});

describe('in the Google Play version', () => {
  it('opens the health page in place of the two pages it leaves out', () => {
    const open = load(true);
    expect(open('health/heart')).toEqual(inMenu('FitnessDashboard'));
    expect(open('health/pressure')).toEqual(inMenu('FitnessDashboard'));
  });

  it('opens everything else as the full version does', () => {
    const open = load(true);
    for (const [launch, screen, params] of PAGES) {
      if (launch === 'health/heart' || launch === 'health/pressure') continue;
      expect(open(launch)).toEqual(inMenu(screen, params));
    }
  });
});
