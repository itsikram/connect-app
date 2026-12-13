/**
 * Menu search. A tile matches when every typed word starts a word of its
 * name or of its extra search words ("blood", "bp", "quick todo"). Name
 * matches come first, then whole extra words ("bp" is Blood pressure before
 * it is the start of Heart rate's "bpm"), then the start of one.
 */
export interface MenuSearchable {
  label: string;
  searchWords?: string;
}

const split = (text: string) =>
  text
    .toLowerCase()
    .split(/[\s-]+/)
    .filter(Boolean);

/** 0 = no match; higher is better. */
export const menuMatchScore = (item: MenuSearchable, query: string): number => {
  const typed = split(query);
  if (typed.length === 0) return 0;
  const label = item.label.toLowerCase();
  const labelWords = split(item.label);
  const otherWords = split(item.searchWords ?? '');
  const startsAny = (words: string[], part: string) => words.some((word) => word.startsWith(part));

  if (label.startsWith(query.trim().toLowerCase())) return 5;
  if (typed.every((part) => startsAny(labelWords, part))) return 4;
  // Inside a word too ("book" finds Facebook), but only for the name.
  if (typed.every((part) => label.includes(part))) return 3;
  if (typed.every((part) => labelWords.includes(part) || otherWords.includes(part))) return 2;
  if (typed.every((part) => startsAny(labelWords, part) || startsAny(otherWords, part))) return 1;
  return 0;
};

/** The matching items, best first; equal matches keep their order. */
export const searchMenu = <T extends MenuSearchable>(items: T[], query: string): T[] =>
  items
    .map((item, index) => ({ item, index, score: menuMatchScore(item, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
