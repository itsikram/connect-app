import {
  lastSeenMs,
  recentlyActiveConnects,
  shortAgo,
  spokenAgo,
} from '../src/lib/recentlyActive';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60000).toISOString();

const connects = [
  { _id: 'a', fullName: 'Asha' },
  { _id: 'b', fullName: 'Bina', lastActive: ago(600) },
  { _id: 'c', fullName: 'Chanda' },
  { _id: 'd', fullName: 'Dipa' },
  { _id: 'e', fullName: 'Esha' },
];

describe('recentlyActiveConnects', () => {
  it('lists offline connects by who was online last, newest first', () => {
    const list = recentlyActiveConnects(connects, new Set(['a']), {
      a: ago(0),
      c: ago(5),
      d: ago(90),
    });
    // a is online (not repeated), e was never seen (left out)
    expect(list.map(person => person._id)).toEqual(['c', 'd', 'b']);
  });

  it('prefers the live time over the one that came with the profile', () => {
    expect(lastSeenMs(connects[1], { b: ago(2) })).toBe(NOW - 2 * 60000);
    expect(lastSeenMs(connects[1], {})).toBe(NOW - 600 * 60000);
    expect(lastSeenMs(connects[0], { a: 'not a date' })).toBe(0);
  });

  it('keeps to the limit and skips repeated or broken entries', () => {
    const many = [
      ...connects,
      { _id: 'c', fullName: 'Chanda again' },
      { fullName: 'No id' },
      null as any,
    ];
    const seen = { a: ago(1), c: ago(2), d: ago(3), e: ago(4) };
    const list = recentlyActiveConnects(many, new Set(), seen, 3);
    expect(list.map(person => person._id)).toEqual(['a', 'c', 'd']);
    expect(recentlyActiveConnects(null, new Set(), seen)).toEqual([]);
  });

  it('orders people seen at the same moment by name', () => {
    const list = recentlyActiveConnects(connects, new Set(), { d: ago(5), c: ago(5) });
    expect(list.map(person => person._id)).toEqual(['c', 'd', 'b']);
  });
});

describe('time marks', () => {
  it('writes a short mark', () => {
    expect(shortAgo(NOW - 10 * 1000, NOW)).toBe('1m');
    expect(shortAgo(NOW - 59 * 60000, NOW)).toBe('59m');
    expect(shortAgo(NOW - 60 * 60000, NOW)).toBe('1h');
    expect(shortAgo(NOW - 26 * 3600000, NOW)).toBe('1d');
    expect(shortAgo(NOW - 15 * 86400000, NOW)).toBe('2w');
    expect(shortAgo(NOW - 70 * 86400000, NOW)).toBe('2mo');
    expect(shortAgo(NOW - 800 * 86400000, NOW)).toBe('2y');
    expect(shortAgo(0, NOW)).toBe('');
  });

  it('says it in words for screen readers', () => {
    expect(spokenAgo(NOW - 60000, NOW)).toBe('active 1 minute ago');
    expect(spokenAgo(NOW - 3 * 3600000, NOW)).toBe('active 3 hours ago');
    expect(spokenAgo(NOW - 2 * 86400000, NOW)).toBe('active 2 days ago');
    expect(spokenAgo(0, NOW)).toBe('');
  });
});
