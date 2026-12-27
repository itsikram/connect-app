import type { AgentMessage } from '../types/aiAgent';

/**
 * Conversation sessions of the AI agent.
 *
 * The saved chat is one long list, but the agent only "remembers" the current
 * session: the messages since the last one that opened a new topic. A new
 * session starts when the user asks for one, comes back after a long pause,
 * or says something that has nothing to do with what was being talked about.
 * Without this the last turns of the old topic were sent along with every new
 * request, and answers mixed the two.
 *
 * When in doubt the session is kept: a follow-up that loses its context is
 * worse than a new topic that still carries a little of the old one.
 *
 * The website has the same rules in
 * src/components/modal/AIAgentModal/agentSession.js: change both together.
 */

/** A pause this long between two requests starts a new session. */
export const SESSION_IDLE_MS = 20 * 60_000;
/** How many recent messages of the session a new request is compared with. */
const SESSION_LOOKBACK = 6;

export type SessionChange = 'asked' | 'idle' | 'topic';

const nfc = (value: string) => String(value || '').normalize('NFC');

/** The messages of the current session (from the last one that opened it). */
export const currentSessionMessages = (
  messages: AgentMessage[],
): AgentMessage[] => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].newSession) return messages.slice(index);
  }
  return messages;
};

const NEW_TOPIC_EN = new RegExp(
  '^(?:(?:please|ok|okay|hey|now)[ ,]+)?' +
    '(?:' +
    "(?:let'?s |can we |i want to |i'd like to )?" +
    '(?:start|begin|open|have|talk about|switch to|move to|change to|go to) ' +
    '(?:a |an |the )?(?:new|another|different|fresh) ' +
    '(?:topic|chat|conversation|session|subject)' +
    '|new (?:topic|chat|conversation|session|subject)' +
    '|change (?:the )?(?:topic|subject)' +
    '|start over|start again|fresh start' +
    '|forget (?:that|this|it|everything|all that|all of that)' +
    '|reset (?:the |this )?(?:chat|conversation|session)' +
    ')(?![a-z])(?: please)?[\\s.,:;!\\-–—]*',
  'i',
);

const NEW_TOPIC_BN = new RegExp(
  nfc(
    '^(?:আচ্ছা|ঠিক আছে|এখন|এবার)?[\\s,]*' +
      '(?:' +
      'নতুন (?:বিষয়|টপিক|চ্যাট|কথা|সেশন|আলাপ|প্রসঙ্গ)(?:ে)?' +
      '|অন্য (?:বিষয়|প্রসঙ্গ|টপিক|কথা)(?:ে|য়)?' +
      '|(?:বিষয়|প্রসঙ্গ|টপিক) (?:বদলাও|বদলান|বদলাই|পরিবর্তন)' +
      '|আবার শুরু|নতুন করে শুরু|আগেরটা ভুলে যাও|আগের কথা ভুলে যাও|সব ভুলে যাও' +
      ')' +
      '(?: (?:শুরু )?(?:করো|করুন|করি|কর|আসি|যাই|চলো|চলুন|বলি|বলব))?' +
      '[\\s.,:;!।\\-–—]*',
  ),
);

/**
 * "New topic", "start over", "নতুন বিষয়"… at the start of a request.
 * `rest` is what the user asked after it (empty when that was all).
 */
export const splitNewTopicRequest = (
  text: string,
): { asked: boolean; rest: string } => {
  const clean = nfc(text).replace(/\s+/g, ' ').trim();
  const match = NEW_TOPIC_EN.exec(clean) || NEW_TOPIC_BN.exec(clean);
  if (!match) return { asked: false, rest: clean };
  return { asked: true, rest: clean.slice(match[0].length).trim() };
};

const SPLIT = /[\s.,!?;:'"“”‘’()[\]{}<>/\\|@#$%^&*+=~`।—–-]+/;

const tokens = (text: string) =>
  nfc(text).toLowerCase().split(SPLIT).filter(Boolean);

// Words that point back at what was said before.
const FOLLOW_UP_WORDS = new Set(
  [
    // English
    'it its that this these those them they their theirs he him his she her',
    'hers there then same again also too another more else instead other',
    'others both either neither previous earlier above former latter one ones',
    'continue further so yes yeah yep no nope ok okay sure thanks thank',
    // Bangla
    'এটা এটি ওটা ওটি সেটা সেটি এগুলো ওগুলো সেগুলো এটার ওটার সেটার এর ওর তার',
    'তাকে ওকে তাদের ওদের তিনি সে উনি উনাকে উনার ওখানে সেখানে আবার আরও আরো',
    'একই এবং আর তাহলে তারপর সেই ওই এই হ্যাঁ হ্যা না ঠিক আচ্ছা ধন্যবাদ আগের পরের',
  ]
    .join(' ')
    .split(' ')
    .map(nfc),
);

// A request that begins like this goes on with the conversation.
const FOLLOW_UP_START =
  /^(?:and|but|or|so|also|then|what about|how about|what else|anything else|tell me more|go on|why not|how come|are you sure|really)(?![a-z])/i;

// Too common to say anything about the topic.
const COMMON_WORDS = new Set(
  (
    'the a an of to in on at for from by with about into over after before ' +
    'is are was were be been being am do does did done have has had having ' +
    'can could will would shall should may might must i me my mine we us our ' +
    'you your yours what which who whom whose when where why how not dont ' +
    'please tell show give get make let know want need like just now today ' +
    'some any all many much very and or but if as than out up down off ' +
    'কি কী কে কার কাকে কোথায় কখন কেন কীভাবে কিভাবে কত কোন আমি আমার আমাকে ' +
    'আমরা আমাদের তুমি তোমার আপনি আপনার করো করুন করে করা করি হয় হবে হলো ' +
    'আছে ছিল নেই নাই বলো বলুন দাও দিন জন্য থেকে সাথে মধ্যে একটা একটি কিছু ' +
    'খুব অনেক এখন আজ তো ও'
  )
    .split(' ')
    .map(nfc),
);

const contentWords = (text: string) =>
  tokens(text).filter(
    word =>
      !COMMON_WORDS.has(word) &&
      !FOLLOW_UP_WORDS.has(word) &&
      word.length >= 3 &&
      !/^\d+$/.test(word),
  );

/** Same word, or the same word with another ending (weather / weather's). */
const sameWord = (a: string, b: string) => {
  if (a === b) return true;
  const shared = Math.min(a.length, b.length);
  if (shared < 4) return false;
  const stem = Math.max(4, shared - 2);
  return a.slice(0, stem) === b.slice(0, stem);
};

const asksSomething = (message?: AgentMessage) =>
  Boolean(
    message &&
      message.type === 'agent' &&
      (message.profileChoices?.length || /[?？]\s*$/.test(message.content)),
  );

/**
 * Whether this request opens a new session, and why. `session` holds the
 * finished messages of the current session, oldest first.
 */
export const decideSessionChange = ({
  text,
  session,
  now = Date.now(),
  awaitingAnswer = false,
}: {
  text: string;
  session: AgentMessage[];
  now?: number;
  /** The agent is waiting for a choice or a confirmation. */
  awaitingAnswer?: boolean;
}): SessionChange | null => {
  // Nothing said yet in this session: there is nothing to leave behind.
  const said = session.filter(item => item.type === 'user');
  if (!said.length) return null;
  if (splitNewTopicRequest(text).asked) return 'asked';

  const last = session[session.length - 1];
  const lastAt = Date.parse(last?.timestamp || '');
  if (Number.isFinite(lastAt) && now - lastAt > SESSION_IDLE_MS) return 'idle';

  // An answer to the agent's question belongs to that question.
  if (awaitingAnswer || asksSomething(last)) return null;

  const words = tokens(text);
  // "Yes", "why?", "the second": too short to be a topic of its own.
  if (words.length <= 2) return null;
  if (words.some(word => FOLLOW_UP_WORDS.has(word))) return null;
  if (FOLLOW_UP_START.test(nfc(text).trim())) return null;

  const mine = contentWords(text);
  // Nothing to compare (only common words): leave the session alone.
  if (!mine.length) return null;
  const before = session
    .slice(-SESSION_LOOKBACK)
    .flatMap(item => contentWords(item.content));
  if (!before.length) return null;
  const related = mine.some(word => before.some(old => sameWord(word, old)));
  return related ? null : 'topic';
};
