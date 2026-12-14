/**
 * Reads the JSON plan an AI model returns, also when it is wrapped in prose
 * or code fences, has small syntax slips, or was cut off.
 *
 * Kept in step with the Connect web app: src/services/agentPlanJson.js.
 */

const ESCAPES: Record<string, string> = {
  n: '\n',
  t: ' ',
  r: '',
  b: '',
  f: '',
};

/** The end of the JSON object that starts at `start`, or -1 when cut off. */
const findObjectEnd = (text: string, start: number) => {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (char === '\\') i += 1;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === '{' || char === '[') depth += 1;
    else if (char === '}' || char === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
};

/** Escapes raw line breaks inside strings and drops trailing commas. */
const tidyJson = (text: string) => {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (char === '\\') {
        out += char + (text[i + 1] ?? '');
        i += 1;
        continue;
      }
      if (char === '"') inString = false;
      if (char === '\n') out += '\\n';
      else if (char === '\r') out += '';
      else if (char === '\t') out += ' ';
      else out += char;
      continue;
    }
    if (char === '"') inString = true;
    if (char === ',' && /^\s*[}\]]/.test(text.slice(i + 1))) continue;
    out += char;
  }
  return out;
};

const parseObject = (text: string): Record<string, unknown> | null => {
  for (const candidate of [text, tidyJson(text)]) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object' && !Array.isArray(value))
        return value;
    } catch {
      // Try the next form.
    }
  }
  return null;
};

/**
 * The user-facing "message" of a plan, readable while it is still streaming,
 * so the agent can start talking before the plan is complete.
 */
export const extractPlanMessage = (partial = '') => {
  const match = String(partial || '').match(
    /"(?:reply|message)"\s*:\s*"((?:[^"\\]|\\[\s\S])*)/,
  );
  if (!match) return '';
  return (
    match[1]
      .replace(
        /\\u([0-9a-fA-F]{4})|\\u[0-9a-fA-F]{0,3}$|\\([\s\S])/g,
        (_, hex: string, char: string) => {
          if (hex) return String.fromCharCode(parseInt(hex, 16));
          // Half of a "\uXXXX" escape is still arriving.
          if (!char) return '';
          return ESCAPES[char] ?? char;
        },
      )
      // So is the second half of an emoji.
      .replace(/[\uD800-\uDBFF]$/, '')
  );
};

/** True when a reply is (or starts as) a JSON plan, not prose. */
export const looksLikePlanJson = (text = '') => {
  const trimmed = String(text || '').trimStart();
  return trimmed.startsWith('{') || /^```(?:json)?/i.test(trimmed);
};

/**
 * Returns { plan, incomplete }. `plan` is null when the text holds no plan.
 * `incomplete` is true when a plan was cut off or unreadable: its message may
 * still be shown, but its actions must not run.
 */
export const readPlanJson = (
  text = '',
): { plan: Record<string, unknown> | null; incomplete: boolean } => {
  const raw = String(text || '').trim();
  let firstObject: Record<string, unknown> | null = null;
  for (let start = raw.indexOf('{'); start !== -1; ) {
    const end = findObjectEnd(raw, start);
    if (end === -1) break;
    const value = parseObject(raw.slice(start, end + 1));
    if (value) {
      if (
        'message' in value ||
        'reply' in value ||
        'actions' in value ||
        'action' in value
      ) {
        return { plan: value, incomplete: false };
      }
      firstObject = firstObject || value;
    }
    start = raw.indexOf('{', value ? end + 1 : start + 1);
  }
  if (firstObject) return { plan: firstObject, incomplete: false };

  const message = extractPlanMessage(raw).trim();
  if (message || looksLikePlanJson(raw)) {
    // Was an action being planned when the text stopped?
    const planned = /"actions?"\s*:\s*(?:\[\s*\{|")/.test(raw);
    return {
      plan: { message: planned ? '' : message, actions: [] },
      incomplete: true,
    };
  }
  return { plan: null, incomplete: false };
};
