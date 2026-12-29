/**
 * Runs the script injected into Facebook on a page shaped like today's mobile
 * site: no links or article tags, and an address that stays on the first reel.
 */
jest.mock('../src/lib/api', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/ytDownload', () => ({ createStallGuard: () => () => {} }));

import { FACEBOOK_PAGE_SCRIPT } from '../src/lib/fbDownload';

let JSDOM: any;
try {
  JSDOM = require('jsdom').JSDOM;
} catch (_) {}

const REEL = 'https://m.facebook.com/reel/1195289147628387';
const file = (asset: string) =>
  `https://video.xx.fbcdn.net/v/${asset}.mp4?efg=${encodeURIComponent(
    (globalThis as any).btoa(`{"xpv_asset_id":${asset}}`),
  )}`;
/** `data-r` is the element's top and height on a 390x800 screen. */
const meta = `<meta property="og:url" content="https://www.facebook.com/reel/1195289147628387/">
  <meta property="og:description" content="First reel caption"><meta property="og:video" content="${file('111')}">`;
const reel = (asset: string) => `<div data-r="0,800"><video data-r="0,800" src="${file(asset)}"></video>
  <div data-r="63,20"><span data-r="63,20">Tap to unmute</span></div>
  <div data-r="600,30" aria-label="View comments"><span data-r="600,30">A long comment somebody wrote under this reel, longer than it</span></div>
  <div aria-label="Profile picture of Some Page" data-r="700,30"></div>
  <div data-r="750,30">Second caption <span data-r="750,30">#tag</span></div></div>`;
const feed = `<div data-r="80,570"><div data-r="90,20"><span data-r="135,16">6d</span></div>
  <div data-r="165,118" role="button"><span data-r="165,118">The feed caption</span></div>
  <div data-r="290,219"><video data-r="290,219" src="${file('222')}"></video></div>
  <div data-r="560,40"><span dir="auto" data-r="560,40">A comment that is much longer than the feed caption</span></div></div>`;

async function grab(url: string, head: string, body: string, swipedTo = '') {
  const dom = new JSDOM(`<head>${head}</head><body>${body}</body>`, { url, runScripts: 'outside-only' });
  const w = dom.window;
  w.innerWidth = 390;
  w.innerHeight = 800;
  w.Element.prototype.getBoundingClientRect = function () {
    const [top, height] = (this.getAttribute('data-r') || '0,5000').split(',').map(Number);
    return { left: 0, right: 390, width: 390, top, height, bottom: top + height };
  };
  const sent: any[] = [];
  w.ReactNativeWebView = { postMessage: (m: string) => sent.push(JSON.parse(m)) };
  w.eval(FACEBOOK_PAGE_SCRIPT);
  if (swipedTo) w.document.body.innerHTML = swipedTo;
  w.__connectFbGrab();
  await new Promise(resolve => setTimeout(resolve, 20));
  w.close();
  return sent.find(m => m.type === 'fb-grab')?.data;
}

(JSDOM ? describe : describe.skip)('Facebook page script', () => {
  // jsdom has no innerText; the script falls back to textContent.
  it('uses the page description for the reel the page was opened on', async () => {
    const data = await grab(REEL, meta, reel('111'));
    expect(data).toMatchObject({ pageUrl: REEL, videoUrl: file('111'), caption: 'First reel caption' });
  });

  it('does not give a swiped-to reel the first reel\'s address or caption', async () => {
    const data = await grab(REEL, meta, reel('333'));
    expect(data).toMatchObject({ pageUrl: '', videoUrl: file('333'), author: 'Some Page' });
    expect(data.caption).toBe('Second caption #tag');
  });

  it('knows a streamed reel by its address, and one swiped to by nothing', async () => {
    const stream = (n: number) => reel('111').replace(file('111'), `blob:https://m.facebook.com/${n}`);
    expect(await grab(REEL, meta, stream(1))).toMatchObject({ pageUrl: REEL, videoUrl: '', caption: 'First reel caption' });
    expect(await grab(REEL, meta, stream(1), stream(2))).toMatchObject({ pageUrl: '', videoUrl: '', caption: 'Second caption #tag' });
  });

  it('goes on saying that a video is on screen, so the Download button comes back after a load', async () => {
    const sent: any[] = [];
    const dom = new JSDOM(`<body>${reel('111')}</body>`, { url: REEL, runScripts: 'outside-only' });
    dom.window.innerWidth = 390;
    dom.window.innerHeight = 800;
    dom.window.Element.prototype.getBoundingClientRect = () => ({ left: 0, right: 390, width: 390, top: 0, height: 800, bottom: 800 });
    dom.window.ReactNativeWebView = { postMessage: (m: string) => sent.push(JSON.parse(m)) };
    dom.window.eval(FACEBOOK_PAGE_SCRIPT);
    await new Promise(resolve => setTimeout(resolve, 2700));
    dom.window.close();
    expect(sent.filter(m => m.type === 'fb-video' && m.visible).length).toBeGreaterThanOrEqual(3);
  });

  it('takes the caption above a feed video, never a comment below it', async () => {
    const data = await grab('https://m.facebook.com/NASA/', '', feed);
    expect(data).toMatchObject({ videoUrl: file('222'), caption: 'The feed caption' });
  });
});
