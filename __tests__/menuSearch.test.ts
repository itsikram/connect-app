import { menuMatchScore, searchMenu } from '../src/utils/menuSearch';

const items = [
  { label: 'Maps', searchWords: 'google directions' },
  { label: 'Google Calendar', searchWords: 'events' },
  { label: 'Heart rate', searchWords: 'pulse bpm' },
  { label: 'Blood pressure', searchWords: 'bp cuff' },
  { label: 'Tasks', searchWords: 'todo to-do list' },
  { label: 'Walkie-talkie', searchWords: 'push to talk' },
  { label: 'Facebook', searchWords: 'fb' },
];
const find = (query: string) => searchMenu(items, query).map((item) => item.label);

test.each([
  ['name', 'map', ['Maps']],
  ['second word of the name', 'pressure', ['Blood pressure']],
  ['other words people use', 'cuff', ['Blood pressure']],
  ['a whole word before the start of one', 'bp', ['Blood pressure', 'Heart rate']],
  ['hyphenated words', 'to-do', ['Tasks']],
  ['word after a hyphen', 'talkie', ['Walkie-talkie']],
  ['inside the name', 'book', ['Facebook']],
  ['several words', 'calendar goo', ['Google Calendar']],
  ['capitals and spaces', '  MAPS ', ['Maps']],
  ['nothing', 'zzz', []],
  ['empty query', '   ', []],
])('finds by %s', (_name, query, expected) => {
  expect(find(query)).toEqual(expected);
});

test('name matches come before matches on the extra words', () => {
  expect(find('google')).toEqual(['Google Calendar', 'Maps']);
  expect(menuMatchScore(items[1], 'google')).toBeGreaterThan(menuMatchScore(items[0], 'google'));
});
