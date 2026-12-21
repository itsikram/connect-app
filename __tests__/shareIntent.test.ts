// The hand-off from the phone's share sheet (src/lib/shareIntent.ts).
const flush = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };

const load = (os: 'android' | 'ios') => {
  jest.resetModules();
  const waiting: any[] = [];
  const listeners: Record<string, Array<(e?: any) => void>> = {};
  const listen = (event: string, fn: any) => {
    (listeners[event] ||= []).push(fn);
    return { remove: () => { listeners[event] = listeners[event].filter(item => item !== fn); } };
  };
  const native = {
    getPendingShare: jest.fn(async (known: string[]) => waiting.find(item => !known.includes(item.id)) || null),
    finishShare: jest.fn((id: string) => { waiting.splice(waiting.findIndex(item => item.id === id), 1); }),
    setPeople: jest.fn(),
  };
  jest.doMock('react-native', () => ({
    Platform: { OS: os },
    NativeModules: { ShareIntent: native },
    NativeEventEmitter: class { addListener = listen; },
    AppState: { addEventListener: listen },
    Linking: { addEventListener: listen },
  }));
  const ios = { payloads: [] as any[], cleared: 0, deleted: [] as string[] };
  jest.doMock('expo-sharing', () => ({
    getSharedPayloads: () => ios.payloads,
    clearSharedPayloads: () => { ios.payloads = []; ios.cleared += 1; },
  }), { virtual: true });
  jest.doMock('expo-file-system', () => ({
    File: class { size = 42; exists = true; constructor(public uri: string) {} delete() { ios.deleted.push(this.uri); } },
  }));
  const lib = require('../src/lib/shareIntent') as typeof import('../src/lib/shareIntent');
  return { lib, native, waiting, ios, fire: (event: string, e?: any) => listeners[event]?.forEach(fn => fn(e)) };
};
const raw = (id: string, more = {}) => ({ id, text: 'hello', subject: '', files: [], skipped: 0, ...more });

describe('Android', () => {
  it('gives the share that opened the app, then later ones, each once', async () => {
    const { lib, waiting, fire } = load('android');
    waiting.push(raw('1', { subject: 'Title', text: 'https://a.b' }));
    const got: any[] = [];
    lib.subscribeToShares(share => got.push(share));
    await flush();
    expect(got).toHaveLength(1);
    expect(got[0].text).toBe('Title\nhttps://a.b');
    waiting.push(raw('2'), raw('3'));
    fire('ShareIntentReceived');
    fire('ShareIntentReceived');
    await flush();
    expect(got.map(share => share.id)).toEqual(['1', '2', '3']);
  });

  it('tells the phone when a share is done with', async () => {
    const { lib, native, waiting } = load('android');
    waiting.push(raw('1'));
    const share = await lib.takePendingShare();
    lib.finishShare(share!);
    expect(native.finishShare).toHaveBeenCalledWith('1');
  });

  it('offers an unfinished share again after the code restarts', async () => {
    const first = load('android');
    first.waiting.push(raw('1'));
    expect(await first.lib.takePendingShare()).not.toBeNull();
    expect(await first.lib.takePendingShare()).toBeNull();
    const second = load('android');
    second.waiting.push(raw('1'));
    expect(await second.lib.takePendingShare()).not.toBeNull();
  });

  it('gives an unfinished share to the next listener, as after signing in', async () => {
    const { lib, waiting } = load('android');
    waiting.push(raw('1'), raw('2'));
    const first: any[] = [];
    const stop = lib.subscribeToShares(share => first.push(share));
    await flush();
    lib.finishShare(first[0]);
    stop();
    const second: any[] = [];
    lib.subscribeToShares(share => second.push(share));
    await flush();
    expect(second.map(share => share.id)).toEqual(['2']);
  });

  it('passes on the person picked in the share sheet, and progress', async () => {
    const { lib, waiting, fire } = load('android');
    const progress: any[] = [];
    let got: any;
    lib.subscribeToShares(share => { got = share; }, value => progress.push(value));
    await flush();
    fire('ShareIntentProgress', { percent: 40 });
    waiting.push(raw('1', { personId: 'ben', accountId: 'me' }));
    fire('ShareIntentReceived');
    await flush();
    expect(got.person).toEqual({ id: 'ben', accountId: 'me' });
    expect(progress).toEqual([null, { percent: 40 }, null]);
  });
});

describe('iPhone', () => {
  const payloads = [
    { value: 'https://a.b/page', shareType: 'url', mimeType: 'text/html' },
    { value: 'file:///group/x/My%20photo.jpg', shareType: 'image', mimeType: 'image/jpeg' },
  ];

  it('reads what the share extension left, once', async () => {
    const { lib, ios, fire } = load('ios');
    const got: any[] = [];
    lib.subscribeToShares(share => got.push(share));
    await flush();
    expect(got).toHaveLength(0);
    ios.payloads = payloads;
    fire('url', { url: 'connect://expo-sharing' });
    fire('change', 'active');
    await flush();
    expect(got).toHaveLength(1);
    expect(got[0].text).toBe('https://a.b/page');
    expect(got[0].files).toEqual([
      { uri: 'file:///group/x/My%20photo.jpg', name: 'My photo.jpg', mimeType: 'image/jpeg', size: 42 },
    ]);
  });

  it('clears it when done, so the same text can be shared again', async () => {
    const { lib, ios } = load('ios');
    ios.payloads = [{ value: 'hi', shareType: 'text' }];
    const share = await lib.takePendingShare();
    lib.finishShare(share!);
    expect(ios.cleared).toBe(1);
    ios.payloads = [{ value: 'hi', shareType: 'text' }];
    expect(await lib.takePendingShare()).not.toBeNull();
  });

  it('keeps a newer share when the one before it is done', async () => {
    const { lib, ios } = load('ios');
    ios.payloads = payloads;
    const share = await lib.takePendingShare();
    ios.payloads = [{ value: 'newer', shareType: 'text' }];
    lib.finishShare(share!);
    expect(ios.cleared).toBe(0);
    expect(ios.deleted).toEqual(['file:///group/x/My%20photo.jpg']);
    expect((await lib.takePendingShare())!.text).toBe('newer');
  });
});
