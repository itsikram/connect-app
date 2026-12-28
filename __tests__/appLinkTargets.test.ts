// Which screen a link to the website opens (src/lib/appLinkTargets.ts), and that
// Android's side of it (links/AppLinks.kt, the manifest) says the same.
const fs = require('fs');
const path = require('path');

import { appLinkTarget, isAppLink, webAddress } from '../src/lib/appLinkTargets';

const root = path.join(__dirname, '..');
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const at = (page: string) => appLinkTarget(`https://connect-bd.online${page}`);
const ID = '64b7f0c2a1d2e3f4a5b6c7d8';

describe('links to the website', () => {
  it.each([
    ['https://connect-bd.online'],
    ['https://connect-bd.online/'],
    ['http://www.connect-bd.online/post/1'],
    ['HTTPS://Connect-BD.online/post/1'],
    ['https://connect-bd.online:443/post/1'],
    ['https://connect-bd.online?utm_source=x'],
    ['https://connect-bd.online#top'],
    ['connect://post/1'],
  ])('%s is ours', link => expect(isAppLink(link)).toBe(true));

  it.each([
    ['https://connect-bd.online.evil.com/post/1'],
    ['https://connect-bd.online@evil.com/post/1'],
    ['https://evil.com/https://connect-bd.online/post/1'],
    ['https://connect-bd.onlinex/post/1'],
    ['https://api.connect-bd.online/post/1'],
    ['https://notconnect-bd.online/post/1'],
    ['https://connect-bd.online:8080/post/1'],
    ['javascript:alert(1)//connect-bd.online'],
    // Other uses of connect:// in the iPhone app.
    ['connect://assistant/voice'],
    ['connect://expo-sharing'],
    ['connect://expo-development-client/?url=x'],
    ['connect://incoming_call'],
    [''],
  ])('%s is not', link => {
    expect(isAppLink(link)).toBe(false);
    expect(appLinkTarget(link)).toBeNull();
  });

  it('knows the address of the same page on the website', () => {
    expect(webAddress('connect://groups/5?a=b')).toBe('https://connect-bd.online/groups/5?a=b');
    expect(webAddress('https://connect-bd.online/groups#x')).toBe('https://connect-bd.online/groups#x');
  });
});

describe('screens', () => {
  const inside = (tab: string, screen: string, params?: object) => ({
    kind: 'screen',
    tab,
    params: { screen, initial: false, ...(params ? { params } : {}) },
  });
  const first = (tab: string, screen: string, params?: object) => ({
    kind: 'screen',
    tab,
    params: { screen, ...(params ? { params } : {}) },
  });

  it.each([
    ['/', first('Home', 'HomeMain')],
    ['/login', first('Home', 'HomeMain')],
    [`/post/${ID}`, inside('Home', 'SinglePost', { postId: ID })],
    [`/post/${ID}/comments?x=1#c`, inside('Home', 'SinglePost', { postId: ID })],
    [`/POST/${ID}/`, inside('Home', 'SinglePost', { postId: ID })],
    [`/story/${ID}#comments`, first('Home', 'HomeMain', { storyId: ID })],
    ['/watch', first('Videos', 'VideosMain')],
    [`/watch/${ID}`, inside('Videos', 'SingleWatch', { watchId: ID })],
    ['/message', first('Message', 'MessageList')],
    ['/connects/requests', first('Connects', 'ConnectsMain')],
    ['/menu', first('Menu', 'MenuHome')],
    ['/ludo-game', inside('Menu', 'LudoGame', { gameId: null })],
    ['/chess-game/ab_C-1', inside('Menu', 'ChessGame', { gameId: 'ab_C-1' })],
    ['/carrom-game/7', inside('Menu', 'CarromGame', { gameId: '7' })],
    ['/settings', inside('Menu', 'Settings')],
    ['/settings/privacy', inside('Menu', 'Settings', { tab: 'privacy' })],
    ['/settings/sound', inside('Menu', 'Settings', { tab: 'preference' })],
    ['/settings/nonsense', inside('Menu', 'Settings')],
    ['/settings/expressions', inside('Menu', 'EmotionDetector')],
    ['/health/meal', inside('Menu', 'FitnessDashboard')],
    ['/downloads/abc', inside('Menu', 'Downloads')],
    ['/camera', inside('Home', 'Camera')],
  ])('%s', (page, target) => expect(at(page)).toEqual(target));

  it('people: by name or id, their profile or the chat', () => {
    expect(at('/md.ikram')).toEqual({ kind: 'person', who: 'md.ikram', chat: false });
    expect(at('/Rahim_1/images')).toEqual({ kind: 'person', who: 'Rahim_1', chat: false, tab: 'Images' });
    expect(at(`/message/${ID}`)).toEqual({ kind: 'person', who: ID, chat: true });
    // Names that are also something in JavaScript.
    expect(at('/constructor')).toEqual({ kind: 'person', who: 'constructor', chat: false });
    expect(at('/toString/constructor')).toEqual({ kind: 'browser' });
  });

  it('search', () => {
    expect(at('/search?input=%23dhaka+food&x=1')).toEqual({ kind: 'search', text: '#dhaka food' });
    expect(at('/search')).toEqual(first('Home', 'HomeMain'));
    expect(at('/search?input=%')).toEqual(first('Home', 'HomeMain'));
  });

  it.each([
    ['/download-app'], ['/privacy-policy'], ['/portfolio/blogs'], ['/reset-password/abc'], ['/groups'],
    ['/connect.mobileconfig'], ['/assets/images/a.png'], ['/sitemap.xml'], ['/.well-known/assetlinks.json'],
    ['/a/b/c'], ['/rahim/unknown'], ['/%E0%A4%A'], ['/name with space'], ['/post/..%2F..%2Fx'], ['/message/a%2Fb'],
  ])('%s stays in the browser', page => expect(at(page)).toEqual({ kind: 'browser' }));

  it('every screen it opens is in the app', () => {
    const app = read('App.tsx');
    const names = [...read('src/lib/appLinkTargets.ts').matchAll(/(?:first|inside)\('(\w+)', '(\w+)'/g)].flatMap(m => [m[1], m[2]]);
    const pages = [...read('src/lib/appLinkTargets.ts').matchAll(/: \['(\w+)'(?:, '[\w-]+')?\],|-game': '(\w+)'/g)].map(m => m[1] || m[2]);
    expect(pages.length).toBeGreaterThan(18);
    for (const name of [...names, ...pages]) expect(app).toMatch(new RegExp(`name="${name}"`));
  });
});

describe('Android', () => {
  const kotlin = read('android/app/src/main/java/com/connect/app/links/AppLinks.kt');
  const target = read('src/lib/appLinkTargets.ts');
  const words = (text: string) => [...text.matchAll(/["']([.\w-]+)["']/g)].map(m => m[1]).sort();

  it('keeps the same pages for the browser', () => {
    const android = words(kotlin.match(/WEB_ONLY = setOf\(([^)]*)\)/)![1]);
    const app = words(target.match(/WEB_ONLY = new Set\(\[([^\]]*)\]/)![1]);
    expect(android).toEqual(app);
    expect(app.length).toBeGreaterThan(20);
  });

  it('knows the same kinds of files', () => {
    const list = (text: string) => text.replace(/[\s"+]/g, '').split('|').sort();
    const android = kotlin.match(/"\\\\\.\(([\s\S]*?)\)\$"/)![1];
    const app = target.match(/\/\\\.\((apk[^)]*)\)\$\/i/)![1];
    expect(list(android)).toEqual(list(app));
  });

  it('asks for the links in the manifest, for one screen that starts the app', () => {
    const manifest = read('android/app/src/main/AndroidManifest.xml');
    const activity = manifest.match(/<activity\s+android:name="com\.connect\.app\.links\.AppLinkActivity"[\s\S]*?<\/activity>/)![0];
    expect(activity).toContain('android:exported="true"');
    expect(activity).toContain('<intent-filter android:autoVerify="true">');
    const hosts = [...activity.matchAll(/android:host="([^"]+)"/g)].map(m => m[1]).sort();
    expect(hosts).toEqual(words(kotlin.match(/HOSTS = setOf\(([^)]*)\)/)![1]));
    // One unverified host makes Android 11 and older ask every time, for all of them.
    expect(manifest.match(/autoVerify/g)).toHaveLength(1);
    expect(read('android/app/src/main/java/com/connect/app/MainApplication.kt')).toContain('packages.add(AppLinksPackage())');
  });
});

it('iPhone: asks for the links, except in sideload builds, which could not be signed', () => {
  const { expo } = JSON.parse(read('app.json'));
  const configure = (sideload?: string) => {
    const before = process.env.SIDELOAD;
    if (sideload) process.env.SIDELOAD = sideload;
    else delete process.env.SIDELOAD;
    try {
      return require('../app.config')({ config: JSON.parse(JSON.stringify(expo)) });
    } finally {
      if (before === undefined) delete process.env.SIDELOAD;
      else process.env.SIDELOAD = before;
    }
  };
  expect(configure().ios.associatedDomains).toEqual(['applinks:connect-bd.online', 'applinks:www.connect-bd.online']);
  expect(configure('1').ios).not.toHaveProperty('associatedDomains');
  expect(configure('1').ios.bundleIdentifier).toBe(expo.ios.bundleIdentifier);
});
