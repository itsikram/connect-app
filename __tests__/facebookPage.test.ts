/** Facebook's desktop page: the right video's file, its caption, and who asks for it. */
import { desktopFacebookUrl, parseFacebookPage, readFacebookPage } from '../src/lib/facebookPage';

const cdn = (name: string, tag = 'dash_baseline_1_v1') =>
  `https://video.xx.fbcdn.net/o1/${name}.mp4?oe=1&efg=${encodeURIComponent(btoa(JSON.stringify({ vencode_tag: `xpv_progressive.FACEBOOK..C3.576.${tag}` })))}`;
const json = (url: string | null) => (url ? JSON.stringify(url).replace(/\//g, '\\/').replace(/&/g, '\\u0026') : 'null');
const block = (id: string, hd: string | null, sd: string | null) =>
  `{"id":"${id}","manifest":"${' '.repeat(6000)}","dash_manifest_url":"https:\\/\\/www.facebook.com\\/dash_mpd_debug.mpd?v=${id}&dummy=.mpd","browser_native_sd_url":${json(sd)},"browser_native_hd_url":${json(hd)}}`;
const page = (...blocks: string[]) =>
  `<meta property="og:description" content="Caf&#xe9; &amp; &quot;tea&quot; &#x1f60d;" />` +
  `<meta property="og:url" content="https://www.facebook.com/x/videos/a-title/1111111111/" />` +
  `<meta property="og:image" content="https://scontent.xx.fbcdn.net/a.jpg?a=1&amp;b=2" />${blocks.join(',')}`;
const ID = '1111111111';
const other = block('2222222222', cdn('other-hd'), cdn('other-sd'));

it('gives the best file of that video with its caption and picture', () => {
  const info = parseFacebookPage(page(other, block(ID, cdn('hd'), cdn('sd'))), { videoId: ID });
  expect(info).toMatchObject({
    id: ID, videoUrl: cdn('hd'), description: 'Café & "tea" 😍', thumbnail: 'https://scontent.xx.fbcdn.net/a.jpg?a=1&b=2',
  });
  expect(parseFacebookPage(page(other, block(ID, null, cdn('sd')))).videoUrl).toBe(cdn('sd'));
});

it('never gives the next reel or a file from elsewhere', () => {
  expect(parseFacebookPage(page(block(ID, null, null), other), { videoId: ID }).videoUrl).toBe('');
  expect(parseFacebookPage(page(block(ID, 'https://evil.example/v.mp4', null)), { videoId: ID }).videoUrl).toBe('');
});

it('takes H.264 before VP9', () => {
  const vp9 = cdn('hd', 'compressed_source');
  expect(parseFacebookPage(page(block(ID, vp9, cdn('sd'))), { videoId: ID }).videoUrl).toBe(cdn('sd'));
  expect(parseFacebookPage(page(block(ID, vp9, null)), { videoId: ID }).videoUrl).toBe(vp9);
});

it('asks the desktop site, and no other site', async () => {
  expect(desktopFacebookUrl('https://m.facebook.com/reel/1111111111/#')).toBe('https://www.facebook.com/reel/1111111111/');
  expect(desktopFacebookUrl('https://fb.watch/abc/')).toBe('https://fb.watch/abc/');
  expect(desktopFacebookUrl('https://facebook.com.evil.example/reel/1')).toBe('');
  globalThis.fetch = jest.fn();
  expect(await readFacebookPage('https://evil.example/reel/1111111111')).toBeNull();
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

it('uses the Facebook sign-in only for a post that is not public', async () => {
  const answer = (html: string) => ({ ok: true, url: '', text: async () => html });
  const ask = jest.fn().mockResolvedValueOnce(answer(page(block(ID, cdn('hd'), null))));
  globalThis.fetch = ask as any;
  expect((await readFacebookPage(`https://m.facebook.com/reel/${ID}/`))?.videoUrl).toBe(cdn('hd'));
  expect(ask.mock.calls.map(c => c[1].credentials)).toEqual(['omit']);
  ask.mockReset().mockResolvedValueOnce(answer('<html>log in</html>')).mockResolvedValueOnce(answer(page(block(ID, cdn('mine'), null))));
  expect((await readFacebookPage(`https://m.facebook.com/reel/${ID}/`))?.videoUrl).toBe(cdn('mine'));
  expect(ask.mock.calls.map(c => c[1].credentials)).toEqual(['omit', 'include']);
  ask.mockReset().mockRejectedValue(new Error('offline'));
  expect(await readFacebookPage(`https://m.facebook.com/reel/${ID}/`)).toBeNull();
});
