import { inviteAction } from '../src/lib/walkieAutoJoin';
import { WALKIE_ENGINE_SOURCE } from '../src/lib/walkieEngineSource';
import { WALKIE_EVENTS } from '../src/lib/walkie';

const free = {
  from: 'x',
  autoJoin: true,
  sessionPeerId: null,
  callBusy: false,
  micBusy: false,
  canPlaySound: true,
  locked: false,
};

test('joins by itself only for someone joined with before, when nothing else is in the way', () => {
  expect(inviteAction(free)).toBe('join');
  expect(inviteAction({ ...free, autoJoin: false })).toBe('ask');
  expect(inviteAction({ ...free, autoJoin: undefined })).toBe('ask'); // an older server
});

test('a call always wins', () => {
  expect(inviteAction({ ...free, callBusy: true })).toBe('decline');
  expect(inviteAction({ ...free, autoJoin: false, callBusy: true })).toBe('decline');
});

test('never into a recording, a locked app, a silent phone, or another session', () => {
  expect(inviteAction({ ...free, micBusy: true })).toBe('ask');
  expect(inviteAction({ ...free, locked: true })).toBe('ask');
  expect(inviteAction({ ...free, canPlaySound: false })).toBe('ask');
  expect(inviteAction({ ...free, sessionPeerId: 'someone-else' })).toBe('ask');
});

test('an invite from the person already in the session is ignored', () => {
  expect(inviteAction({ ...free, sessionPeerId: 'x' })).toBe('ignore');
});

// The page in the app runs the website's engine: the copy must be the
// current one and the app must forward the events it handles.
test('the engine copy knows Auto join and the app forwards its events', () => {
  expect(WALKIE_ENGINE_SOURCE).toContain("'walkie:auto-denied'");
  expect(WALKIE_ENGINE_SOURCE).toContain('setAutoJoin');
  expect(WALKIE_ENGINE_SOURCE).toContain('MIC_IDLE_MS');
  const match = WALKIE_ENGINE_SOURCE.match(/var WALKIE_EVENTS = \[([^\]]+)\]/);
  const engineEvents = (match ? match[1] : '').split(',').map(s => s.trim().replace(/'/g, '')).filter(Boolean);
  expect([...WALKIE_EVENTS].sort()).toEqual(engineEvents.sort());
});

test('the engine in the app never opens the microphone when it joins by itself', () => {
  const getUserMedia = jest.fn();
  const sent: [string, any][] = [];
  const g: any = globalThis;
  const before = { window: g.window, navigator: g.navigator };
  g.window = g.window || {};
  Object.defineProperty(g, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia } } });
  try {
    // eslint-disable-next-line no-new-func
    const create = new Function(`${WALKIE_ENGINE_SOURCE}; return createWalkieEngine;`)();
    const engine = create({ send: (event: string, payload: any) => sent.push([event, payload]), onState: () => {} });
    engine.join('peer', { auto: true });
    engine.handle('walkie:joined', { peerId: 'peer', selfId: 'me', members: [{ socketId: 't', profileId: 'peer', relayOnly: true }], holder: 't', autoJoin: true });
    engine.handle('walkie:floor', { holder: null });
    expect(sent[0]).toEqual(['walkie:join', { peerId: 'peer', backlog: true, auto: true }]);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(sent.some(([event]) => event === 'walkie:talk' || event === 'walkie:audio')).toBe(false);
    engine.destroy();
  } finally {
    Object.defineProperty(g, 'navigator', { configurable: true, value: before.navigator });
  }
});
