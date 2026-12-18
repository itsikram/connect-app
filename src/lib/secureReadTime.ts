// How long an opened secure message stays on screen: the time it takes to read
// that message. There is no upper cap: it can't be opened again, so cutting a
// long one short would lose it (the server limits the text to 4000 characters).
// The website has the same rule in src/utils/secureReadTime.js; change both together.

const SETTLE_MS = 3000; // notice the popup and find the first line
const MIN_MS = 5000;
const WORD_MS = 400; // 150 words a minute, an unhurried pace
const CODE_CHAR_MS = 600; // codes, passwords and phone numbers get noted down
const CODE_MAX_MS = 12000;
const IDEOGRAPH_MS = 260; // Chinese and Japanese: one character, not one word
const ATTACHMENT_MS = 15000;

// A word this long is read in parts (also covers text written without spaces).
const LONG_WORD = 12;
const PART = 5;

const DIGIT = /[0-9\u09e6-\u09ef\u0966-\u096f\u0660-\u0669]/; // Latin, Bangla, Hindi, Arabic
const IDEOGRAPHS = /[\u3040-\u30ff\u3400-\u9fff]/g;

const wordMs = (word: string): number => {
  if (word.length >= 4 && DIGIT.test(word)) {
    return Math.min(CODE_MAX_MS, word.length * CODE_CHAR_MS);
  }
  return WORD_MS * (1 + Math.max(0, word.length - LONG_WORD) / PART);
};

/** Milliseconds needed to read `content` ({ text, attachment }). */
export const secureReadMs = (
  content: { text?: string; attachment?: string } | null | undefined,
): number => {
  const text = String(content?.text || '');
  const ideographs = (text.match(IDEOGRAPHS) || []).length;
  const words = text.replace(IDEOGRAPHS, ' ').split(/\s+/).filter(Boolean);
  const reading =
    ideographs * IDEOGRAPH_MS +
    words.reduce((sum, word) => sum + wordMs(word), 0);
  const looking = content?.attachment ? ATTACHMENT_MS : 0;
  return Math.max(MIN_MS, Math.round(SETTLE_MS + looking + reading));
};

/** "8s", or "1:05" from a minute up. */
export const formatReadTime = (ms: number): string => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};
