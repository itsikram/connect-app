/**
 * The short facts the AI agent needs about the user for one request.
 *
 * Everything here is sent with every message, so it is kept small: a long
 * prompt is slower and uses up the provider's per-minute token limit.
 *
 * Kept in step with the Connect web app: src/services/agentPromptContext.js.
 */

export const MAX_PROMPT_CONNECTS = 60;

export type PromptConnect = {
  id: string;
  name: string;
  username?: string;
  relationshipTypes?: string[];
  gender?: string;
};

type PromptPerson = { id?: string; userId?: string; name?: string };

export type AgentMemory = {
  activeUser?: PromptPerson;
  activeProfile?: PromptPerson;
  activeConversation?: PromptPerson;
  lastYoutubeUrl?: string;
  lastTask?: string;
  lastNote?: string;
  knownConnects?: PromptConnect[];
};

const clip = (value: unknown, limit: number) => {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
};

// Only these profile facts ever leave the device.
const PROFILE_FIELDS: Array<[string, string[]]> = [
  ['name', ['name', 'displayName', 'fullName']],
  ['username', ['username']],
  ['nickname', ['nickname']],
  ['bio', ['bio', 'shortBio']],
  ['gender', ['gender']],
  ['birthday', ['birthday', 'dateOfBirth', 'DOB', 'dob']],
  ['work', ['workPlaces', 'work', 'profession', 'occupation']],
  ['education', ['schools', 'education']],
  ['city', ['presentAddress', 'currentCity', 'city', 'address']],
  ['hometown', ['permanentAddress', 'hometown']],
  ['languages', ['languages']],
  ['interests', ['interests', 'hobbies']],
  ['website', ['website']],
];

const describeValue = (value: any, depth = 0): string => {
  if (value === null || value === undefined || typeof value === 'function')
    return '';
  if (Array.isArray(value)) {
    return clip(
      value
        .slice(0, 5)
        .map(item => describeValue(item, depth + 1))
        .filter(Boolean)
        .join('; '),
      160,
    );
  }
  if (typeof value === 'object') {
    if (depth > 1) return '';
    return clip(
      [
        'name',
        'title',
        'designation',
        'position',
        'degree',
        'city',
        'district',
        'country',
      ]
        .map(key =>
          typeof value[key] === 'object'
            ? ''
            : describeValue(value[key], depth + 1),
        )
        .filter(Boolean)
        .join(', '),
      120,
    );
  }
  return clip(value, 160);
};

const personName = (value: any) =>
  typeof value === 'string'
    ? clip(value, 60)
    : clip(
        [value?.firstName, value?.surname || value?.lastName]
          .filter(Boolean)
          .join(' '),
        60,
      );

export const describeProfileForPrompt = (profile: any) => {
  if (!profile || typeof profile !== 'object') return '';
  const sources = [profile, profile.user].filter(
    source => source && typeof source === 'object',
  );
  const lines: string[] = [];
  for (const [label, keys] of PROFILE_FIELDS) {
    for (const key of keys) {
      const source = sources.find(
        item => item[key] !== undefined && item[key] !== null,
      );
      let value = source ? describeValue(source[key]) : '';
      if (!value && label === 'name')
        value = personName(source?.[key]) || personName(profile.user);
      if (value) {
        lines.push(`${label}: ${value}`);
        break;
      }
    }
  }
  return lines.join('\n').slice(0, 1500);
};

/** One line per person: "id | name | @username | relations | gender". */
export const describeConnectsForPrompt = (connects: PromptConnect[] = []) =>
  (Array.isArray(connects) ? connects : [])
    .filter(connect => connect?.id && connect?.name)
    .slice(0, MAX_PROMPT_CONNECTS)
    .map(connect =>
      [
        connect.id,
        clip(connect.name, 60).replace(/\|/g, ' '),
        connect.username ? `@${clip(connect.username, 40)}` : '',
        Array.isArray(connect.relationshipTypes)
          ? connect.relationshipTypes.join(',')
          : '',
        connect.gender || '',
      ]
        .join(' | ')
        .replace(/(?: \| )+$/, ''),
    )
    .join('\n');

const describePerson = (person?: PromptPerson) =>
  person?.name
    ? `${clip(person.name, 60)}${
        person.id || person.userId ? ` (id ${person.id || person.userId})` : ''
      }`
    : '';

/** Who and what "him", "that video" and so on can refer to. */
export const describeMemoryForPrompt = (memory?: AgentMemory | null) => {
  if (!memory || typeof memory !== 'object') return '';
  const lines: string[] = [];
  const add = (label: string, value: string) => {
    if (value && !lines.some(line => line.endsWith(`: ${value}`))) {
      lines.push(`${label}: ${value}`);
    }
  };
  add(
    'last person',
    describePerson(memory.activeUser) || describePerson(memory.activeProfile),
  );
  add('open conversation', describePerson(memory.activeConversation));
  add('last YouTube link', clip(memory.lastYoutubeUrl, 120));
  add('last task', clip(memory.lastTask, 100));
  add('last note', clip(memory.lastNote, 100));
  return lines.join('\n');
};

const pad = (value: number) => String(value).padStart(2, '0');

export const describeNow = (now = new Date()) =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate(),
  )} (${now.toLocaleDateString('en-US', { weekday: 'long' })}) ${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}`;

/**
 * The changing part of the system prompt. It goes last, so the fixed part in
 * front of it can be reused from the provider's prompt cache.
 */
export const describeAgentContext = ({
  preferredLanguage = 'eng',
  profile = null,
  memory = null,
  connects = undefined,
  now = undefined,
}: {
  preferredLanguage?: string;
  profile?: unknown;
  memory?: AgentMemory | null;
  connects?: PromptConnect[];
  now?: Date;
} = {}) => {
  const sections = [
    [
      'KNOWN CONNECTS (id | name | @username | relationship | gender)',
      describeConnectsForPrompt(connects ?? memory?.knownConnects),
    ],
    ["THE USER'S OWN PROFILE", describeProfileForPrompt(profile)],
    ['ACTIVE CONTEXT', describeMemoryForPrompt(memory)],
  ]
    .filter(([, body]) => body)
    .map(([title, body]) => `${title}:\n${body}`);
  sections.push(
    `Preferred response language: ${
      preferredLanguage === 'bn' ? 'Bangla' : 'English'
    }. Use it when the message itself does not show another one.`,
    `TODAY: ${describeNow(now)}`,
  );
  return sections.join('\n\n');
};
