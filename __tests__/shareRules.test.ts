// What can be done with something shared from another app, and how a long text
// becomes messages (src/lib/shareRules.ts).
jest.mock('../src/lib/api', () => ({ __esModule: true, default: {} }));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { SOCKET_BASE_URL: 'https://x' } }));

import {
  describeFiles, fileKind, firstLink, MAX_FILE_BYTES, shareChoices, splitMessage, videoLinkIn,
} from '../src/lib/shareRules';

const file = (mimeType: string, name = 'a', size = 1000) => ({ uri: `file:///${name}`, name, mimeType, size });
const photo = file('image/jpeg', 'p.jpg');
const video = file('video/mp4', 'v.mp4');
const pdf = file('application/pdf', 'd.pdf');
const song = file('audio/mpeg', 's.mp3');
const on = (text: string, files: any[] = []) => {
  const choices = shareChoices({ text, files });
  return (['story', 'post', 'watch', 'send'] as const).filter(id => choices[id].enabled).join(' ');
};
const why = (id: 'story' | 'post' | 'watch' | 'send', text: string, files: any[] = []) =>
  shareChoices({ text, files })[id].note;

it('offers what each kind of content can become', () => {
  expect(on('hello')).toBe('post send');
  expect(on('', [photo])).toBe('story post send');
  expect(on('', [photo, photo, photo])).toBe('story post send');
  expect(on('look', [photo])).toBe('story post send');
  expect(on('', [video])).toBe('post watch send');
  expect(on('', [video, video])).toBe('send');
  expect(on('', [photo, video])).toBe('send');
  expect(on('', [pdf])).toBe('send');
  expect(on('', [song])).toBe('send');
  expect(on('', [photo, pdf])).toBe('send');
});

it('offers Connect Share for every file it can read, however big', () => {
  const nearby = (files: any[], text = '') => shareChoices({ text, files }).nearby;
  const big = { ...video, size: MAX_FILE_BYTES + 1 };
  expect(nearby([pdf]).enabled).toBe(true);
  expect(nearby([big]).enabled).toBe(true);
  // Too big to copy on Android: only the original is there to read.
  expect(nearby([{ ...big, uri: 'too-big:0', original: 'content://a/1' }]).enabled).toBe(true);
  expect(nearby([{ ...big, uri: 'too-big:0' }])).toEqual({ enabled: false, note: 'Connect Share could not read the file' });
  expect(nearby([], 'hello')).toEqual({ enabled: false, note: 'Connect Share sends files' });
});

it('says why a choice is not there', () => {
  expect(why('story', 'hello')).toBe('Stories need a photo');
  expect(why('story', '', [photo, video])).toBe('Stories take photos only');
  expect(why('story', '', Array(11).fill(photo))).toMatch(/Up to 10/);
  expect(why('story', 'words', [photo])).toMatch(/without the text/);
  expect(why('post', '', [photo, video])).toMatch(/not both/);
  expect(why('post', '', [video, video])).toMatch(/one video/);
  expect(why('post', '', [pdf])).toMatch(/not files/);
  expect(why('watch', 'hello')).toBe('Watch needs a video');
});

it('takes video links for Watch, but not other links', () => {
  expect(on('Nice https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe('post watch send');
  expect(videoLinkIn('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toMatchObject({ source: 'youtube', videoId: 'dQw4w9WgXcQ' });
  expect(videoLinkIn('https://www.facebook.com/reel/123456789')).toMatchObject({ source: 'facebook' });
  expect(videoLinkIn('https://www.facebook.com/share/v/abc/')).toMatchObject({ source: 'facebook' });
  expect(videoLinkIn('https://www.facebook.com/groups/1')).toBeNull();
  expect(videoLinkIn('https://www.youtube.com/@channel')).toBeNull();
  expect(videoLinkIn('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  expect(videoLinkIn('https://notyoutube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  expect(on('https://example.com/a')).toBe('post send');
});

it('refuses files the server would refuse', () => {
  expect(on('', [file('video/mp4', 'big.mp4', MAX_FILE_BYTES + 1)])).toBe('');
  expect(why('send', '', [file('video/mp4', 'big.mp4', MAX_FILE_BYTES + 1)])).toMatch(/99 MB/);
  expect(on('ক'.repeat(21000))).toBe('send');
});

it('knows pictures phones can show from other files', () => {
  expect(fileKind(file('image/png'))).toBe('photo');
  expect(fileKind(file('image/svg+xml'))).toBe('file');
  expect(fileKind(file('text/plain'))).toBe('file');
  expect(fileKind(file(''))).toBe('file');
});

it('finds the link in a text', () => {
  expect(firstLink('See (https://a.b/c).')).toBe('https://a.b/c');
  expect(firstLink('www.site.com/x')).toBe('https://www.site.com/x');
  expect(firstLink('no link')).toBe('');
});

it('splits a long text without losing anything', () => {
  expect(splitMessage('  short ')).toEqual(['short']);
  expect(splitMessage('')).toEqual([]);
  const text = Array.from({ length: 5000 }, (_, i) => `word${i}`).join(' ');
  const parts = splitMessage(text);
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.every(part => part.length <= 10000)).toBe(true);
  expect(parts.join(' ')).toBe(text);
  const emoji = '😀'.repeat(30);
  expect(splitMessage(emoji, 11).join('')).toBe(emoji);
  expect(splitMessage(emoji, 11).every(part => !/[\uD800-\uDBFF]$/.test(part))).toBe(true);
});

it('describes the files', () => {
  expect(describeFiles([video])).toBe('v.mp4 · 1 KB');
  expect(describeFiles([photo, photo])).toBe('2 photos · 2 KB');
  expect(describeFiles([photo, pdf])).toBe('2 files · 2 KB');
});
