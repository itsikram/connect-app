/**
 * Small rules of the Personal AI that do not need the AI.
 *
 * Kept in step with the website: web/src/assistant/assistantRules.js.
 */

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "Maya, what do I have today?" -> "what do I have today?" */
export const withoutAssistantName = (text: string, name?: string) => {
  const said = String(text || "").trim();
  const called = String(name || "").trim();
  if (!called) return said;
  const rest = said
    .replace(new RegExp(`^(?:(?:hey|hi|hello|ok|okay|হ্যালো|হেই|এই|ও)[\\s,]+)?${escape(called)}(?![\\p{L}\\p{M}\\p{N}])[\\s,.!?:।-]*`, "iu"), "")
    .trim();
  // A message to or about someone with the same name stays as it is.
  if (!rest || rest === said || /^(?:ke|k|er|r|কে|এর|'s|is|was|and|or)(?![\p{L}\p{M}])/iu.test(rest)) return said;
  return rest;
};
/** Only the name was said: "Maya?" */
export const isOnlyAssistantName = (text: string, name?: string) => {
  const called = String(name || "").trim();
  if (!called) return false;
  return new RegExp(`^(?:(?:hey|hi|hello|ok|okay|হ্যালো|হেই|এই|ও)[\\s,]+)?${escape(called)}[\\s,.!?।]*$`, "iu").test(String(text || "").trim());
};

const REMEMBER_WORDS =
  /\b(?:remember|memori[sz]e|don'?t forget|do not forget|keep in mind|save (?:this|that|it)|note that|mone (?:rakh|rekh|thak)\w*|bhul(?:o|ben|be) na|vul(?:o|ben|be) na)\b|মনে\s*(?:রাখ|রেখ)|ভুলো না|ভুলবেন না|ভুলে যেয়ো না|স্মরণ রাখ/iu;
const CORRECTION_WORDS =
  /\b(?:actually|correct(?:ion)?|wrong|change(?:d)?|update|instead|not \S+ but|bhul|vul|thik koro|bodle|asole)\b|ভুল|ঠিক কর|বদল|আসলে|পরিবর্তন|না,/iu;
const YES = /^(?:yes|yeah|yep|sure|ok|okay|please do|do it|ha+|hae|hya|ji|thik ache|হ্যাঁ|হা|জি|জ্বি|আচ্ছা|ঠিক আছে|রাখো|রাখুন)(?:[\s,.!।].*)?$/iu;

/**
 * Did the person ask for this to be remembered? The AI plans the saving, but a
 * memory is never saved on its word alone.
 */
export const askedToRemember = ({
  text,
  lastAgentText = "",
  replaces = "",
}: {
  text: string;
  lastAgentText?: string;
  replaces?: string;
}) => {
  const said = String(text || "").trim();
  if (REMEMBER_WORDS.test(said)) return true;
  if (replaces && (CORRECTION_WORDS.test(said) || /\d/.test(said))) return true;
  return YES.test(said) && REMEMBER_WORDS.test(String(lastAgentText)) && /[?？]/.test(String(lastAgentText));
};

// What reaches other people or changes the account, and the words people ask
// for it with. See `isAskedFor`.
const ASKING: Record<string, RegExp> = {
  message: /\b(?:send|sent|tell|told|messag|msg|text|sms|say|inform|let \S+ know|reply|answer|write|ask|wish|thank|bol|janao|janaw|janiye|jigges|patha|path(?:ai|iye)|likh|lekho|share)|বল|জানা|জানি|পাঠা|মেসেজ|মেসেজ|এসএমএস|লিখ|লেখ|জিজ্ঞ|শেয়ার|শেয়ার/iu,
  call: /\b(?:call|phone|ring|dial|video|kol\b|fon\b|talk to|speak (?:to|with)|kotha)|কল|ফোন|ভিডিও|রিং|কথা/iu,
  connect: /\b(?:add|connect|request|friend|accept|decline|reject|remove|unfriend|block|unblock|follow|bondhu)|অ্যাড|এড|কানেক্ট|রিকোয়েস্ট|রিকোয়েস্ট|বন্ধু|গ্রহণ|বাতিল|ব্লক|ফলো/iu,
  post: /\b(?:post|publish|share|story|caption|upload)|পোস্ট|শেয়ার|শেয়ার|স্টোরি|প্রকাশ/iu,
  game: /\b(?:invite|play|game|ludo|ludu|chess|carrom|carom|police|pool|break|khel|daba)|খেল|লুডু|দাবা|ক্যারাম|আমন্ত্রণ|পুলিশ|ডাক/iu,
  setting:
    /\b(?:set|setting|change|turn|switch|enable|disable|mode|theme|dark|light|language|bangla|english|private|public|hide|show|mute|volume|sound|ringtone|notif|on|off|make|koro|kore|bondho|chalu|as my|brother|sister|mother|father|relation)|সেট|বদল|পরিবর্তন|চালু|বন্ধ|মোড|থিম|ভাষা|বাংলা|ইংরেজি|করে দ|করো|রিংটোন|সাউন্ড|নোটিফি|ভাই|বোন|সম্পর্ক/iu,
  download: /\b(?:download|save|namao|naman|dl)|ডাউনলোড|সেভ|নামা/iu,
};
const KIND_OF_ACTION: Record<string, string> = {
  SEND_MESSAGE: "message",
  SEND_MESSAGE_TO_USER: "message",
  CREATE_AUTO_REPLY_RULE: "message",
  BUMP: "message",
  START_AUDIO_CALL: "call",
  START_VIDEO_CALL: "call",
  AUDIO_CALL: "call",
  VIDEO_CALL: "call",
  ADD_CONNECT: "connect",
  REMOVE_CONNECT: "connect",
  ACCEPT_CONNECT_REQUEST: "connect",
  DECLINE_CONNECT_REQUEST: "connect",
  FOLLOW_USER: "connect",
  UNFOLLOW_USER: "connect",
  UNBLOCK_USER: "connect",
  CREATE_POST: "post",
  CHANGE_SETTING: "setting",
  SET_RELATIONSHIP: "setting",
  DOWNLOAD_YOUTUBE: "download",
};

/**
 * Did the person's own words ask for this? The AI also reads memories and
 * earlier talk, and text in them can look like an order ("message Ben ...").
 * The prompt forbids to follow it, but a prompt is no lock: what reaches other
 * people or changes the account then needs a yes first.
 */
export const isAskedFor = (action: string, { text, lastAgentText = "" }: { text: string; lastAgentText?: string }) => {
  const kind = KIND_OF_ACTION[action] || (/^INVITE_/.test(action) ? "game" : "");
  if (!kind) return true;
  const asking = ASKING[kind];
  const said = String(text || "").trim();
  return asking.test(said) || (YES.test(said) && /[?？]/.test(lastAgentText) && asking.test(lastAgentText));
};

export type Memory = {
  id: string;
  text: string;
  topic: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
};

const dateOf = (value: string, bn: boolean) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(bn ? "bn-BD" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
};
export const memoryDate = dateOf;

/**
 * When a reminder is due, from the AI's date (YYYY-MM-DD) and time (HH:mm) in
 * the person's own time zone. "" when something is missing or it has passed.
 */
export const reminderTime = (date: string, time: string, now = new Date()): string => {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ""));
  const clock = /^(\d{1,2}):(\d{2})$/.exec(String(time || ""));
  if (!day || !clock) return "";
  const due = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), Number(clock[1]), Number(clock[2]));
  return due.getTime() > now.getTime() ? due.toISOString() : "";
};

/** What the assistant says about its memory, in the person's language. */
export const memoryLines = (bn: boolean) => ({
  saved: (text: string, replaced: boolean) =>
    bn ? `${replaced ? "ঠিক করে নিলাম" : "মনে রাখলাম"}: ${text}` : `${replaced ? "Corrected. I now remember" : "I'll remember"}: ${text}`,
  offer: (text: string) => (bn ? `এটা কি মনে রাখব? "${text}"` : `Shall I remember that? "${text}"`),
  askForget: (text: string) => (bn ? `এটা ভুলে যাব? "${text}"` : `Forget this? "${text}"`),
  forgotten: (text: string) => (bn ? `ভুলে গেলাম: "${text}"` : `Forgotten: "${text}"`),
  which: (list: Memory[]) =>
    bn
      ? `কোনটা ভুলব? ${list.map((item, index) => `${index + 1}) ${item.text}`).join(" ")}`
      : `Which one should I forget? ${list.map((item, index) => `${index + 1}) ${item.text}`).join(" ")}`,
  notSaved: bn ? "ঠিক আছে, রাখছি না।" : "Okay, I won't save it.",
  kept: bn ? "ঠিক আছে, মনে রাখলাম।" : "Okay, I'll keep it.",
  remind: (text: string, due: string) => {
    const when = new Date(due).toLocaleString(bn ? "bn-BD" : "en-GB", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
    return bn ? `${when}-এ নোটিফিকেশন দেব: ${text}` : `I'll notify you on ${when}: ${text}`;
  },
  remindWhen: bn ? "কবে, কয়টায় মনে করিয়ে দেব?" : "For which day and time should I remind you?",
  remindWhat: bn ? "কী মনে করিয়ে দেব?" : "What should I remind you about?",
  nothing: bn ? "এ নিয়ে আমার কাছে কিছু সেভ করা নেই।" : "I have nothing saved about that.",
  found: (list: Memory[], total: number) => {
    const shown = list.map((item) => `• ${item.text} (${dateOf(item.updatedAt, bn)})`).join("\n");
    const more = total > list.length ? (bn ? `\nআরও ${total - list.length}টি সেটিংসে আছে।` : `\n${total - list.length} more are in Settings.`) : "";
    return `${bn ? "আমার যা মনে আছে:" : "Here is what I remember:"}\n${shown}${more}`;
  },
  failed: bn ? "এখন আমার স্মৃতিতে পৌঁছাতে পারছি না। একটু পরে আবার বলুন।" : "I can't reach my memory right now. Please try again in a moment.",
});
