import { isAgentActionLeftOut } from '../config/playLeftOut';
import { navigate as navigateWithQueue } from '../lib/navigationService';
import { isHealthAction } from './agentHealth';
import type { ProfileChoice } from './agentPeople';
import { readPlanJson } from './agentPlanJson';
import { normalizeRelationshipTypes } from './agentRelations';
import { describeActionList } from './agentSystemPrompt';

export type AgentActionName =
  | 'NAVIGATE'
  | 'SEARCH_USERS'
  | 'VIEW_PROFILE'
  | 'OPEN_CHAT'
  | 'SEND_MESSAGE'
  | 'START_AUDIO_CALL'
  | 'START_VIDEO_CALL'
  | 'END_CALL'
  | 'SEARCH_VIDEO'
  | 'PLAY_VIDEO'
  | 'SEARCH_YOUTUBE'
  | 'DOWNLOAD_YOUTUBE'
  | 'FOLLOW_USER'
  | 'UNFOLLOW_USER'
  | 'BLOCK_USER'
  | 'UNBLOCK_USER'
  | 'OPEN_SETTINGS'
  | 'CHANGE_SETTING'
  | 'SET_RELATIONSHIP'
  | 'CREATE_TASK'
  | 'VIEW_TASKS'
  | 'UPDATE_TASK'
  | 'CREATE_AUTO_REPLY_RULE'
  | 'OPEN_LUDO'
  | 'INVITE_LUDO_PLAYER'
  | 'INVITE_CHESS_PLAYER'
  | 'INVITE_CARROM_PLAYER'
  | 'INVITE_POLICE_PLAYER'
  | 'INVITE_CALLBREAK_PLAYER'
  | 'INVITE_POOL_PLAYER'
  | 'REMIND_ME'
  | 'REMEMBER'
  | 'RECALL'
  | 'FORGET_MEMORY'
  | 'CREATE_NOTE'
  | 'CREATE_EVENT'
  | 'CREATE_HABIT'
  | 'CREATE_POST'
  | 'DELETE_TASK'
  | 'ADD_CONNECT'
  | 'REMOVE_CONNECT'
  | 'ACCEPT_CONNECT_REQUEST'
  | 'DECLINE_CONNECT_REQUEST'
  | 'QUERY_APP_DATA'
  | 'FITNESS_SUMMARY'
  | 'LOG_MEAL'
  | 'LOG_WEIGHT'
  | 'LOG_WATER'
  | 'LOG_STEPS'
  | 'LOG_SLEEP'
  | 'LOG_WORKOUT'
  | 'FITNESS_REMINDER'
  | 'ASK_FITNESS_COACH'
  | 'FOOD_RECOMMENDATIONS'
  | 'FITNESS_PROGRESS'
  | 'RECOVERY_SUMMARY'
  | 'RECOVERY_CHECKIN'
  | 'LOG_CRAVING'
  | 'LOG_LAPSE'
  | 'ASK_RECOVERY_COACH'
  | 'RECOVERY_SOS'
  | 'RECOVERY_HELP'
  | 'navigate_home'
  | 'navigate_connects'
  | 'navigate_videos'
  | 'navigate_message'
  | 'navigate_menu'
  | 'navigate_profile'
  | 'navigate_settings'
  | 'navigate_tasks'
  | 'navigate_camera'
  | 'navigate_gallery'
  | 'navigate_video_library'
  | 'navigate_downloads'
  | 'navigate_media_player'
  | 'navigate_facebook'
  | 'navigate_youtube'
  | 'navigate_vpn_browser'
  | 'navigate_cricbuzz'
  | 'navigate_maps'
  | 'navigate_contacts'
  | 'navigate_notes'
  | 'navigate_timer'
  | 'navigate_habits'
  | 'navigate_flashcards'
  | 'navigate_my_calendar'
  | 'navigate_fitness'
  | 'navigate_wallet'
  | 'navigate_subscriptions'
  | 'navigate_calendar'
  | 'navigate_drive'
  | 'navigate_mail'
  | 'navigate_photos'
  | 'navigate_fitness_meal'
  | 'navigate_fitness_weight'
  | 'navigate_fitness_workout'
  | 'navigate_fitness_reminders'
  | 'navigate_fitness_coach'
  | 'navigate_fitness_food'
  | 'navigate_fitness_progress'
  | 'navigate_emotion_detector'
  | 'navigate_heart_rate'
  | 'navigate_blood_pressure'
  | 'navigate_walkie_talkie'
  | 'navigate_recovery'
  | 'navigate_recovery_checkin'
  | 'navigate_recovery_coach'
  | 'navigate_recovery_plan'
  | 'navigate_recovery_progress'
  | 'navigate_recovery_settings'
  | 'start_ludo'
  | 'start_chess'
  | 'start_carrom'
  | 'start_chor_police'
  | 'start_call_break'
  | 'start_pool'
  | 'start_voice_input'
  | 'stop_voice_input'
  | 'speak_text'
  | 'stop_speaking'
  | 'logout'
  | 'clear_agent_chat';

export type AgentActionIntent = {
  action: AgentActionName;
  id?: string;
  type?: string;
  status?: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  parameters?: Record<string, unknown>;
  targetName?: string;
  targetRoute?: string;
  searchQuery?: string;
  messageText?: string;
  /** The user picked or confirmed parameters.userId themselves. */
  userConfirmed?: boolean;
};

export type ParsedAgentIntent = {
  type?: 'action' | 'question' | 'response' | 'mixed';
  message?: string;
  speak?: boolean;
  requires_confirmation?: boolean;
  reply?: string;
  actions?: AgentActionIntent[];
  ask?: { field?: string; question?: string };
};

export type ParseAgentIntentResult =
  | { ok: true; intent: ParsedAgentIntent }
  | { ok: false; error: string; unsupportedActions?: string[] };

export type AgentActionDefinition = {
  name: AgentActionName;
  label: string;
  sensitive?: boolean;
  /** Irreversible or high-impact: always confirmed, even in Auto mode. */
  destructive?: boolean;
  /** Parameter hint shown to the model in the action catalog prompt. */
  params?: string;
};

// Keep this list in sync with the routes and controls exposed by App.tsx/Menu.tsx.
// [name, label, sensitive?, destructive?, parameter hint for the model]
const ACTIONS: readonly [
  AgentActionName,
  string,
  boolean?,
  boolean?,
  string?,
][] = [
  ['NAVIGATE', 'Navigate', false, false, 'route (screen name), params?'],
  ['SEARCH_USERS', 'Find users', false, false, 'query'],
  [
    'VIEW_PROFILE',
    'View profile',
    false,
    false,
    'userName | userId ("me" = own profile)',
  ],
  ['OPEN_CHAT', 'Open chat', false, false, 'userName | userId'],
  ['SEND_MESSAGE', 'Send message', true, false, 'userName | userId, message'],
  ['START_AUDIO_CALL', 'Start audio call', true, false, 'userName | userId'],
  ['START_VIDEO_CALL', 'Start video call', true, false, 'userName | userId'],
  ['END_CALL', 'End call', true, false, 'userName | userId'],
  [
    'SEARCH_VIDEO',
    'Search videos',
    false,
    false,
    'query (plays the best match from Connect videos)',
  ],
  ['PLAY_VIDEO', 'Play video', false, false, 'videoId'],
  ['SEARCH_YOUTUBE', 'Search YouTube', false, false, 'query'],
  [
    'DOWNLOAD_YOUTUBE',
    'Download YouTube video',
    true,
    false,
    'query | url | videoId, audioOnly?, quality?',
  ],
  ['FOLLOW_USER', 'Follow user', true, false, 'userName | userId'],
  ['UNFOLLOW_USER', 'Unfollow user', true, false, 'userName | userId'],
  ['BLOCK_USER', 'Block user', true, true, 'userName | userId'],
  ['UNBLOCK_USER', 'Unblock user', true, false, 'userName | userId'],
  ['ADD_CONNECT', 'Send connect request', true, false, 'userName | userId'],
  ['REMOVE_CONNECT', 'Remove connect', true, true, 'userName | userId'],
  [
    'ACCEPT_CONNECT_REQUEST',
    'Accept connect request',
    true,
    false,
    'userName? (omit = newest request)',
  ],
  [
    'DECLINE_CONNECT_REQUEST',
    'Decline connect request',
    true,
    false,
    'userName? (omit = newest request)',
  ],
  ['OPEN_SETTINGS', 'Open settings'],
  // Settings and relationship tags are reversible, so they run immediately.
  [
    'CHANGE_SETTING',
    'Change setting',
    false,
    false,
    'setting (key from SETTINGS), value; or settings: {key: value}',
  ],
  [
    'SET_RELATIONSHIP',
    'Set connection relationship',
    false,
    false,
    'userName | userId, relationTypes (e.g. ["Parent"]), mode? set|add|remove',
  ],
  ['CREATE_TASK', 'Create task', true, false, 'text'],
  ['VIEW_TASKS', 'View tasks'],
  [
    'UPDATE_TASK',
    'Edit task',
    true,
    false,
    'taskQuery | taskId, text?, completed?',
  ],
  ['DELETE_TASK', 'Delete task', true, true, 'taskQuery | taskId'],
  ['CREATE_NOTE', 'Create note', true, false, 'content, title?'],
  // Personal AI: only offered to people who have it. They ask by themselves
  // where it is needed (see the adapter in AIAgentModal).
  [
    'REMEMBER',
    'Remember something',
    false,
    false,
    'text, topic?, replaces? (id of the memory it corrects)',
  ],
  [
    'REMIND_ME',
    'Set a reminder',
    false,
    false,
    'text, date (YYYY-MM-DD), time (HH:mm)',
  ],
  ['RECALL', 'Look up memories', false, false, 'query?'],
  ['FORGET_MEMORY', 'Forget a memory', false, false, 'memoryId | query'],
  [
    'CREATE_EVENT',
    'Add calendar event',
    true,
    false,
    'title, date (YYYY-MM-DD), time? (HH:mm)',
  ],
  ['CREATE_HABIT', 'Create habit', true, false, 'name'],
  [
    'CREATE_POST',
    'Publish post',
    true,
    false,
    'caption, publish? (false = open composer draft)',
  ],
  [
    'QUERY_APP_DATA',
    'Look up my data',
    false,
    false,
    'dataType: tasks|notes|notifications|connects|requests|events|habits|profile, query?',
  ],
  [
    'CREATE_AUTO_REPLY_RULE',
    'Set automatic reply',
    true,
    false,
    'triggerUserName, replyText',
  ],
  // Fitness
  ['FITNESS_SUMMARY', "Today's fitness summary"],
  [
    'LOG_MEAL',
    'Log meal',
    true,
    false,
    'name, mealType? breakfast|lunch|dinner|snack, calories, proteinG, carbsG, fatG, estimated?',
  ],
  ['LOG_WEIGHT', 'Log weight', true, false, 'weightKg | weightLb'],
  [
    'LOG_WATER',
    'Log water',
    true,
    false,
    'amountMl | glasses (1 glass = 250 ml)',
  ],
  ['LOG_STEPS', 'Log steps', true, false, 'steps'],
  ['LOG_SLEEP', 'Log sleep', true, false, 'hours'],
  [
    'LOG_WORKOUT',
    'Log workout',
    true,
    false,
    'name, type walking|running|cycling|strength|hiit|yoga|swimming|sports|cardio|other, durationMin, intensity? light|moderate|vigorous',
  ],
  [
    'FITNESS_REMINDER',
    'Set fitness reminder',
    true,
    false,
    'title, time (HH:mm), type? meal|water|workout|weight|custom',
  ],
  ['ASK_FITNESS_COACH', 'Ask fitness coach', false, false, 'question'],
  ['FOOD_RECOMMENDATIONS', 'Food suggestions'],
  ['FITNESS_PROGRESS', 'Fitness progress'],
  // Recovery (addiction recovery program)
  ['RECOVERY_SUMMARY', 'Recovery progress summary'],
  [
    'RECOVERY_CHECKIN',
    'Recovery check-in',
    true,
    false,
    'mood 1-5, craving 0-10, stress? 1-5, sleepHours?, triggers? [stress|boredom|loneliness|friends|tea_stall|after_meals|late_night|money|family_conflict|work_study|celebration|anger|sadness|cant_sleep|places|social_media], note?',
  ],
  [
    'LOG_CRAVING',
    'Log craving',
    true,
    false,
    'intensity 1-10, outcome resisted|used|unsure, trigger?',
  ],
  ['LOG_LAPSE', 'Record a slip'],
  [
    'ASK_RECOVERY_COACH',
    'Talk to recovery coach',
    false,
    false,
    'message, mode? coach|sos|lapse',
  ],
  ['RECOVERY_SOS', 'Recovery SOS (urge right now)'],
  ['RECOVERY_HELP', 'Crisis help & helplines'],
  ['OPEN_LUDO', 'Open Ludo'],
  [
    'INVITE_LUDO_PLAYER',
    'Invite Ludo player',
    true,
    false,
    'userName | userId',
  ],
  [
    'INVITE_CHESS_PLAYER',
    'Invite chess player',
    true,
    false,
    'userName | userId',
  ],
  [
    'INVITE_CARROM_PLAYER',
    'Invite carrom player',
    true,
    false,
    'userName | userId',
  ],
  ['INVITE_POLICE_PLAYER', 'Invite Chor Police player', true, false, 'userName | userId'],
  ['INVITE_CALLBREAK_PLAYER', 'Invite Call Break player', true, false, 'userName | userId'],
  ['INVITE_POOL_PLAYER', 'Invite 8 ball pool player', true, false, 'userName | userId'],
  ['navigate_home', 'Open Home'],
  ['navigate_connects', 'Open Connects'],
  ['navigate_videos', 'Open Videos'],
  ['navigate_message', 'Open Messages'],
  ['navigate_menu', 'Open Menu'],
  ['navigate_profile', 'Open profile'],
  ['navigate_settings', 'Open Settings'],
  ['navigate_tasks', 'Open Tasks'],
  ['navigate_notes', 'Open Notes'],
  ['navigate_timer', 'Open Focus Timer'],
  ['navigate_habits', 'Open Habits'],
  ['navigate_flashcards', 'Open Flashcards'],
  ['navigate_my_calendar', 'Open My Calendar (personal events)'],
  ['navigate_fitness', 'Open Fitness'],
  ['navigate_wallet', 'Open Wallet'],
  ['navigate_subscriptions', 'Open Subscriptions'],
  ['navigate_calendar', 'Open Calendar'],
  ['navigate_drive', 'Open Google Drive'],
  ['navigate_mail', 'Open Gmail'],
  ['navigate_photos', 'Open Google Photos'],
  ['navigate_fitness_meal', 'Open meal logging'],
  ['navigate_fitness_weight', 'Open weight tracking'],
  ['navigate_fitness_workout', 'Open workouts'],
  ['navigate_fitness_reminders', 'Open fitness reminders'],
  ['navigate_fitness_coach', 'Open fitness coach'],
  ['navigate_fitness_food', 'Open food suggestions'],
  ['navigate_fitness_progress', 'Open fitness progress'],
  ['navigate_emotion_detector', 'Open emotion detector'],
  ['navigate_heart_rate', 'Open heart rate'],
  ['navigate_blood_pressure', 'Open blood pressure'],
  ['navigate_walkie_talkie', 'Open Walkie-talkie'],
  ['navigate_recovery', 'Open Recovery'],
  ['navigate_recovery_checkin', 'Open recovery check-in'],
  ['navigate_recovery_coach', 'Open recovery coach'],
  ['navigate_recovery_plan', 'Open recovery plan'],
  ['navigate_recovery_progress', 'Open recovery progress'],
  ['navigate_recovery_settings', 'Open recovery settings'],
  ['navigate_camera', 'Open Camera'],
  ['navigate_gallery', 'Open Gallery'],
  ['navigate_video_library', 'Open Video Library'],
  ['navigate_downloads', 'Open Downloads'],
  ['navigate_media_player', 'Open Media Player'],
  ['navigate_facebook', 'Open Facebook'],
  ['navigate_youtube', 'Open YouTube'],
  ['navigate_vpn_browser', 'Open VPN Browser'],
  ['navigate_cricbuzz', 'Open Cricbuzz'],
  ['navigate_maps', 'Open Maps'],
  ['navigate_contacts', 'Open Contacts'],
  ['start_ludo', 'Start Ludo'],
  ['start_chess', 'Start Chess'],
  ['start_carrom', 'Start Carrom'],
  ['start_chor_police', 'Start Chor Police'],
  ['start_call_break', 'Start Call Break'],
  ['start_pool', 'Start 8 Ball Pool'],
  ['start_voice_input', 'Start voice input'],
  ['stop_voice_input', 'Stop voice input'],
  ['speak_text', 'Read text aloud', false, false, 'messageText'],
  ['stop_speaking', 'Stop speaking'],
  ['logout', 'Log out', true, true],
  ['clear_agent_chat', 'Clear agent chat', true, true],
];

export const AGENT_ACTION_CATALOG: readonly AgentActionDefinition[] =
  ACTIONS.filter(([name]) => !isAgentActionLeftOut(name)).map(
    ([name, label, sensitive, destructive, params]) => ({
      name,
      label,
      sensitive,
      destructive,
      params,
    }),
  );

export const getAgentActionLabel = (name: string) =>
  AGENT_ACTION_CATALOG.find(definition => definition.name === name)?.label ||
  name.replace(/_/g, ' ').toLowerCase();

const PROMPT_HIDDEN_ACTIONS = new Set<AgentActionName>([
  // Every page has its own navigate_ action, and the model never knows a
  // video id: a second way to ask for the same thing only causes mix-ups.
  'NAVIGATE',
  'OPEN_SETTINGS',
  'VIEW_TASKS',
  'OPEN_LUDO',
  'PLAY_VIDEO',
  'start_voice_input',
  'stop_voice_input',
  'stop_speaking',
]);

/**
 * Compact, model-facing description of every action the mobile app can run.
 * Injected into the system prompt so the model only plans real actions.
 */
export const PERSONAL_ACTIONS = new Set<string>([
  'REMIND_ME',
  'REMEMBER',
  'RECALL',
  'FORGET_MEMORY',
]);
export const describeAgentActionsForPrompt = ({ memory = false } = {}) =>
  describeActionList(
    AGENT_ACTION_CATALOG.filter(
      definition =>
        !PROMPT_HIDDEN_ACTIONS.has(definition.name) &&
        (memory || !PERSONAL_ACTIONS.has(definition.name)),
    ),
  );

const definitionByName = new Map(
  AGENT_ACTION_CATALOG.map(definition => [definition.name, definition]),
);
const ACTION_ALIASES: Record<string, AgentActionName> = {
  LUDU: 'OPEN_LUDO',
  OPEN_LUDU: 'OPEN_LUDO',
  START_LUDU: 'start_ludo',
  OPEN_LUDO_GAME: 'OPEN_LUDO',
  START_LUDO_GAME: 'start_ludo',
  INVITE_LUDU: 'INVITE_LUDO_PLAYER',
  INVITE_LUDU_PLAYER: 'INVITE_LUDO_PLAYER',
  CALL: 'START_AUDIO_CALL',
  AUDIO_CALL: 'START_AUDIO_CALL',
  START_AUDIO: 'START_AUDIO_CALL',
  START_CALL: 'START_AUDIO_CALL',
  MAKE_CALL: 'START_AUDIO_CALL',
  CALL_USER: 'START_AUDIO_CALL',
  VIDEO_CALL: 'START_VIDEO_CALL',
  START_VIDEO_CALLING: 'START_VIDEO_CALL',
  START_VIDEO: 'START_VIDEO_CALL',
  OPEN_PROFILE: 'VIEW_PROFILE',
  PROFILE: 'VIEW_PROFILE',
  OPEN_MESSAGES: 'navigate_message',
  FOLLOW: 'FOLLOW_USER',
  UNFOLLOW: 'UNFOLLOW_USER',
  BLOCK: 'BLOCK_USER',
  UNBLOCK: 'UNBLOCK_USER',
  ADD_TASK: 'CREATE_TASK',
  SAVE_MEMORY: 'REMEMBER',
  MEMORIZE: 'REMEMBER',
  RECALL_MEMORY: 'RECALL',
  FORGET: 'FORGET_MEMORY',
  DELETE_MEMORY: 'FORGET_MEMORY',
  CREATE_TODO: 'CREATE_TASK',
  LIST_TASKS: 'VIEW_TASKS',
  SHOW_TASKS: 'VIEW_TASKS',
  EDIT_TASK: 'UPDATE_TASK',
  COMPLETE_TASK: 'UPDATE_TASK',
  AUTO_REPLY: 'CREATE_AUTO_REPLY_RULE',
  SEARCH_YT: 'SEARCH_YOUTUBE',
  YOUTUBE_SEARCH: 'SEARCH_YOUTUBE',
  DOWNLOAD_YT: 'DOWNLOAD_YOUTUBE',
  YOUTUBE_DOWNLOAD: 'DOWNLOAD_YOUTUBE',
  INVITE_LUDO: 'INVITE_LUDO_PLAYER',
  INVITE_LUDO_FRIEND: 'INVITE_LUDO_PLAYER',
  INVITE_FRIEND_TO_LUDO: 'INVITE_LUDO_PLAYER',
  INVITE_CHESS: 'INVITE_CHESS_PLAYER',
  INVITE_CHESS_FRIEND: 'INVITE_CHESS_PLAYER',
  INVITE_FRIEND_TO_CHESS: 'INVITE_CHESS_PLAYER',
  INVITE_CARROM: 'INVITE_CARROM_PLAYER',
  INVITE_CARROM_FRIEND: 'INVITE_CARROM_PLAYER',
  INVITE_FRIEND_TO_CARROM: 'INVITE_CARROM_PLAYER',
  INVITE_POLICE: 'INVITE_POLICE_PLAYER',
  INVITE_POLICE_FRIEND: 'INVITE_POLICE_PLAYER',
  INVITE_FRIEND_TO_POLICE: 'INVITE_POLICE_PLAYER',
  INVITE_CALLBREAK: 'INVITE_CALLBREAK_PLAYER',
  INVITE_CALLBREAK_FRIEND: 'INVITE_CALLBREAK_PLAYER',
  INVITE_FRIEND_TO_CALLBREAK: 'INVITE_CALLBREAK_PLAYER',
  INVITE_POOL: 'INVITE_POOL_PLAYER',
  INVITE_POOL_FRIEND: 'INVITE_POOL_PLAYER',
  INVITE_FRIEND_TO_POOL: 'INVITE_POOL_PLAYER',
  ADD_NOTE: 'CREATE_NOTE',
  NEW_NOTE: 'CREATE_NOTE',
  WRITE_NOTE: 'CREATE_NOTE',
  ADD_EVENT: 'CREATE_EVENT',
  CREATE_CALENDAR_EVENT: 'CREATE_EVENT',
  ADD_HABIT: 'CREATE_HABIT',
  NEW_POST: 'CREATE_POST',
  WRITE_POST: 'CREATE_POST',
  PUBLISH_POST: 'CREATE_POST',
  SHARE_POST: 'CREATE_POST',
  REMOVE_TASK: 'DELETE_TASK',
  SEND_CONNECT_REQUEST: 'ADD_CONNECT',
  ADD_FRIEND: 'ADD_CONNECT',
  UNFRIEND: 'REMOVE_CONNECT',
  DISCONNECT: 'REMOVE_CONNECT',
  UPDATE_SETTING: 'CHANGE_SETTING',
  SET_SETTING: 'CHANGE_SETTING',
  TOGGLE_SETTING: 'CHANGE_SETTING',
  CHANGE_THEME: 'CHANGE_SETTING',
  UPDATE_RELATIONSHIP: 'SET_RELATIONSHIP',
  CHANGE_RELATIONSHIP: 'SET_RELATIONSHIP',
  SET_RELATION: 'SET_RELATIONSHIP',
  EDIT_CONNECTION: 'SET_RELATIONSHIP',
  UPDATE_CONNECTION: 'SET_RELATIONSHIP',
  ACCEPT_CONNECT: 'ACCEPT_CONNECT_REQUEST',
  ACCEPT_REQUEST: 'ACCEPT_CONNECT_REQUEST',
  DECLINE_CONNECT: 'DECLINE_CONNECT_REQUEST',
  DECLINE_REQUEST: 'DECLINE_CONNECT_REQUEST',
  QUERY_CONTENT: 'QUERY_APP_DATA',
  LOOKUP: 'QUERY_APP_DATA',
  GET_MY_DETAILS: 'QUERY_APP_DATA',
  OPEN_NOTES: 'navigate_notes',
  OPEN_FITNESS: 'navigate_fitness',
  OPEN_WALLET: 'navigate_wallet',
  OPEN_CALENDAR: 'navigate_calendar',
  OPEN_CHESS: 'start_chess',
  PLAY_CHESS: 'start_chess',
  OPEN_CARROM: 'start_carrom',
  PLAY_CARROM: 'start_carrom',
  OPEN_CHOR_POLICE: 'start_chor_police',
  PLAY_CHOR_POLICE: 'start_chor_police',
  OPEN_CALL_BREAK: 'start_call_break',
  PLAY_CALL_BREAK: 'start_call_break',
  OPEN_POOL: 'start_pool',
  PLAY_POOL: 'start_pool',
  PLAY_LUDO: 'start_ludo',
  // Names used by the server's older tool list and by other clients.
  FITNESS_DASHBOARD: 'FITNESS_SUMMARY',
  FITNESS_RECOMMENDATIONS: 'FOOD_RECOMMENDATIONS',
  LOG_FITNESS_MEAL: 'LOG_MEAL',
  LOG_FITNESS_WEIGHT: 'LOG_WEIGHT',
  CREATE_FITNESS_REMINDER: 'FITNESS_REMINDER',
  LOG_FOOD: 'LOG_MEAL',
  ADD_MEAL: 'LOG_MEAL',
  DRINK_WATER: 'LOG_WATER',
  ADD_WATER: 'LOG_WATER',
  ADD_WORKOUT: 'LOG_WORKOUT',
  LOG_EXERCISE: 'LOG_WORKOUT',
  LOG_RECOVERY: 'RECOVERY_CHECKIN',
  RECOVERY_SUPPORT: 'ASK_RECOVERY_COACH',
  RECOVERY_COACH: 'ASK_RECOVERY_COACH',
  SOS: 'RECOVERY_SOS',
  CRISIS_HELP: 'RECOVERY_HELP',
  LOG_SLIP: 'LOG_LAPSE',
};
const allowedActionKeys = new Set([
  'action',
  'targetName',
  'targetRoute',
  'searchQuery',
  'messageText',
  'taskId',
  'taskQuery',
  'taskText',
  'triggerUserName',
  'replyText',
  'id',
  'type',
  'status',
  'parameters',
]);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Text up to `maxLength`; anything that is not text or a number is dropped. */
const optionalText = (value: unknown, maxLength = 500): string | undefined => {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = String(value);
  return text ? text.slice(0, maxLength) : undefined;
};

/** true/false, also when the model wrote it as text ("false", "off"). */
const flag = (value: unknown): boolean | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'string')
    return !/^(false|no|off|0|না)$/i.test(value.trim());
  return Boolean(value);
};

const MAX_PLAN_ACTIONS = 8;

const actionKey = (value: string) =>
  value
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

const canonicalNames = new Map(
  AGENT_ACTION_CATALOG.map(definition => [
    actionKey(definition.name),
    definition.name,
  ]),
);

const toActionList = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  return isRecord(value) || typeof value === 'string' ? [value] : [];
};

const toParameters = (value: unknown): Record<string, unknown> => {
  if (isRecord(value)) return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * Reads the model's plan. Small format mistakes (prose around the JSON, null
 * or extra fields, a single action instead of a list) are repaired; action
 * names are strict, so only real actions ever run. A plan that was cut off
 * keeps at most its message, never its actions.
 */
export function parseAgentIntent(value: string): ParseAgentIntentResult {
  if (typeof value !== 'string' || !value.trim()) {
    return { ok: false, error: 'Intent is empty.' };
  }
  const { plan, incomplete } = readPlanJson(value);
  if (!plan) return { ok: false, error: 'Intent does not contain valid JSON.' };

  const intent: ParsedAgentIntent = {};
  if (['action', 'question', 'response', 'mixed'].includes(String(plan.type)))
    intent.type = plan.type as ParsedAgentIntent['type'];
  intent.message = optionalText(plan.message, 4000);
  intent.reply = optionalText(plan.reply, 4000) || intent.message;
  if (isRecord(plan.ask)) {
    intent.ask = {
      field: optionalText(plan.ask.field, 80),
      question: optionalText(plan.ask.question, 1000),
    };
  }

  const unsupportedActions: string[] = [];
  intent.actions = [];
  // {"action":"NAME","parameters":{…}} without a list around it.
  const rawActions =
    plan.actions === undefined && typeof plan.action === 'string'
      ? [{ action: plan.action, parameters: plan.parameters }]
      : toActionList(plan.actions);
  rawActions.slice(0, MAX_PLAN_ACTIONS).forEach(entry => {
    const rawAction = typeof entry === 'string' ? { action: entry } : entry;
    if (!isRecord(rawAction)) return;
    const requested = [rawAction.action, rawAction.type, rawAction.name].find(
      candidate => typeof candidate === 'string' && candidate.trim(),
    ) as string | undefined;
    if (!requested) return;
    const key = actionKey(requested);
    const name = canonicalNames.get(key) || ACTION_ALIASES[key];
    if (!name || isAgentActionLeftOut(name)) {
      unsupportedActions.push(requested);
      return;
    }
    // Fold loose top-level fields (e.g. "query", "userName") into
    // parameters so the executor can still use them. Nulls mean "not given".
    const parameters = Object.fromEntries(
      [
        ...Object.entries(rawAction).filter(
          ([field]) => !allowedActionKeys.has(field),
        ),
        ...Object.entries(toParameters(rawAction.parameters)),
      ].filter(
        ([, entryValue]) => entryValue !== undefined && entryValue !== null,
      ),
    );
    // A model sometimes plans the same thing twice.
    const signature = JSON.stringify([name, parameters]);
    if (
      intent.actions!.some(
        existing =>
          JSON.stringify([existing.action, existing.parameters || {}]) ===
          signature,
      )
    )
      return;
    intent.actions!.push({
      id: optionalText(rawAction.id, 120),
      action: name,
      status: 'pending',
      parameters: Object.keys(parameters).length ? parameters : undefined,
      targetName: optionalText(rawAction.targetName, 160),
      targetRoute: optionalText(rawAction.targetRoute, 160),
      searchQuery: optionalText(rawAction.searchQuery, 500),
      messageText: optionalText(rawAction.messageText, 2000),
    });
  });

  if (!intent.reply && !intent.ask?.question && !intent.actions.length) {
    if (unsupportedActions.length)
      return {
        ok: false,
        error: 'Intent requested an unsupported action.',
        unsupportedActions,
      };
    return {
      ok: false,
      error: incomplete
        ? 'Intent was cut off.'
        : 'Intent must contain reply, ask, or actions',
    };
  }
  return { ok: true, intent };
}

export type MobileAgentActionAdapter = {
  /** `sure: false` means the name only resembles the one that was asked for. */
  resolveUser?: (
    query: string,
    options?: { includeStrangers?: boolean },
  ) => Promise<{
    id: string;
    name?: string;
    profilePic?: string;
    sure?: boolean;
  } | null>;
  /** Whether an id given by the model belongs to the name it gave. */
  isSameUser?: (userId: string, userName: string) => boolean;
  /** Opens the conversation with someone. */
  openChat?: (
    userId: string,
    userName?: string,
    profilePic?: string,
  ) => void | Promise<void>;
  navigate?: (
    route: string,
    params?: Record<string, unknown>,
  ) => void | Promise<void>;
  startLudo?: () => void | Promise<void>;
  inviteLudoPlayer?: (
    userId: string,
    userName?: string,
  ) => void | Promise<void>;
  startChess?: () => void | Promise<void>;
  inviteChessPlayer?: (
    userId: string,
    userName?: string,
  ) => void | Promise<void>;
  startCarrom?: () => void | Promise<void>;
  inviteCarromPlayer?: (
    userId: string,
    userName?: string,
  ) => void | Promise<void>;
  startPolice?: () => void | Promise<void>;
  invitePolicePlayer?: (
    userId: string,
    userName?: string,
  ) => void | Promise<void>;
  startCallBreak?: () => void | Promise<void>;
  inviteCallBreakPlayer?: (
    userId: string,
    userName?: string,
  ) => void | Promise<void>;
  startPool?: () => void | Promise<void>;
  invitePoolPlayer?: (
    userId: string,
    userName?: string,
  ) => void | Promise<void>;
  startVoiceInput?: () => void | Promise<void>;
  stopVoiceInput?: () => void | Promise<void>;
  speakText?: (text: string) => void | Promise<void>;
  stopSpeaking?: () => void | Promise<void>;
  /** The Personal AI's memory; each answers with what to tell the person. */
  remember?: (memory: {
    text: string;
    topic: string;
    replaces: string;
  }) => Promise<string>;
  remindMe?: (reminder: {
    text: string;
    date: string;
    time: string;
  }) => Promise<string>;
  recall?: (query: string) => Promise<string>;
  forgetMemory?: (memory: { id: string; query: string }) => Promise<string>;
  logout?: () => void | Promise<void>;
  clearAgentChat?: () => void | Promise<void>;
  startAudioCall?: (
    userId: string,
    channelName: string,
    userName?: string,
    profilePic?: string,
  ) => void | Promise<void>;
  startVideoCall?: (
    userId: string,
    channelName: string,
    userName?: string,
    profilePic?: string,
  ) => void | Promise<void>;
  endCall?: (userId: string, channelName?: string) => void | Promise<void>;
  /** Applies the setting at once; returns a short confirmation to show. */
  changeSetting?: (
    setting: string,
    value: unknown,
  ) => string | void | Promise<string | void>;
  /** Saves a connection's relationship tags; returns the tags now set. */
  setRelationship?: (
    userId: string,
    relationTypes: unknown,
    mode: 'set' | 'add' | 'remove',
  ) => string[] | Promise<string[]>;
  playVideo?: (videoId: string) => void | Promise<void>;
  searchVideo?: (query: string) => void | Promise<void>;
  searchYoutube?: (query: string) => void | Promise<void>;
  downloadYoutube?: (options: {
    query?: string;
    url?: string;
    videoId?: string;
    title?: string;
    thumbnail?: string;
    quality?: number;
    audioOnly?: boolean;
  }) => void | Promise<void>;
  followUser?: (userId: string) => void | Promise<void>;
  unfollowUser?: (userId: string) => void | Promise<void>;
  blockUser?: (userId: string) => void | Promise<void>;
  unblockUser?: (userId: string) => void | Promise<void>;
  sendMessage?: (userId: string, message: string) => void | Promise<void>;
  createTask?: (text: string) => void | Promise<void>;
  updateTask?: (
    taskId: string,
    values: { text?: string; completed?: boolean },
  ) => void | Promise<void>;
  resolveTask?: (query: string) => Promise<{ id: string } | null>;
  createAutoReplyRule?: (
    triggerUserName: string,
    replyText: string,
    userId?: string,
  ) => void | Promise<void>;
  deleteTask?: (taskId: string) => void | Promise<void>;
  createNote?: (content: string, title?: string) => void | Promise<void>;
  createEvent?: (event: {
    title: string;
    date: string;
    time?: string;
  }) => void | Promise<void>;
  createHabit?: (name: string) => void | Promise<void>;
  /** Returns true when the post was published, false when a draft was opened. */
  createPost?: (
    caption: string,
    publish: boolean,
  ) => boolean | Promise<boolean>;
  sendConnectRequest?: (userId: string) => void | Promise<void>;
  removeConnect?: (userId: string) => void | Promise<void>;
  /** Resolves the request by name (or newest) and returns the requester name. */
  respondConnectRequest?: (
    accept: boolean,
    userName?: string,
  ) => string | Promise<string>;
  /** Returns a short, human-readable summary of the requested data. */
  queryAppData?: (dataType: string, query?: string) => string | Promise<string>;
  /** Runs a fitness / recovery action and returns the reply to show. */
  runHealthAction?: (
    action: string,
    parameters: Record<string, unknown>,
  ) => string | Promise<string>;
};

export type AgentActionResult = {
  action: string;
  label?: string;
  ok: boolean;
  message: string;
  cancelled?: boolean;
};

export type AgentActionExecutionOptions = {
  /** Asks first, also in auto mode (see isAskedFor in assistant/assistantRules). */
  mustConfirm?: (action: AgentActionIntent) => boolean;
  confirm?: (
    definition: AgentActionDefinition,
    action: AgentActionIntent,
  ) => Promise<boolean>;
  /** Skips confirmation for sensitive actions. Destructive ones still confirm. */
  skipConfirmation?: boolean;
  onActionStart?: (action: AgentActionIntent, index: number) => void;
  onResolvedUser?: (
    user: { id: string; name?: string; profilePic?: string },
    action?: AgentActionIntent,
  ) => void;
  /**
   * Several people fit, or the name only resembles someone: ask the user.
   * The plan stops here; `rest` is what was still to do after this action.
   */
  onAmbiguousUser?: (
    action: AgentActionIntent,
    choices: ProfileChoice[],
    rest: AgentActionIntent[],
  ) => void;
  /**
   * Checked before each action (and after a confirmation): false once the
   * user closed or interrupted the agent, so the rest of the plan is skipped
   * instead of acting in the background.
   */
  shouldContinue?: () => boolean;
};

export function createMobileAgentActionAdapter(
  overrides: MobileAgentActionAdapter = {},
): MobileAgentActionAdapter {
  return {
    navigate: (route, params) => navigateWithQueue(route, params),
    ...overrides,
  };
}

const navigationTargets: Partial<
  Record<AgentActionName, [string, Record<string, unknown>?]>
> = {
  navigate_home: ['Home'],
  navigate_connects: ['Connects'],
  navigate_videos: ['Videos'],
  // Explicitly target MessageList so the Message tab remains intact.
  navigate_message: ['Message', { screen: 'MessageList' }],
  navigate_menu: ['Menu'],
  navigate_profile: ['Menu', { screen: 'MyProfile' }],
  navigate_settings: ['Menu', { screen: 'Settings' }],
  navigate_tasks: ['Menu', { screen: 'Tasks' }],
  navigate_camera: ['Home', { screen: 'Camera' }],
  navigate_gallery: ['Home', { screen: 'Gallery' }],
  navigate_video_library: ['Menu', { screen: 'VideoLibrary' }],
  navigate_downloads: ['Menu', { screen: 'Downloads' }],
  navigate_media_player: ['Menu', { screen: 'MediaPlayer' }],
  navigate_facebook: ['Menu', { screen: 'Facebook' }],
  navigate_youtube: ['Menu', { screen: 'YouTube' }],
  navigate_vpn_browser: ['Menu', { screen: 'VpnBrowser' }],
  navigate_cricbuzz: ['Menu', { screen: 'Cricbuzz' }],
  navigate_maps: ['Menu', { screen: 'GoogleMaps' }],
  navigate_contacts: ['Menu', { screen: 'GoogleContacts' }],
  navigate_notes: ['Menu', { screen: 'Notes' }],
  navigate_timer: ['Menu', { screen: 'FocusTimer' }],
  navigate_habits: ['Menu', { screen: 'Habits' }],
  navigate_flashcards: ['Menu', { screen: 'Flashcards' }],
  navigate_my_calendar: ['Menu', { screen: 'MyCalendar' }],
  navigate_fitness: ['Menu', { screen: 'FitnessDashboard' }],
  navigate_wallet: ['Menu', { screen: 'Wallet' }],
  navigate_subscriptions: ['Menu', { screen: 'Subscriptions' }],
  navigate_calendar: ['Menu', { screen: 'GoogleCalendar' }],
  navigate_drive: ['Menu', { screen: 'GoogleDrive' }],
  navigate_mail: ['Menu', { screen: 'GoogleMail' }],
  navigate_photos: ['Menu', { screen: 'GooglePhotos' }],
  navigate_fitness_meal: ['Menu', { screen: 'FitnessMeal' }],
  navigate_fitness_weight: ['Menu', { screen: 'FitnessWeight' }],
  navigate_fitness_workout: ['Menu', { screen: 'FitnessWorkout' }],
  navigate_fitness_reminders: ['Menu', { screen: 'FitnessReminders' }],
  navigate_fitness_coach: ['Menu', { screen: 'FitnessCoach' }],
  navigate_fitness_food: ['Menu', { screen: 'FitnessRecommendations' }],
  navigate_fitness_progress: ['Menu', { screen: 'FitnessProgress' }],
  navigate_emotion_detector: ['Menu', { screen: 'EmotionDetector' }],
  navigate_heart_rate: ['Menu', { screen: 'HeartRate' }],
  navigate_blood_pressure: ['Menu', { screen: 'BloodPressure' }],
  navigate_walkie_talkie: ['Menu', { screen: 'WalkieTalkie' }],
  navigate_recovery: ['Menu', { screen: 'RecoveryHome' }],
  navigate_recovery_checkin: ['Menu', { screen: 'RecoveryCheckIn' }],
  navigate_recovery_coach: ['Menu', { screen: 'RecoveryCoach' }],
  navigate_recovery_plan: ['Menu', { screen: 'RecoveryPlan' }],
  navigate_recovery_progress: ['Menu', { screen: 'RecoveryProgress' }],
  navigate_recovery_settings: ['Menu', { screen: 'RecoverySettings' }],
};

const PAGE_ALIASES: Record<string, AgentActionName> = {
  feed: 'navigate_home',
  newsfeed: 'navigate_home',
  friends: 'navigate_connects',
  connections: 'navigate_connects',
  watch: 'navigate_videos',
  messages: 'navigate_message',
  inbox: 'navigate_message',
  chats: 'navigate_message',
  myprofile: 'navigate_profile',
  task: 'navigate_tasks',
  todo: 'navigate_tasks',
  note: 'navigate_notes',
  focustimer: 'navigate_timer',
  habit: 'navigate_habits',
  fitnessdashboard: 'navigate_fitness',
  health: 'navigate_fitness',
  googlecalendar: 'navigate_calendar',
  googledrive: 'navigate_drive',
  googlemail: 'navigate_mail',
  gmail: 'navigate_mail',
  email: 'navigate_mail',
  googlephotos: 'navigate_photos',
  googlemaps: 'navigate_maps',
  googlecontacts: 'navigate_contacts',
  recoveryhome: 'navigate_recovery',
  browser: 'navigate_vpn_browser',
  walkie: 'navigate_walkie_talkie',
  bp: 'navigate_blood_pressure',
  ludo: 'start_ludo',
  ludogame: 'start_ludo',
  chess: 'start_chess',
  carrom: 'start_carrom',
  carromgame: 'start_carrom',
  chorpolice: 'start_chor_police',
  chorpolicegame: 'start_chor_police',
  callbreak: 'start_call_break',
  callbreakgame: 'start_call_break',
  pool: 'start_pool',
  poolgame: 'start_pool',
};

/**
 * The page a free-form NAVIGATE route means ("notes", "/settings",
 * "FitnessMeal"), or null when the app has no such page.
 */
export const resolveAgentPage = (route: string): AgentActionName | null => {
  const key = String(route || '')
    .toLowerCase()
    .replace(/(page|screen|tab)$/, '')
    .replace(/[^a-z0-9]/g, '');
  if (!key) return null;
  const alias = PAGE_ALIASES[key];
  if (alias) return isAgentActionLeftOut(alias) ? null : alias;
  // Without Google Calendar, "calendar" means Connect's own.
  if (key === 'calendar' && isAgentActionLeftOut('navigate_calendar'))
    return 'navigate_my_calendar';
  for (const [name, target] of Object.entries(navigationTargets)) {
    if (isAgentActionLeftOut(name)) continue;
    const screen = String(target?.[1]?.screen || target?.[0] || '');
    if (
      name.slice('navigate_'.length).replace(/_/g, '') === key ||
      screen.toLowerCase() === key
    )
      return name as AgentActionName;
  }
  return null;
};

/** The one task a description means, or null when none or several fit. */
export const matchAgentTask = <
  T extends { text?: unknown; completed?: unknown },
>(
  tasks: T[],
  query: string,
): T | null => {
  const plain = (value: unknown) =>
    String(value || '')
      .normalize('NFC')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
      .trim();
  const needle = plain(query);
  if (!needle) return null;
  const words = needle.split(' ');
  const tests: Array<(text: string) => boolean> = [
    text => text === needle,
    text => text.includes(needle),
    text => words.every(word => text.split(' ').includes(word)),
  ];
  for (const test of tests) {
    const matches = tasks.filter(task => test(plain(task.text)));
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
      // The same wording as a task that is already done: mean the open one.
      const open = matches.filter(task => !task.completed);
      return open.length === 1 ? open[0] : null;
    }
  }
  return null;
};

// These never run for someone whose name only resembles the spoken one.
const CONTACT_ACTIONS = new Set<AgentActionName>([
  'SEND_MESSAGE',
  'START_AUDIO_CALL',
  'START_VIDEO_CALL',
  'INVITE_LUDO_PLAYER',
  'INVITE_CHESS_PLAYER',
  'INVITE_CARROM_PLAYER',
  'INVITE_POLICE_PLAYER',
  'INVITE_CALLBREAK_PLAYER',
  'INVITE_POOL_PLAYER',
  'FOLLOW_USER',
  'UNFOLLOW_USER',
  'BLOCK_USER',
  'UNBLOCK_USER',
  'ADD_CONNECT',
  'REMOVE_CONNECT',
  'SET_RELATIONSHIP',
  'CREATE_AUTO_REPLY_RULE',
]);
// These need a person.
const USER_ACTIONS = new Set<AgentActionName>([
  ...CONTACT_ACTIONS,
  'VIEW_PROFILE',
  'OPEN_CHAT',
  'END_CALL',
]);
// The person is often not a connect yet.
const STRANGER_ACTIONS = new Set<AgentActionName>([
  'ADD_CONNECT',
  'FOLLOW_USER',
  'SEARCH_USERS',
]);

const pickText = (...values: unknown[]) => {
  for (const value of values) {
    const text =
      value === undefined || value === null ? '' : String(value).trim();
    if (text) return text;
  }
  return '';
};

const clip = (value: string, max = 60) =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value;

const getActionSuccessMessage = (
  action: AgentActionIntent,
  definition: AgentActionDefinition,
  resolvedUserName: string,
  parameters: Record<string, unknown>,
) => {
  const target = resolvedUserName || action.targetName || '';
  switch (action.action) {
    case 'OPEN_LUDO':
    case 'start_ludo':
      return 'Ludo is open and ready to play.';
    case 'INVITE_LUDO_PLAYER':
      return target
        ? `Ludo invitation sent to ${target}.`
        : 'Ludo invitation sent.';
    case 'INVITE_CHESS_PLAYER':
      return target
        ? `Chess invitation sent to ${target}.`
        : 'Chess invitation sent.';
    case 'INVITE_POLICE_PLAYER':
      return target ? `Chor Police invitation sent to ${target}.` : 'Chor Police invitation sent.';
    case 'INVITE_CALLBREAK_PLAYER':
      return target ? `Call Break invitation sent to ${target}.` : 'Call Break invitation sent.';
    case 'INVITE_POOL_PLAYER':
      return target ? `Pool invitation sent to ${target}.` : 'Pool invitation sent.';
    case 'INVITE_CARROM_PLAYER':
      return target
        ? `Carrom invitation sent to ${target}.`
        : 'Carrom invitation sent.';
    case 'SEND_MESSAGE':
      return target
        ? `Message sent to ${target}: "${String(
            parameters.message || action.messageText || '',
          )}"`
        : 'Message sent.';
    case 'FOLLOW_USER':
      return target ? `You are now following ${target}.` : 'User followed.';
    case 'UNFOLLOW_USER':
      return target ? `You stopped following ${target}.` : 'User unfollowed.';
    case 'BLOCK_USER':
      return target ? `${target} was blocked.` : 'User blocked.';
    case 'UNBLOCK_USER':
      return target ? `${target} was unblocked.` : 'User unblocked.';
    case 'VIEW_PROFILE':
      return target ? `${target}'s profile is open.` : 'Profile is open.';
    case 'OPEN_CHAT':
      return target ? `Chat with ${target} is open.` : 'Chat is open.';
    case 'CREATE_TASK':
      return `Task created: ${String(
        parameters.text || parameters.taskText || action.messageText || '',
      )}`;
    case 'UPDATE_TASK':
      return 'Task updated.';
    case 'SEARCH_USERS':
      return target ? `Found ${target}.` : 'User search completed.';
    case 'SEARCH_VIDEO':
    case 'SEARCH_YOUTUBE':
      return `Search completed for "${String(
        parameters.query || action.searchQuery || '',
      )}".`;
    case 'PLAY_VIDEO':
      return 'Video playback started.';
    case 'DOWNLOAD_YOUTUBE':
      return 'YouTube download started.';
    case 'CHANGE_SETTING':
      return `Setting "${String(
        parameters.setting || parameters.name || '',
      )}" was updated.`;
    case 'DELETE_TASK':
      return 'Task deleted.';
    case 'CREATE_NOTE':
      return `Note saved: "${clip(
        pickText(
          parameters.title,
          parameters.content,
          parameters.text,
          action.messageText,
        ),
      )}"`;
    case 'CREATE_EVENT':
      return `Event added: "${clip(
        pickText(parameters.title, action.messageText),
      )}" on ${pickText(parameters.date)}${
        parameters.time ? ` at ${String(parameters.time)}` : ''
      }.`;
    case 'CREATE_HABIT':
      return `Habit created: "${clip(
        pickText(parameters.name, action.messageText),
      )}"`;
    case 'ADD_CONNECT':
      return target
        ? `Connect request sent to ${target}.`
        : 'Connect request sent.';
    case 'REMOVE_CONNECT':
      return target
        ? `${target} was removed from your connects.`
        : 'Connect removed.';
    default:
      return `${definition.label} completed.`;
  }
};

export async function executeAgentActions(
  actions: AgentActionIntent[] | undefined,
  adapter: MobileAgentActionAdapter,
  options: AgentActionExecutionOptions = {},
): Promise<AgentActionResult[]> {
  if (!actions?.length) return [];
  const results: AgentActionResult[] = [];

  const interrupted = () => options.shouldContinue?.() === false;
  const skip = (
    action: AgentActionIntent,
    definition?: AgentActionDefinition,
  ) =>
    results.push({
      action: action.action,
      label: definition?.label,
      ok: false,
      cancelled: true,
      message: `${
        definition?.label || getAgentActionLabel(action.action)
      } cancelled.`,
    });

  const confirmsPerson = (action: AgentActionIntent) =>
    USER_ACTIONS.has(action.action);

  for (const [index, action] of actions.entries()) {
    const definition = definitionByName.get(action.action);
    if (interrupted()) {
      skip(action, definition);
      continue;
    }
    if (!definition) {
      results.push({
        action: action.action,
        ok: false,
        message: 'This action is not supported.',
      });
      continue;
    }
    const needsConfirmation =
      definition.destructive ||
      options.mustConfirm?.(action) ||
      (definition.sensitive && !options.skipConfirmation);
    // Destructive actions are confirmed further down, once it is known who
    // they are about.
    if (needsConfirmation && !confirmsPerson(action)) {
      const confirmed = options.confirm
        ? await options.confirm(definition, action)
        : false;
      if (!confirmed || interrupted()) {
        skip(action, definition);
        continue;
      }
    }
    options.onActionStart?.(action, index);

    try {
      const parameters = action.parameters || {};
      const requestedName = String(
        parameters.userName || action.targetName || '',
      )
        .trim()
        .toLowerCase();
      if (
        action.action === 'VIEW_PROFILE' &&
        [
          'me',
          'my profile',
          'myself',
          'নিজের প্রোফাইল',
          'আমার প্রোফাইল',
        ].includes(requestedName)
      ) {
        if (!adapter.navigate) throw new Error('Navigation is unavailable.');
        await adapter.navigate('Menu', { screen: 'MyProfile' });
        results.push({
          action: action.action,
          label: definition.label,
          ok: true,
          message: 'Your profile is open.',
        });
        continue;
      }
      // Actions that report their own outcome text.
      let customMessage = '';
      let pageAction = action.action;
      if (action.action === 'OPEN_SETTINGS') pageAction = 'navigate_settings';
      if (action.action === 'NAVIGATE') {
        const route = pickText(
          parameters.route,
          parameters.page,
          action.targetRoute,
        );
        const page = resolveAgentPage(route);
        if (!page)
          throw new Error(
            route
              ? `I couldn't find a page called "${route}".`
              : 'Tell me which page to open.',
          );
        pageAction = page;
      }
      const target = navigationTargets[pageAction];
      const requiresUser = USER_ACTIONS.has(action.action);
      let resolvedUserId = String(
        parameters.userId || parameters.profileId || '',
      );
      let resolvedUserName = pickText(
        parameters.userName,
        parameters.triggerUserName,
        action.targetName,
      );
      // An id the model mixed up must never reach the wrong person.
      if (
        resolvedUserId &&
        !action.userConfirmed &&
        adapter.isSameUser &&
        !adapter.isSameUser(resolvedUserId, resolvedUserName)
      )
        resolvedUserId = '';
      let resolvedProfilePic =
        String(
          parameters.profilePic ||
            parameters.profilePicture ||
            parameters.avatar ||
            '',
        ).trim() || undefined;
      if (
        requiresUser &&
        !resolvedUserId &&
        resolvedUserName &&
        adapter.resolveUser
      ) {
        const spokenName = resolvedUserName;
        const resolved = STRANGER_ACTIONS.has(action.action)
          ? await adapter.resolveUser(spokenName, { includeStrangers: true })
          : await adapter.resolveUser(spokenName);
        resolvedUserId = resolved?.id || '';
        resolvedUserName = resolved?.name || spokenName;
        resolvedProfilePic = resolved?.profilePic;
        if (
          resolved?.id &&
          resolved.sure === false &&
          CONTACT_ACTIONS.has(action.action)
        ) {
          throw Object.assign(
            new Error(
              `I couldn't find "${spokenName}". Did you mean ${resolvedUserName}?`,
            ),
            {
              profileChoices: [
                {
                  id: resolved.id,
                  name: resolvedUserName,
                  profilePic: resolved.profilePic,
                },
              ],
            },
          );
        }
      }
      if (requiresUser && !resolvedUserId)
        throw new Error(
          resolvedUserName
            ? `I couldn't find "${resolvedUserName}".`
            : 'Tell me who you mean.',
        );
      if (requiresUser) {
        if (interrupted()) {
          skip(action, definition);
          continue;
        }
        if (needsConfirmation) {
          const confirmed = options.confirm
            ? await options.confirm(definition, {
                ...action,
                targetName: resolvedUserName || action.targetName,
                parameters: {
                  ...parameters,
                  userId: resolvedUserId,
                  ...(resolvedUserName ? { userName: resolvedUserName } : {}),
                },
              })
            : false;
          if (!confirmed || interrupted()) {
            skip(action, definition);
            continue;
          }
        }
        options.onResolvedUser?.(
          {
            id: resolvedUserId,
            name: resolvedUserName || undefined,
            profilePic: resolvedProfilePic,
          },
          action,
        );
      }
      if (action.action === 'OPEN_LUDO') {
        if (!adapter.startLudo)
          throw new Error('Ludo is unavailable on this device.');
        await adapter.startLudo();
      } else if (action.action === 'INVITE_LUDO_PLAYER') {
        if (!adapter.inviteLudoPlayer)
          throw new Error('Ludo invitations are unavailable.');
        await adapter.inviteLudoPlayer(resolvedUserId, resolvedUserName);
      } else if (action.action === 'INVITE_CHESS_PLAYER') {
        if (!adapter.inviteChessPlayer)
          throw new Error('Chess invitations are unavailable.');
        await adapter.inviteChessPlayer(resolvedUserId, resolvedUserName);
      } else if (action.action === 'INVITE_CARROM_PLAYER') {
        if (!adapter.inviteCarromPlayer)
          throw new Error('Carrom invitations are unavailable.');
        await adapter.inviteCarromPlayer(resolvedUserId, resolvedUserName);
      } else if (action.action === 'INVITE_POLICE_PLAYER') {
        if (!adapter.invitePolicePlayer)
          throw new Error('Chor Police invitations are unavailable.');
        await adapter.invitePolicePlayer(resolvedUserId, resolvedUserName);
      } else if (action.action === 'INVITE_CALLBREAK_PLAYER') {
        if (!adapter.inviteCallBreakPlayer)
          throw new Error('Call Break invitations are unavailable.');
        await adapter.inviteCallBreakPlayer(resolvedUserId, resolvedUserName);
      } else if (action.action === 'INVITE_POOL_PLAYER') {
        if (!adapter.invitePoolPlayer)
          throw new Error('Pool invitations are unavailable.');
        await adapter.invitePoolPlayer(resolvedUserId, resolvedUserName);
      } else if (action.action === 'END_CALL') {
        if (!adapter.endCall) throw new Error('Call controls are unavailable.');
        await adapter.endCall(
          resolvedUserId,
          String(parameters.channelName || '') || undefined,
        );
      } else if (action.action === 'CHANGE_SETTING') {
        if (!adapter.changeSetting)
          throw new Error('Settings controls are unavailable.');
        // One action may carry several settings: {"settings": {"key": value}}.
        const batch = isRecord(parameters.settings)
          ? Object.entries(parameters.settings)
          : [
              [
                String(
                  parameters.setting || parameters.name || parameters.key || '',
                ).trim(),
                parameters.value ?? parameters.enabled ?? parameters.state,
              ] as [string, unknown],
            ];
        if (!batch.length || !batch[0][0])
          throw new Error('Tell me which setting to change.');
        const messages: string[] = [];
        const failures: string[] = [];
        for (const [setting, value] of batch) {
          try {
            const message = await adapter.changeSetting(setting, value);
            if (message) messages.push(message);
          } catch (error) {
            failures.push(
              error instanceof Error ? error.message : String(error),
            );
          }
        }
        if (!messages.length && failures.length) throw new Error(failures[0]);
        customMessage = [...messages, ...failures].join(' ');
      } else if (action.action === 'SET_RELATIONSHIP') {
        if (!adapter.setRelationship)
          throw new Error('Relationship controls are unavailable.');
        const rawMode = String(parameters.mode || '')
          .trim()
          .toLowerCase();
        const mode =
          rawMode === 'add' || rawMode === 'remove' ? rawMode : 'set';
        const requested =
          parameters.relationTypes ??
          parameters.relationshipTypes ??
          parameters.relationship ??
          parameters.relation ??
          parameters.types;
        // Only an explicit empty list clears the tags; a plan that forgot to
        // say which relationship must not wipe the ones already set.
        const clears =
          Array.isArray(requested) && !requested.length && rawMode === 'set';
        if (!clears && !normalizeRelationshipTypes(requested).length)
          throw new Error(
            'Tell me which relationship to use, for example Friend or Parent.',
          );
        const saved = await adapter.setRelationship(
          resolvedUserId,
          requested,
          mode,
        );
        const who = resolvedUserName || 'This connection';
        customMessage = saved.length
          ? `${who} is now saved as: ${saved.join(', ')}.`
          : `Cleared the relationship for ${who}.`;
      } else if (
        action.action === 'START_AUDIO_CALL' ||
        action.action === 'START_VIDEO_CALL'
      ) {
        const userId = resolvedUserId;
        let resolvedName = resolvedUserName;
        // The id is settled. Only borrow the name/photo for the call screen
        // when the name lookup points at that same person; a spoken "Mom"
        // must never pull in some other user's name and picture.
        if (resolvedName && adapter.resolveUser && !resolvedProfilePic) {
          try {
            const resolved = await adapter.resolveUser(resolvedName);
            if (resolved?.id === userId) {
              resolvedName = resolved.name || resolvedName;
              resolvedProfilePic = resolved.profilePic;
            }
          } catch {
            // Keep the id; the call screen looks the person up by id.
          }
        }
        const channelName = String(parameters.channelName || userId);
        const userName = resolvedName;
        if (action.action === 'START_AUDIO_CALL') {
          if (!adapter.startAudioCall)
            throw new Error('Audio calling is unavailable.');
          await adapter.startAudioCall(
            userId,
            channelName,
            userName,
            resolvedProfilePic,
          );
        } else {
          if (!adapter.startVideoCall)
            throw new Error('Video calling is unavailable.');
          await adapter.startVideoCall(
            userId,
            channelName,
            userName,
            resolvedProfilePic,
          );
        }
      } else if (
        action.action === 'FOLLOW_USER' ||
        action.action === 'UNFOLLOW_USER' ||
        action.action === 'BLOCK_USER' ||
        action.action === 'UNBLOCK_USER'
      ) {
        const handler = {
          FOLLOW_USER: adapter.followUser,
          UNFOLLOW_USER: adapter.unfollowUser,
          BLOCK_USER: adapter.blockUser,
          UNBLOCK_USER: adapter.unblockUser,
        }[action.action];
        if (!handler) throw new Error('This user action is unavailable.');
        await handler(resolvedUserId);
      } else if (action.action === 'SEND_MESSAGE') {
        const message = String(parameters.message || action.messageText || '');
        if (!message.trim()) throw new Error('The message cannot be empty.');
        if (!adapter.sendMessage) throw new Error('Messaging is unavailable.');
        await adapter.sendMessage(resolvedUserId, message);
      } else if (action.action === 'SEARCH_USERS') {
        const query = String(
          parameters.query || action.searchQuery || action.targetName || '',
        ).trim();
        if (!query || !adapter.resolveUser)
          throw new Error('Tell me the name of the person to search for.');
        const match = await adapter.resolveUser(query, {
          includeStrangers: true,
        });
        if (!match) throw new Error(`I couldn't find "${query}" on Connect.`);
        options.onResolvedUser?.(match, action);
        customMessage = `Found ${match.name || query}.`;
      } else if (action.action === 'PLAY_VIDEO') {
        const videoId = pickText(parameters.videoId, parameters.watchId);
        const query = pickText(
          parameters.query,
          parameters.title,
          action.searchQuery,
        );
        if (videoId) {
          if (!adapter.playVideo)
            throw new Error('Video playback is unavailable.');
          await adapter.playVideo(videoId);
        } else {
          if (!query) throw new Error('Tell me which video to play.');
          if (!adapter.searchVideo)
            throw new Error('Video search is unavailable.');
          await adapter.searchVideo(query);
        }
      } else if (action.action === 'SEARCH_VIDEO') {
        const query = String(
          parameters.query || action.searchQuery || '',
        ).trim();
        if (!query) throw new Error('Tell me what video to search for.');
        if (!adapter.searchVideo)
          throw new Error('Video search is unavailable.');
        await adapter.searchVideo(query);
      } else if (action.action === 'SEARCH_YOUTUBE') {
        const query = String(
          parameters.query || action.searchQuery || '',
        ).trim();
        if (!query)
          throw new Error('Tell me what YouTube video to search for.');
        if (!adapter.searchYoutube)
          throw new Error('YouTube search is unavailable.');
        await adapter.searchYoutube(query);
      } else if (action.action === 'DOWNLOAD_YOUTUBE') {
        const downloadOptions = {
          query:
            String(parameters.query || action.searchQuery || '').trim() ||
            undefined,
          url: String(parameters.url || '').trim() || undefined,
          videoId:
            String(parameters.videoId || parameters.youtubeId || '').trim() ||
            undefined,
          title:
            String(parameters.title || action.targetName || '').trim() ||
            undefined,
          thumbnail: String(parameters.thumbnail || '').trim() || undefined,
          // "720p" and "720" both mean 720.
          quality: parseInt(String(parameters.quality ?? ''), 10) || undefined,
          audioOnly: flag(parameters.audioOnly),
        };
        if (
          !downloadOptions.query &&
          !downloadOptions.url &&
          !downloadOptions.videoId
        ) {
          throw new Error(
            'Tell me the YouTube video name or link to download.',
          );
        }
        if (!adapter.downloadYoutube)
          throw new Error('YouTube download is unavailable.');
        await adapter.downloadYoutube(downloadOptions);
      } else if (action.action === 'CREATE_TASK') {
        const text = String(
          parameters.text || parameters.taskText || action.messageText || '',
        ).trim();
        if (!text) throw new Error('Tell me what the task should say.');
        if (!adapter.createTask)
          throw new Error('Task creation is unavailable.');
        await adapter.createTask(text);
      } else if (action.action === 'VIEW_TASKS') {
        if (!adapter.navigate) throw new Error('Navigation is unavailable.');
        await adapter.navigate('Menu', { screen: 'Tasks' });
      } else if (action.action === 'UPDATE_TASK') {
        let taskId = pickText(parameters.taskId, parameters.id);
        const taskQuery = pickText(parameters.taskQuery, parameters.taskText);
        let text = pickText(parameters.text, parameters.newText) || undefined;
        const completed = flag(parameters.completed ?? parameters.done);
        // {"text":"buy milk","completed":true}: the text names the task.
        let query = taskQuery;
        if (!taskId && !query && text && completed !== undefined) {
          query = text;
          text = undefined;
        }
        if (query && adapter.resolveTask) {
          taskId = String((await adapter.resolveTask(query))?.id || '');
        }
        if (!taskId)
          throw new Error(
            query
              ? `I couldn't find exactly one task matching "${query}".`
              : 'Tell me which task to change.',
          );
        if (text === undefined && completed === undefined)
          throw new Error('Tell me what to change in the task.');
        if (!adapter.updateTask)
          throw new Error('Task editing is unavailable.');
        await adapter.updateTask(taskId, { text, completed });
      } else if (action.action === 'CREATE_AUTO_REPLY_RULE') {
        const trigger = String(
          parameters.triggerUserName ||
            parameters.userName ||
            action.targetName ||
            '',
        ).trim();
        const reply = String(
          parameters.replyText ||
            parameters.messageText ||
            parameters.message ||
            '',
        ).trim();
        if (!trigger || !reply)
          throw new Error('Tell me who to reply to and what to say.');
        if (!adapter.createAutoReplyRule)
          throw new Error('Automatic replies are unavailable.');
        await adapter.createAutoReplyRule(
          resolvedUserName || trigger,
          reply,
          resolvedUserId,
        );
      } else if (action.action === 'DELETE_TASK') {
        let taskId = pickText(parameters.taskId, parameters.id);
        const taskQuery = pickText(
          parameters.taskQuery,
          parameters.taskText,
          parameters.text,
          action.searchQuery,
          action.messageText,
        );
        if (taskQuery && adapter.resolveTask) {
          taskId = String((await adapter.resolveTask(taskQuery))?.id || '');
        }
        if (!taskId)
          throw new Error(
            taskQuery
              ? `I couldn't find exactly one task matching "${taskQuery}".`
              : 'Tell me which task to delete.',
          );
        if (!adapter.deleteTask)
          throw new Error('Task deletion is unavailable.');
        await adapter.deleteTask(taskId);
      } else if (action.action === 'REMEMBER') {
        const text = pickText(
          parameters.text,
          parameters.content,
          action.messageText,
        );
        if (!text) throw new Error('What should I remember?');
        if (!adapter.remember) throw new Error('Memory is unavailable.');
        customMessage = await adapter.remember({
          text,
          topic: pickText(parameters.topic),
          replaces: pickText(parameters.replaces),
        });
      } else if (action.action === 'REMIND_ME') {
        if (!adapter.remindMe) throw new Error('Reminders are unavailable.');
        customMessage = await adapter.remindMe({
          text: pickText(
            parameters.text,
            parameters.title,
            action.messageText,
          ),
          date: pickText(parameters.date),
          time: pickText(parameters.time),
        });
      } else if (action.action === 'RECALL') {
        if (!adapter.recall) throw new Error('Memory is unavailable.');
        customMessage = await adapter.recall(
          pickText(parameters.query, parameters.text, action.searchQuery),
        );
      } else if (action.action === 'FORGET_MEMORY') {
        if (!adapter.forgetMemory) throw new Error('Memory is unavailable.');
        customMessage = await adapter.forgetMemory({
          id: pickText(parameters.memoryId, parameters.id),
          query: pickText(
            parameters.query,
            parameters.text,
            action.searchQuery,
          ),
        });
      } else if (action.action === 'CREATE_NOTE') {
        const content = pickText(
          parameters.content,
          parameters.text,
          parameters.note,
          action.messageText,
          action.searchQuery,
        );
        if (!content) throw new Error('Tell me what the note should say.');
        if (!adapter.createNote) throw new Error('Notes are unavailable.');
        await adapter.createNote(
          content,
          pickText(parameters.title) || undefined,
        );
      } else if (action.action === 'CREATE_EVENT') {
        const title = pickText(
          parameters.title,
          parameters.name,
          action.messageText,
        );
        const date = pickText(parameters.date);
        if (!title) throw new Error('Tell me what the event is called.');
        if (!/^\d{4}-\d{2}-\d{2}/.test(date))
          throw new Error('Tell me which day the event is on.');
        if (!adapter.createEvent) throw new Error('Calendar is unavailable.');
        await adapter.createEvent({
          title,
          date: date.slice(0, 10),
          time: pickText(parameters.time) || undefined,
        });
      } else if (action.action === 'CREATE_HABIT') {
        const name = pickText(
          parameters.name,
          parameters.title,
          action.messageText,
        );
        if (!name) throw new Error('Tell me which habit to track.');
        if (!adapter.createHabit) throw new Error('Habits are unavailable.');
        await adapter.createHabit(name);
      } else if (action.action === 'CREATE_POST') {
        const caption = pickText(
          parameters.caption,
          parameters.text,
          parameters.content,
          action.messageText,
          action.searchQuery,
        );
        if (!adapter.createPost) throw new Error('Posting is unavailable.');
        const publish = Boolean(caption) && flag(parameters.publish) !== false;
        const published = await adapter.createPost(caption, publish);
        customMessage = published
          ? `Posted: "${clip(caption, 120)}"`
          : caption
          ? `Draft ready — review it and tap Post: "${clip(caption, 120)}"`
          : 'The post composer is open.';
      } else if (
        action.action === 'ADD_CONNECT' ||
        action.action === 'REMOVE_CONNECT'
      ) {
        const handler =
          action.action === 'ADD_CONNECT'
            ? adapter.sendConnectRequest
            : adapter.removeConnect;
        if (!handler) throw new Error('Connect actions are unavailable.');
        await handler(resolvedUserId);
      } else if (
        action.action === 'ACCEPT_CONNECT_REQUEST' ||
        action.action === 'DECLINE_CONNECT_REQUEST'
      ) {
        if (!adapter.respondConnectRequest)
          throw new Error('Connect requests are unavailable.');
        const accept = action.action === 'ACCEPT_CONNECT_REQUEST';
        const requester = await adapter.respondConnectRequest(
          accept,
          pickText(parameters.userName, action.targetName) || undefined,
        );
        customMessage = accept
          ? `You are now connected with ${requester}.`
          : `Declined ${requester}'s connect request.`;
      } else if (isHealthAction(action.action)) {
        if (!adapter.runHealthAction)
          throw new Error('Fitness and recovery actions are unavailable.');
        customMessage = await adapter.runHealthAction(action.action, {
          ...parameters,
          ...(action.messageText && !parameters.message
            ? { message: action.messageText }
            : {}),
          ...(action.searchQuery && !parameters.query
            ? { query: action.searchQuery }
            : {}),
        });
      } else if (action.action === 'QUERY_APP_DATA') {
        if (!adapter.queryAppData)
          throw new Error('Data lookup is unavailable.');
        customMessage = await adapter.queryAppData(
          pickText(parameters.dataType, parameters.type, action.searchQuery) ||
            'profile',
          pickText(parameters.query) || undefined,
        );
      } else if (target) {
        if (!adapter.navigate) throw new Error('Navigation is unavailable.');
        await adapter.navigate(target[0], target[1]);
      } else if (action.action === 'OPEN_CHAT') {
        if (adapter.openChat) {
          await adapter.openChat(
            resolvedUserId,
            resolvedUserName || undefined,
            resolvedProfilePic,
          );
        } else {
          if (!adapter.navigate) throw new Error('Navigation is unavailable.');
          // The chat screen reads the person from params.connect.
          await adapter.navigate('Message', {
            screen: 'SingleMessage',
            params: {
              connect: {
                _id: resolvedUserId,
                fullName: resolvedUserName,
                profilePic: resolvedProfilePic,
              },
            },
          });
        }
      } else if (action.action === 'VIEW_PROFILE') {
        if (!adapter.navigate) throw new Error('Navigation is unavailable.');
        await adapter.navigate('ConnectProfile', { connectId: resolvedUserId });
      } else if (action.action === 'speak_text') {
        const text = String(
          parameters.messageText || action.messageText || '',
        ).trim();
        if (!adapter.speakText || !text)
          throw new Error('No text was provided to read.');
        await adapter.speakText(text);
      } else {
        const handler = {
          start_ludo: adapter.startLudo,
          start_chess: adapter.startChess,
          start_carrom: adapter.startCarrom,
          start_chor_police: adapter.startPolice,
          start_call_break: adapter.startCallBreak,
          start_pool: adapter.startPool,
          start_voice_input: adapter.startVoiceInput,
          stop_voice_input: adapter.stopVoiceInput,
          stop_speaking: adapter.stopSpeaking,
          logout: adapter.logout,
          clear_agent_chat: adapter.clearAgentChat,
        }[pageAction];
        if (!handler)
          throw new Error('This feature is unavailable on this device.');
        await handler();
      }
      results.push({
        action: action.action,
        label: definition.label,
        ok: true,
        message:
          customMessage ||
          getActionSuccessMessage(
            action,
            definition,
            resolvedUserName,
            parameters,
          ),
      });
    } catch (error) {
      const choices = (error as { profileChoices?: ProfileChoice[] })
        ?.profileChoices;
      if (choices?.length && options.onAmbiguousUser) {
        // The user has to answer first; later actions may depend on this one.
        // Picking someone from a "find X" list opens their profile.
        options.onAmbiguousUser(
          action.action === 'SEARCH_USERS'
            ? { ...action, action: 'VIEW_PROFILE' }
            : action,
          choices,
          actions.slice(index + 1),
        );
        return results;
      }
      results.push({
        action: action.action,
        label: definition.label,
        ok: false,
        message: error instanceof Error ? error.message : 'Action failed.',
      });
    }
  }
  return results;
}
