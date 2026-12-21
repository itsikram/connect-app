// What counts as a photo, a file or a link in a chat, and the sums behind zooming.
jest.mock('../src/lib/api', () => ({ __esModule: true, default: {} }));
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));
jest.mock('expo-sharing', () => ({}));

import {
  countByKind,
  fileTypeLabel,
  groupByMonth,
  isPlayable,
  linkPath,
  searchSharedMedia,
  sharedMediaItems,
  shortDate,
} from '../src/lib/sharedMedia';
import { RESTING, contain, fittedSize, zoomAt } from '../src/lib/photoZoom';

const drive = (kind: string) => `drive-chat:${'a'.repeat(32)}:${kind}`;
const items = sharedMediaItems([
  { _id: '1', senderId: 'me', attachment: 'https://x.com/voice', messageType: 'audio', timestamp: '2026-12-20T10:00:00' },
  { _id: '2', senderId: 'ana', attachment: 'https://x.com/song.mp3', timestamp: '2026-12-02T10:00:00' },
  { _id: '3', senderId: 'ana', attachment: 'https://x.com/Bill%20May.pdf', timestamp: '2026-11-30T10:00:00' },
  { _id: '4', senderId: 'me', attachment: 'https://x.com/p.png', message: 'see https://www.A.com/x. and www.b.com:81/y', timestamp: '2025-12-05T10:00:00' },
  { _id: '5', senderId: 'me', attachment: drive('image'), message: 'again https://www.A.com/x', timestamp: 'not a date' },
  { _id: '6', attachment: drive('file') },
  { _id: '7', attachment: 'https://x.com/api/media/a/abcdefghijkl' },
  { _id: '8', attachment: null, message: 'hello' },
]);

it('sorts messages into photos, files and links, each link once', () => {
  expect(items.map(item => [item.kind, item.name, item.type])).toEqual([
    ['files', 'Voice message', 'voice'],
    ['files', 'song.mp3', 'music'],
    ['files', 'Bill May.pdf', 'pdf'],
    ['images', 'p.png', undefined],
    ['links', 'a.com', undefined],
    ['links', 'b.com', undefined],
    ['images', 'Drive photo', undefined],
    ['files', 'Drive file', 'file'],
    ['images', 'abcdefghijkl', undefined],
  ]);
  expect(countByKind(items)).toEqual({ images: 3, files: 4, links: 2 });
  expect(new Set(items.map(item => item.key)).size).toBe(items.length);
  expect(items.filter(isPlayable)).toHaveLength(2);
  expect(fileTypeLabel(items[2])).toBe('PDF');
  expect(fileTypeLabel(items[0])).toBe('');
});

it('takes a broken answer without falling over', () => {
  expect(sharedMediaItems(null)).toEqual([]);
  expect(sharedMediaItems([null, {}, { attachment: 5 }])).toEqual([]);
  expect(sharedMediaItems([{ _id: '1', attachment: 'https://x.com/%E0%A4%A.png' }])).toHaveLength(1);
});

it('searches names, addresses and what was written with them', () => {
  expect(searchSharedMedia(items, ' bill ')).toHaveLength(1);
  expect(searchSharedMedia(items, 'see')).toHaveLength(3);
  expect(searchSharedMedia(items, '')).toHaveLength(items.length);
  expect(searchSharedMedia(items, 'zzz')).toHaveLength(0);
});

it('groups by month over a new year, and keeps each place in the whole list', () => {
  const now = new Date('2026-12-21T12:00:00');
  const groups = groupByMonth(items.slice(0, 3), now);
  expect(groups.map(group => group.label)).toEqual(['This month', 'Last month']);
  expect(groups[1].items).toEqual([{ item: items[2], index: 2 }]);
  expect(groupByMonth(items.slice(0, 1), new Date('2027-01-01T12:00:00'))[0].label).toBe('Last month');
  expect(groupByMonth(items.slice(6, 7), now)[0].label).toBe('Earlier');
  expect(shortDate('2026-12-20T10:00:00', now)).not.toMatch(/2026/);
  expect(shortDate('2025-12-05T10:00:00', now)).toMatch(/2025/);
  expect(shortDate('not a date', now)).toBe('');
});

it("shows a link's path in readable letters", () => {
  expect(linkPath('https://bn.wikipedia.org/wiki/%E0%A6%A2%E0%A6%BE%E0%A6%95%E0%A6%BE')).toBe('wiki/ঢাকা');
  expect(linkPath('https://a.com')).toBe('');
});

it('zooms around the finger and never drags the photo off the screen', () => {
  const stage = { width: 400, height: 600 };
  const picture = fittedSize({ width: 2000, height: 1000 }, stage);
  expect(picture).toEqual({ width: 400, height: 200 });
  expect(fittedSize(undefined, stage)).toEqual(stage);
  expect(zoomAt(RESTING, 2.5, { x: 100, y: 0 })).toEqual({ scale: 2.5, x: -150, y: 0 });
  // 1000 x 500 on a 400 x 600 stage: 300 each way sideways, none up or down
  const dragged = contain({ scale: 2.5, x: 900, y: -80 }, stage, picture);
  expect([dragged.scale, dragged.x, Math.abs(dragged.y)]).toEqual([2.5, 300, 0]);
  expect(contain({ scale: 1, x: 50, y: 50 }, stage, picture)).toEqual(RESTING);
});
