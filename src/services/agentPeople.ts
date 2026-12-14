/**
 * Who the user means: "Rahim", "রহিম ভাই", "my mom", "him".
 *
 * The user's own connects come first and an exact name needs no server
 * request. A name that only resembles someone is returned as not `sure`, so
 * the agent asks before it calls or writes to that person.
 */
import { AgentMessage } from '../types/aiAgent';
import { findExactPerson, isExactName, KnownPerson } from './agentFastCommand';
import { matchRelationConnects, stripHonorifics } from './agentRelations';

type Row = Record<string, unknown>;

export type AgentPerson = KnownPerson & {
  username?: string;
  profilePic?: string;
  /** The connect as the server sent it (the chat screen needs it). */
  raw?: Row;
};

export type ProfileChoice = NonNullable<AgentMessage['profileChoices']>[number];

export type ResolvedPerson = {
  id: string;
  name?: string;
  profilePic?: string;
  /** False when the name only resembles the one that was said. */
  sure?: boolean;
};

/** Several people fit: the user has to pick one. */
export type AmbiguousPersonError = Error & { profileChoices?: ProfileChoice[] };

const asRow = (value: unknown): Row =>
  value && typeof value === 'object' ? (value as Row) : {};

export const getConnectDisplayName = (connect: Row) => {
  const user = asRow(connect.user);
  if (connect.fullName) return String(connect.fullName);
  if (user.fullName) return String(user.fullName);
  const full = `${user.firstName || connect.firstName || ''} ${
    user.surname || connect.surname || ''
  }`.trim();
  return String(
    full ||
      connect.username ||
      connect.displayName ||
      user.displayName ||
      connect.nickname ||
      user.nickname ||
      connect.name ||
      user.name ||
      user.username ||
      'Unknown',
  );
};

/** A connect or search result with every name the person goes by. */
export const toAgentPerson = (item: Row): AgentPerson => {
  const nested = asRow(item.user);
  const name = getConnectDisplayName(item);
  return {
    id: String(
      item._id || item.id || item.userId || nested._id || nested.id || '',
    ),
    name: name === 'Unknown' ? '' : name,
    username: String(item.username || nested.username || '') || undefined,
    names: [item, nested]
      .flatMap(source => [
        source.username,
        source.nickname,
        source.displayName,
        source.banglaName,
        source.fullName,
        source.name,
        `${source.firstName || ''} ${source.surname || ''}`,
      ])
      .map(value => String(value || '').trim())
      .filter(Boolean),
    profilePic:
      String(
        item.profilePic ||
          item.profilePicture ||
          item.avatar ||
          nested.profilePic ||
          nested.profilePicture ||
          nested.avatar ||
          '',
      ) || undefined,
    relationshipTypes: Array.isArray(item.relationshipTypes)
      ? item.relationshipTypes.map(String)
      : [],
    gender: String(item.gender || nested.gender || '') || undefined,
    raw: item,
  };
};

const goesByName = (person: KnownPerson, spokenName: string) =>
  [person.name, ...(person.names || [])].some(name =>
    isExactName(stripHonorifics(spokenName), name),
  );

/**
 * Whether an id the AI chose belongs to the name it gave. Models mix up ids,
 * and a wrong one would call or message someone else.
 */
export const isSamePerson = (
  userId: string,
  userName: string,
  people: KnownPerson[],
): boolean => {
  const person = people.find(item => item.id === userId);
  if (!person) return false;
  if (!userName.trim() || goesByName(person, userName)) return true;
  return Boolean(
    matchRelationConnects(userName, people)?.matches.some(
      item => item.id === userId,
    ),
  );
};

export const normalizeConnectName = (value: unknown) =>
  String(value || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ঀ-৿]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const levenshteinDistance = (left: string, right: string) => {
  if (left === right) return 0;
  if (!left) return right.length;
  if (!right) return left.length;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let index = 1; index <= left.length; index += 1) {
    const current = [index];
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (left[index - 1] === right[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[right.length];
};

const spellingSimilarity = (left: string, right: string) =>
  1 - levenshteinDistance(left, right) / Math.max(left.length, right.length, 1);

/** 0–1: how much a person's closest name resembles the spoken one. */
const nameSimilarity = (person: AgentPerson, spokenName: string) => {
  const wanted = normalizeConnectName(stripHonorifics(spokenName));
  if (wanted.length < 3) return 0;
  const words = wanted.split(' ');
  let best = 0;
  [person.name, ...(person.names || [])].forEach(name => {
    const candidate = normalizeConnectName(name);
    if (!candidate) return;
    const parts = candidate.split(' ');
    // Every spoken word has to resemble a word of the name.
    const worstWord = Math.min(
      ...words.map(word =>
        Math.max(
          ...parts.map(part =>
            part.startsWith(word) && word.length >= 3
              ? Math.max(0.8, spellingSimilarity(word, part))
              : spellingSimilarity(word, part),
          ),
        ),
      ),
    );
    best = Math.max(best, worstWord, spellingSimilarity(wanted, candidate));
  });
  return best;
};

const MIN_SIMILARITY = 0.6;

const toChoice = (person: AgentPerson): ProfileChoice => ({
  id: person.id,
  name: person.name,
  username: person.username,
  profilePic: person.profilePic,
});

const askWhich = (message: string, people: AgentPerson[]) => {
  const error = new Error(message) as AmbiguousPersonError;
  error.profileChoices = people.slice(0, 5).map(toChoice);
  return error;
};

const OWN_PROFILE = [
  'me',
  'my profile',
  'myself',
  'নিজের প্রোফাইল',
  'আমার প্রোফাইল',
];
const PRONOUNS = [
  'him',
  'her',
  'them',
  'oke',
  'take',
  'ওকে',
  'তাকে',
  'ওর',
  'তার',
];

/**
 * Finds the person behind a spoken name. Throws an AmbiguousPersonError when
 * several fit, and returns null when nobody does. `includeStrangers` is for
 * requests about people who are usually not connects yet (add, follow, find).
 */
export const createPersonResolver =
  (sources: {
    getKnown: () => AgentPerson[];
    /** Searches all of Connect. */
    search: (name: string) => Promise<Row[]>;
    getActiveUser: () => { id?: string; name?: string } | undefined;
    getSelf: () => { id: string; name: string } | null;
  }) =>
  async (
    query: string,
    { includeStrangers = false }: { includeStrangers?: boolean } = {},
  ): Promise<ResolvedPerson | null> => {
    const spoken = query.normalize('NFC').replace(/[‌‍]/g, '').trim();
    const lowered = spoken.toLowerCase();
    const self = sources.getSelf();
    if (OWN_PROFILE.includes(lowered) && self) return { ...self, sure: true };
    if (PRONOUNS.includes(lowered)) {
      const active = sources.getActiveUser();
      if (active?.id) return { id: active.id, name: active.name, sure: true };
      throw new Error('Who do you mean? Tell me their name.');
    }

    const known = sources.getKnown();
    const found = (person: AgentPerson, sure: boolean): ResolvedPerson => ({
      id: person.id,
      name: person.name,
      profilePic: person.profilePic,
      sure,
    });

    // "my mom", "আম্মু", "baba", "my wife": the relationship tags on the
    // user's connects, never a name search (which could find a stranger
    // called "Momin").
    const related = matchRelationConnects(spoken, known);
    if (related) {
      const matches = related.matches as AgentPerson[];
      if (matches.length === 1) return found(matches[0], true);
      if (matches.length > 1)
        throw askWhich(`Which ${related.relation.label} do you mean?`, matches);
      throw new Error(
        `I couldn't find your ${related.relation.label} in your connects. Open their profile, set the relationship (for example Parent), or tell me their name.`,
      );
    }

    if (!includeStrangers) {
      const exact = findExactPerson(spoken, known);
      if (exact) return found(exact, true);
      const sameName = known.filter(person => goesByName(person, spoken));
      if (sameName.length > 1)
        throw askWhich('I found several people with that name.', sameName);
    }

    const name = stripHonorifics(spoken);
    const people = new Map(known.map(person => [person.id, person]));
    if (name) {
      (await sources.search(name)).forEach(row => {
        const person = toAgentPerson(row);
        if (
          person.id &&
          person.name &&
          !people.has(person.id) &&
          person.id !== self?.id
        )
          people.set(person.id, person);
      });
    }
    const candidates = [...people.values()];
    const exact = candidates.filter(person => goesByName(person, spoken));
    if (exact.length === 1) return found(exact[0], true);
    if (exact.length > 1)
      throw askWhich('I found several people with that name.', exact);

    const scored = candidates
      .map(person => ({ person, score: nameSimilarity(person, spoken) }))
      .filter(item => item.score >= MIN_SIMILARITY)
      .sort((a, b) => b.score - a.score);
    if (!scored.length) return null;
    const closest = scored.filter(item => scored[0].score - item.score < 0.05);
    if (closest.length > 1)
      throw askWhich(
        `I couldn't find "${name}".`,
        closest.map(item => item.person),
      );
    return found(scored[0].person, false);
  };

const SPOKEN_ORDINALS: Array<[RegExp, number]> = [
  [/\b(first|1st|number one|prothom|prothomjon)\b|প্রথম|এক নম্বর|১ নম্বর/i, 0],
  [
    /\b(second|2nd|number two|ditiyo|ditiyojon)\b|দ্বিতীয়|দুই নম্বর|২ নম্বর/i,
    1,
  ],
  [/\b(third|3rd|number three|tritiyo)\b|তৃতীয়|তিন নম্বর|৩ নম্বর/i, 2],
  [/\b(fourth|4th|number four)\b|চতুর্থ|চার নম্বর|৪ নম্বর/i, 3],
  [/\b(fifth|5th|number five)\b|পঞ্চম|পাঁচ নম্বর|৫ নম্বর/i, 4],
  [/\b(last|shesh)\b|শেষ(?:ের)?(?:জন)?/i, -1],
];

const YES =
  /^(?:yes|yeah|yep|yup|ok|okay|sure|right|correct|ha|haa|hae|hum|hmm|ji|jee|thik|thik ache|হ্যাঁ|হ্যা|হা|হুম|জি|জ্বি|ঠিক আছে|ঠিক)(?:\s+(?:please|koro|korun|করো|করুন|him|her))?[\s.!।]*$/iu;

/**
 * Lets a voice user answer "which person?" out loud: by position ("the
 * second one", "2", "দ্বিতীয়জন"), by a name part only one choice has, or
 * with "yes" when there is one choice.
 */
export const matchSpokenChoice = (
  text: string,
  choices: ProfileChoice[],
): ProfileChoice | null => {
  // A longer sentence is a new request, not an answer.
  if (!choices.length || text.trim().split(/\s+/).length > 6) return null;
  if (choices.length === 1 && YES.test(text.trim().normalize('NFC')))
    return choices[0];
  const digit = text.trim().match(/^([1-5১-৫])[.!।]?$/);
  if (digit) {
    const index = '12345'.indexOf(digit[1]) + '১২৩৪৫'.indexOf(digit[1]) + 1;
    return choices[index] || null;
  }
  for (const [pattern, index] of SPOKEN_ORDINALS) {
    if (pattern.test(text)) {
      return choices[index < 0 ? choices.length - 1 : index] || null;
    }
  }
  const named = choices.filter(choice =>
    [choice.name, choice.username].some(name =>
      isExactName(stripHonorifics(text), name),
    ),
  );
  if (named.length === 1) return named[0];
  const tokensOf = (choice: ProfileChoice) =>
    normalizeConnectName(`${choice.name} ${choice.username || ''}`).split(' ');
  const spoken = normalizeConnectName(text).split(' ').filter(Boolean);
  const hits = choices.filter(choice =>
    tokensOf(choice).some(
      token =>
        token.length >= 3 &&
        spoken.includes(token) &&
        choices.filter(other => tokensOf(other).includes(token)).length === 1,
    ),
  );
  return hits.length === 1 ? hits[0] : null;
};
