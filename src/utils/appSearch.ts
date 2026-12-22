/**
 * Finds Connect's own settings, features and screens for the header search
 * (src/data/appSearchIndex.ts holds the list). The website has the same rules
 * in web/src/utils/appSearch.js: change both together.
 */
export interface AppSearchable {
  label: string;
  /** Other words people type for it. */
  words?: string;
  /** Finding the section finds everything in it. */
  section?: string;
  /**
   * Its name starts with a word that mostly means something else here
   * ("Call recordings" for "call"): listed after the other good matches.
   */
  after?: boolean;
}

// Words people type around the thing they want: "how to change my password".
const FILLER = new Set(
  'a an and can change do for go how i in is me my of off on open please set the to turn where with'.split(' '),
);

const clean = (text?: string) =>
  String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .trim();

const split = (text?: string) => clean(text).split(/[\s\-_.,:;!?/"()&+·›]+/).filter(Boolean);

type Prepared = { label: string; labelWords: string[]; words: string[]; all: string[] };
const prepared = new WeakMap<AppSearchable, Prepared>();

// The list is searched on every key, so each item is taken apart only once.
const prepare = (item: AppSearchable): Prepared => {
  let parts = prepared.get(item);
  if (!parts) {
    const labelWords = split(item.label);
    const words = [...labelWords, ...split(item.words)];
    parts = { label: clean(item.label), labelWords, words, all: [...words, ...split(item.section)] };
    prepared.set(item, parts);
  }
  return parts;
};

/** The words that matter; all of them when every word is a filler ("my"). */
const typedWords = (query: string) => {
  const words = split(query);
  const useful = words.filter((word) => !FILLER.has(word));
  return useful.length ? useful : words;
};

/** 0 = no match; higher is better. */
export const appMatchScore = (item: AppSearchable, query: string): number => {
  const typed = typedWords(query);
  // "#cats" and "@rahim" ask for posts and people.
  if (!typed.length || /^\s*[#@]/.test(query)) return 0;

  const whole = clean(query);
  const { label, labelWords, words, all } = prepare(item);
  const every = (test: (part: string) => boolean) => typed.every(test);
  const startsAny = (list: string[], part: string) => list.some((word) => word.startsWith(part));

  if (label === whole || label === typed.join(' ')) return 7;
  if (label.startsWith(whole)) return item.after ? 4.5 : 6;
  if (every((part) => startsAny(labelWords, part))) return 5;
  // One letter says too little to look any further than the names.
  if (whole.length < 2) return 0;
  if (every((part) => words.includes(part))) return 4;
  if (every((part) => part.length > 2 && label.includes(part))) return 3;
  if (every((part) => startsAny(words, part))) return 2;
  // The section it is in: "privacy" lists everything under Privacy.
  return every((part) => startsAny(all, part)) ? 1 : 0;
};

const best = <T,>(items: T[], scoreOf: (item: T) => number): T[] =>
  items
    .map((item, index) => ({ item, index, score: scoreOf(item) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);

/** The matching items, best first; equal matches keep their order. */
export const searchAppItems = <T extends AppSearchable>(items: T[], query: string): T[] =>
  best(items, (item) => appMatchScore(item, query));

// How many letters have to change to turn one word into the other. Two
// neighbours swapped ("langauge") count as one.
const distance = (a: string, b: string): number => {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j += 1) rows[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
      }
    }
  }
  return rows[a.length][b.length];
};

/** For a search that found nothing at all: items a small typing mistake away. */
export const suggestAppItems = <T extends AppSearchable>(items: T[], query: string): T[] => {
  const typed = typedWords(query);
  if (!typed.length || typed.some((part) => part.length < 4) || /^\s*[#@]/.test(query)) return [];
  const near = (word: string, part: string) => {
    const allowed = part.length > 7 ? 2 : 1;
    if (word.length < part.length - allowed) return false;
    return (
      distance(part, word.slice(0, part.length)) <= allowed ||
      (word.length <= part.length + allowed && distance(part, word) <= allowed)
    );
  };
  return best(items, (item) => {
    const { labelWords, words } = prepare(item);
    if (typed.every((part) => labelWords.some((word) => near(word, part)))) return 2;
    return typed.every((part) => words.some((word) => near(word, part))) ? 1 : 0;
  });
};
