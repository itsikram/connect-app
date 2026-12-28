/**
 * Instant commands: short, unmistakable requests the agent runs without
 * asking the model ("open settings", "Rahim ke call dao", "ডার্ক মোড চালু করো").
 *
 * Every pattern must match the WHOLE sentence. Anything longer, unclear or
 * with a second request in it goes to the model, which understands it better.
 * A command that names a person only runs when that name is exactly one known
 * connect (see findExactPerson).
 *
 * Kept in step with the Connect web app:
 * src/components/modal/AIAgentModal/agentFastCommand.js.
 */
import { isAgentActionLeftOut } from '../config/playLeftOut';
import {
  findRelation,
  matchRelationConnects,
  stripHonorifics,
} from './agentRelations';

export type FastCommand = {
  action: string;
  parameters: Record<string, unknown>;
  /** Set when the command needs someone; resolve it to one connect first. */
  person: string;
};

export type KnownPerson = {
  id: string;
  name: string;
  /** Other names the person goes by: username, nickname, Bangla name. */
  names?: string[];
  relationshipTypes?: string[];
  gender?: string;
};

type Page = {
  action: string;
  parameters: Record<string, unknown>;
  data: boolean;
  names: string[];
};

const nfc = (value: unknown) => String(value || '').normalize('NFC');
const rx = (source: string) => new RegExp(nfc(source), 'iu');

// Politeness around a command that does not change what is asked.
const LEADING_FILLER = rx(
  '^(?:(?:please|pls|plz|kindly|ok|okay|hey|hi|connect|agent|ai|now|just|can you|could you|would you|will you|i want to|i want you to|ektu|doya kore|accha|acha|' +
    'প্লিজ|দয়া করে|একটু|আচ্ছা|এই|এখন|তুমি কি|তুমি)[\\s,]+)+',
);
const TRAILING_FILLER = rx(
  '(?:[\\s,]+(?:please|pls|plz|now|right now|for me|ektu|to|na|তো|না|প্লিজ|একটু|এখন|এখনই))+$',
);

/** The sentence without punctuation at the end and polite filler. */
export const cleanCommand = (text = '') =>
  nfc(text)
    .replace(/[‌‍]/g, '')
    .replace(/[“”"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.!?।,]+$/u, '')
    .replace(LEADING_FILLER, '')
    .replace(TRAILING_FILLER, '')
    .trim();

const page = (
  action: string,
  names: string[],
  {
    data = false,
    parameters = {},
  }: { data?: boolean; parameters?: Record<string, unknown> } = {},
): Page => ({
  action,
  parameters,
  // "show my tasks" may mean "read them to me": only "open" is instant.
  data,
  names,
});

const PAGES = [
  page('navigate_home', [
    'home',
    'feed',
    'news feed',
    'newsfeed',
    'হোম',
    'হোমপেজ',
    'ফিড',
    'নিউজফিড',
  ]),
  page(
    'navigate_connects',
    [
      'connects',
      'connections',
      'friends',
      'friend list',
      'friends list',
      'কানেক্টস',
      'কানেকশন',
      'ফ্রেন্ডস',
      'ফ্রেন্ড লিস্ট',
      'বন্ধু তালিকা',
      'বন্ধুদের তালিকা',
    ],
    { data: true },
  ),
  page(
    'navigate_message',
    [
      'messages',
      'message',
      'inbox',
      'chats',
      'messenger',
      'মেসেজ',
      'মেসেজেস',
      'ইনবক্স',
      'চ্যাট',
    ],
    { data: true },
  ),
  page('navigate_videos', ['videos', 'watch', 'ভিডিওস', 'ওয়াচ']),
  page('navigate_menu', ['menu', 'মেনু']),
  page('navigate_profile', ['profile', 'own profile', 'প্রোফাইল']),
  page('navigate_settings', ['settings', 'setting', 'সেটিংস', 'সেটিং']),
  page(
    'navigate_tasks',
    [
      'tasks',
      'task list',
      'todo list',
      'to do list',
      'to-do list',
      'todos',
      'টাস্ক',
      'টাস্কস',
      'টাস্ক লিস্ট',
    ],
    { data: true },
  ),
  page('navigate_notes', ['notes', 'নোট', 'নোটস'], { data: true }),
  page('navigate_calendar', ['calendar', 'ক্যালেন্ডার'], { data: true }),
  page('navigate_fitness', ['fitness', 'ফিটনেস']),
  page('navigate_wallet', ['wallet', 'ওয়ালেট']),
  page('navigate_recovery', ['recovery', 'রিকভারি']),
  page('navigate_camera', ['camera', 'ক্যামেরা']),
  page('navigate_downloads', ['downloads', 'ডাউনলোডস']),
  page('navigate_media_player', ['media player', 'মিডিয়া প্লেয়ার']),
  page('navigate_youtube', ['youtube', 'ইউটিউব']),
  page(
    'NAVIGATE',
    ['notifications', 'notification', 'নোটিফিকেশন', 'নোটিফিকেশনস'],
    {
      data: true,
      parameters: { route: 'notifications' },
    },
  ),
];
const pageByName = new Map(
  PAGES.flatMap(entry =>
    entry.names.map(name => [nfc(name), entry] as [string, Page]),
  ),
);

const BANGLA_OPEN =
  '(?:খোলো|খোল|খুলো|খুলুন|খোলেন|খুলে\\s*(?:দাও|দিন|দেন|দে)|ওপেন\\s*(?:করো|করুন|কর|করে দাও)|যাও|যান|চলো|নিয়ে\\s*(?:যাও|চলো)|চালু\\s*(?:করো|করুন|কর))';
const BANGLISH_OPEN =
  '(?:jao|jan|cholo|kholo|khulo|khulun|khol|open\\s+(?:koro|korun|kor)|khule\\s+(?:dao|den|din)|niye\\s+(?:jao|cholo)|chalu\\s+(?:koro|korun|kor))';

const PAGE_PATTERNS: Array<{ pattern: RegExp; shows?: boolean }> = [
  {
    pattern: rx(
      '^(?:open up|open|go to|goto|go(?=\\s+home$)|take me to|navigate to|launch|visit)\\s+(?:(?:the|my)\\s+)*(.+?)(?:\\s+(?:page|screen|section|tab|app))?$',
    ),
  },
  {
    pattern: rx(
      '^(?:show me|show|view|see)\\s+(?:(?:the|my)\\s+)*(.+?)(?:\\s+(?:page|screen|section|tab))?$',
    ),
    shows: true,
  },
  {
    pattern: rx(
      `^(?:amar\\s+)?(.+?)(?:\\s+(?:page|app))?(?:\\s+(?:e|te|ta))?\\s+${BANGLISH_OPEN}$`,
    ),
  },
  {
    pattern: rx(
      `^(?:আমার\\s+)?(.+?)(?:\\s*(?:পেজ|পেইজ|অ্যাপ))?(?:ে|তে|টা|টি|এ)?\\s*${BANGLA_OPEN}$`,
    ),
  },
];

const CALL_WORD = '(?:video|audio|voice|phone)';
const CALL_PATTERNS = [
  rx(`^(?:(${CALL_WORD})\\s+)?call\\s+(?:to\\s+)?(.+)$`),
  rx(
    `^(?:make|start|place|give)\\s+(?:a\\s+|an\\s+)?(?:(${CALL_WORD})\\s+)?call\\s+(?:to|with)\\s+(.+)$`,
  ),
];
// The name comes first in Bangla word order.
const NAME_FIRST_CALL_PATTERNS = [
  rx(
    `^(.+?)\\s+ke\\s+(?:ekta\\s+)?(?:(${CALL_WORD})\\s+)?(?:call|phone|fon)\\s+(?:koro|korun|kor|dao|den|din|de|lagao)$`,
  ),
  rx(
    '^(.+?)\\s*কে\\s*(?:একটা\\s*)?(?:(ভিডিও|অডিও|ভয়েস)\\s*)?(?:কল|ফোন)\\s*(?:করো|করুন|কর|দাও|দিন|দেন|দে|লাগাও)$',
  ),
];

const CHAT_PATTERNS = [
  rx('^(?:message|text|(?:open (?:the |a )?)?chat with)\\s+(.+)$'),
  rx(`^(.+?)\\s*(?:er|r)\\s+(?:chat|inbox)\\s+${BANGLISH_OPEN}$`),
  rx(`^(.+?)(?:ের|র)\\s*(?:চ্যাট|ইনবক্স)\\s*${BANGLA_OPEN}$`),
];

const PROFILE_PATTERNS = [
  rx(
    "^(?:open|show me|show|view|see|go to)\\s+(.+?)(?:['’]s|s['’])?\\s+profile$",
  ),
  rx(
    `^(.+?)\\s+(?:er|r)\\s+profile(?:\\s+(?:e|ta))?\\s+(?:${BANGLISH_OPEN}|dekhao|dekhan)$`,
  ),
  rx(`^(.+?)(?:ের|র)\\s*প্রোফাইল(?:ে|টা)?\\s*(?:${BANGLA_OPEN}|দেখাও|দেখান)$`),
];

// Carrom is spelled in many ways, and often called by its board.
const CARROM = '(?:carr?[ao]m|k[ae]rr?om)(?:\\s+board)?';
const CARROM_BANGLA = '(?:ক্যারা?ম|কেরা?ম)(?:\\s*বোর্ড)?';
// The other table games, by the names people say.
const POLICE = '(?:chor[\\s-]*police|চোর\\s*পুলিশ)';
const CALLBREAK = '(?:call[\\s-]*br(?:eak|ake|idge)|কল\\s*(?:ব্রেক|ব্রিজ))';
const POOL = '(?:(?:8|eight)[\\s-]*ball(?:\\s+pool)?|pool\\s+game|billiards?)';
const TABLE_PATTERN = rx(
  `^(?:(?:open|play|start|launch|let['’]?s play)\\s+(?:a\\s+|the\\s+)?(?:game of\\s+)?)?(${POLICE}|${CALLBREAK}|${POOL})(?:\\s+(?:game|khela|খেলা|গেম))?(?:\\s+(?:khelbo|khelte chai|kheli|khelbo|খেলবো|খেলব|খেলতে চাই|খেলি|খোলো))?$`,
);
const GAME_PATTERNS = [
  rx(
    `^(?:open|play|start|launch|let['’]?s play)\\s+(?:a\\s+|the\\s+)?(?:game of\\s+)?(ludo|chess|${CARROM})(?:\\s+game)?$`,
  ),
  rx(
    `^(ludo|chess|daba|${CARROM})(?:\\s+(?:game|khela))?\\s+(?:khelbo|khelte chai|kheli|shuru\\s+(?:koro|korun)|start\\s+(?:koro|korun)|chalu\\s+(?:koro|korun)|kholo|open\\s+(?:koro|korun))$`,
  ),
  rx(
    `^(লুডো|লুডু|দাবা|চেস|${CARROM_BANGLA})\\s*(?:খেলা|গেম)?\\s*(?:খেলবো|খেলব|খেলতে চাই|খেলি|খোলো|শুরু\\s*(?:করো|করুন)|চালু\\s*(?:করো|করুন))$`,
  ),
];

const THEME_PATTERNS = [
  rx(
    '^(?:set|use|enable|activate|turn on|switch on|switch to|change to)\\s+(?:the\\s+)?(dark|light|night)\\s*(?:mode|theme)$',
  ),
  rx('^(?:turn\\s+)?(dark|light|night)\\s*(?:mode|theme)(?:\\s+on)?$'),
  rx(
    '^(dark|light|night)\\s*(?:mode|theme)\\s+(?:e\\s+jao|(?:on|chalu|set)\\s+(?:koro|korun|kor)|koro|korun|dao|kore\\s+dao)$',
  ),
  rx(
    '^(ডার্ক|লাইট|নাইট)\\s*(?:মোড|থিম)\\s*(?:(?:অন|চালু|সেট)\\s*)?(?:করো|করুন|কর|করে\\s*দাও|দাও)$',
  ),
];

const YOUTUBE_PATTERNS = [
  rx(
    '^(?:search|look up|find)\\s+(?:on\\s+|in\\s+)?youtube\\s+(?:for\\s+)?(.+)$',
  ),
  rx('^(?:search|find|look up)\\s+(?:for\\s+)?(.+?)\\s+(?:on|in)\\s+youtube$'),
  rx(
    '^youtube\\s*e\\s+(.+?)\\s+(?:khojo|khoj|khuje\\s+dao|search\\s+(?:koro|korun|kor|dao))$',
  ),
  rx(
    '^ইউটিউবে\\s+(.+?)\\s+(?:খোঁজো|খোজো|খুঁজুন|খুঁজে\\s*দাও|সার্চ\\s*(?:করো|করুন|কর|দাও))$',
  ),
];

// "him", "someone", "back" are not names; the model resolves them in context.
const NOT_A_NAME = rx(
  '(?:^|\\s)(?:him|her|them|it|this|that|me|you|us|back|again|later|someone|somebody|everyone|everybody|all|anyone|and|then|or|if|when|at|tomorrow|today|tonight|' +
    'oke|take|tare|o|shobai|sobai|ও|তা|উনা|উনি|ওকে|তাকে|তারে|ওদের|তাদের|ওর|তার|সবাই|সবাইকে|কাউকে|এবং|আর|তারপর)(?:\\s|$)',
);

const cleanName = (value: unknown) => {
  const name = String(value || '')
    .replace(/^(?:my\s+|amar\s+|আমার\s+)/iu, '')
    .trim();
  if (!name || name.length > 40 || name.split(' ').length > 4) return '';
  if (!/^[\p{L}\p{M}\p{N}._'’ -]+$/u.test(name) || NOT_A_NAME.test(name))
    return '';
  return name;
};

const firstMatch = (patterns: RegExp[], text: string) => {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match;
  }
  return null;
};

const command = (
  action: string,
  parameters: Record<string, unknown> = {},
  person = '',
): FastCommand => ({ action, parameters, person });

/**
 * The catalog action for an unmistakable command, or null. `person` is set
 * when the command needs someone; the caller must resolve it to one connect.
 */
export const parseFastCommand = (text = ''): FastCommand | null => {
  const found = matchFastCommand(text);
  if (!found || !isAgentActionLeftOut(found.action)) return found;
  // Without Google Calendar, "calendar" means Connect's own.
  return found.action === 'navigate_calendar'
    ? command('navigate_my_calendar')
    : null;
};

const matchFastCommand = (text: string): FastCommand | null => {
  const clean = cleanCommand(text);
  if (!clean || clean.length > 70) return null;

  for (const { pattern, shows } of PAGE_PATTERNS) {
    const match = clean.match(pattern);
    const entry = match && pageByName.get(match[1].toLowerCase().trim());
    if (entry && !(shows && entry.data))
      return command(entry.action, { ...entry.parameters });
  }

  const table = clean.match(TABLE_PATTERN);
  if (table) {
    if (/^(?:chor|চোর)/iu.test(table[1])) return command('start_chor_police');
    return command(/^(?:call|কল)/iu.test(table[1]) ? 'start_call_break' : 'start_pool');
  }

  const game = firstMatch(GAME_PATTERNS, clean);
  if (game) {
    if (/^(?:ludo|লুড)/iu.test(game[1])) return command('start_ludo');
    return command(/^(?:chess|daba|দাবা|চেস)/iu.test(game[1]) ? 'start_chess' : 'start_carrom');
  }

  const theme = firstMatch(THEME_PATTERNS, clean);
  if (theme) {
    const light = /^(?:light|লাইট)$/iu.test(theme[1]);
    return command('CHANGE_SETTING', {
      setting: 'themeMode',
      value: light ? 'light' : 'dark',
    });
  }

  const youtube = firstMatch(YOUTUBE_PATTERNS, clean);
  if (youtube) {
    const query = youtube[1].trim();
    if (/\b(?:and|then|download|play)\b|এবং|তারপর|ডাউনলোড/iu.test(query))
      return null;
    return command('SEARCH_YOUTUBE', { query });
  }

  const nameFirst = firstMatch(NAME_FIRST_CALL_PATTERNS, clean);
  const call = nameFirst
    ? { name: nameFirst[1], kind: nameFirst[2] }
    : (() => {
        const match = firstMatch(CALL_PATTERNS, clean);
        return match ? { name: match[2], kind: match[1] } : null;
      })();
  if (call) {
    const person = cleanName(call.name);
    if (!person) return null;
    return command(
      /^(?:video|ভিডিও)$/iu.test(call.kind || '')
        ? 'START_VIDEO_CALL'
        : 'START_AUDIO_CALL',
      {},
      person,
    );
  }

  const profile = firstMatch(PROFILE_PATTERNS, clean);
  if (profile) {
    const person = cleanName(profile[1]);
    return person ? command('VIEW_PROFILE', {}, person) : null;
  }

  const chat = firstMatch(CHAT_PATTERNS, clean);
  if (chat) {
    const person = cleanName(chat[1]);
    return person ? command('OPEN_CHAT', {}, person) : null;
  }
  return null;
};

// ── Names ────────────────────────────────────────────────────────────────

const BANGLA_CONSONANTS: Record<string, string> = {
  ক: 'k|c|q',
  খ: 'kh|k',
  গ: 'g',
  ঘ: 'gh|g',
  ঙ: 'ng|n',
  চ: 'ch|c',
  ছ: 'ch|s',
  জ: 'j|z',
  ঝ: 'jh|j|z',
  ঞ: 'n',
  ট: 't',
  ঠ: 'th|t',
  ড: 'd',
  ঢ: 'dh|d',
  ণ: 'n',
  ত: 'th|t',
  থ: 'th|t',
  দ: 'dh|d',
  ধ: 'dh|d',
  ন: 'n',
  প: 'p',
  ফ: 'ph|f|p',
  ব: 'b|v|w',
  ভ: 'bh|v|b',
  ম: 'm',
  য: 'j|z|y',
  র: 'r',
  ল: 'l',
  শ: 'sh|s',
  ষ: 'sh|s',
  স: 'sh|s|c',
  হ: 'h',
  ৎ: 't',
};
const BANGLA_VOWELS: Record<string, string> = {
  অ: 'o|a|u',
  আ: 'aa|a',
  ই: 'ee|i|e|y',
  ঈ: 'ee|i|e|y',
  উ: 'oo|u|o|w',
  ঊ: 'oo|u|o',
  এ: 'ae|ai|e|a',
  ঐ: 'oi|ai|oy',
  ও: 'ow|o|u|w',
  ঔ: 'ou|au|ow',
  ঋ: 'ri',
  'া': 'aa|a',
  'ি': 'ee|i|e|y',
  'ী': 'ee|i|e|y',
  'ু': 'oo|u|o|w',
  'ূ': 'oo|u|o',
  'ে': 'ae|ai|ay|e|a',
  'ৈ': 'oi|ai|oy',
  'ো': 'ow|o|u',
  'ৌ': 'ou|au|ow',
  'ৃ': 'ri|r',
};
const NUKTA = '়';
const HASANTA = '্';

/**
 * A pattern for the usual Latin spellings of a Bangla name: "রহিম" matches
 * Rahim and Rohim but not Rahima or Karim. Null for other text.
 */
export const banglaNamePattern = (name = '') => {
  const letters = [...nfc(name).replace(/[\sঁ‌‍]+/g, '')];
  if (letters.length < 2 || !letters.every(letter => /[ঀ-৿]/u.test(letter)))
    return null;
  let source = '';
  for (let i = 0; i < letters.length; i += 1) {
    const letter = letters[i];
    let sounds = BANGLA_CONSONANTS[letter];
    if (sounds) {
      let next = letters[i + 1];
      if (next === NUKTA) {
        // ড় ঢ় are "r" sounds; য় is a soft "y" that is often not written.
        sounds = letter === 'য' ? '' : 'rh|r';
        i += 1;
        next = letters[i + 1];
      }
      source += sounds ? `(?:${sounds}){1,2}` : '(?:ia|y|i|e)?';
      if (next === HASANTA) i += 1;
      // The unwritten vowel; at the end of a name it is silent or an "o"
      // (শুভ, Shuvo), which keeps রহিম (Rahim) apart from Rahima.
      else if (sounds && !next) source += 'o?';
      else if (sounds && !BANGLA_VOWELS[next]) source += '[aou]?';
    } else if (BANGLA_VOWELS[letter]) {
      source += `(?:${BANGLA_VOWELS[letter]})`;
    } else if (letter === 'ং') {
      source += '(?:ng|n|m)';
    } else if (letter !== 'ঃ') {
      return null;
    }
  }
  return new RegExp(`^${source}$`, 'i');
};

export const normalizeName = (value: unknown = '') =>
  nfc(value)
    .toLowerCase()
    .replace(/[‌‍]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

/** True when `wanted` is this name, or a whole word of it, in either script. */
export const isExactName = (wanted: unknown, candidate: unknown) => {
  const query = normalizeName(wanted);
  const name = normalizeName(candidate);
  if (!query || !name) return false;
  if (query === name) return true;
  const words = name.split(' ');
  const asked = query.split(' ');
  return asked.every(part => {
    if (words.includes(part)) return true;
    const pattern = banglaNamePattern(part);
    return Boolean(pattern) && words.some(word => pattern.test(word));
  });
};

/**
 * The single known connect a spoken name can only mean, or null. `people` are
 * { id, name, names?, relationshipTypes?, gender? }.
 */
export const findExactPerson = <T extends KnownPerson>(
  spokenName: string,
  people: T[] = [],
): T | null => {
  const known = people.filter(person => person?.id);
  if (findRelation(spokenName)) {
    const matches = (matchRelationConnects(spokenName, known)?.matches ||
      []) as T[];
    return matches.length === 1 ? matches[0] : null;
  }
  const wanted = stripHonorifics(spokenName);
  if (normalizeName(wanted).length < 2) return null;
  const matches = known.filter(person =>
    [person.name, ...(person.names || [])].some(name =>
      isExactName(wanted, name),
    ),
  );
  if (matches.length === 1) return matches[0];
  // "Rahim" when one person is called exactly that and others only partly.
  const whole = matches.filter(person =>
    [person.name, ...(person.names || [])].some(
      name => normalizeName(name) === normalizeName(wanted),
    ),
  );
  return whole.length === 1 ? whole[0] : null;
};
