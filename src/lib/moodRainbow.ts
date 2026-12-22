/**
 * The emoji rainbow a friend's new expression plays in the open chat
 * (components/MoodRainbow.tsx). Kept in step with
 * web/src/utils/moodRainbow.js, except that a new expression is told by its
 * emoji here (the app also shares "Maybe ..." moods).
 */
export const RAINBOW_MS = 2000;
export const RAINBOW_ROWS = [9, 7]; // emojis on the outer and the inner arc

export type MoodRainbowFlake = {
  x: number[];
  y: number[];
  rotate: number[];
  scale: number[];
  opacity: number[];
};
export type MoodRainbowLayout = {
  size: number;
  box: number;
  moments: number[];
  flakes: MoodRainbowFlake[];
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Tells a new expression of the friend from everything else that arrives as
 * emotion_change: other friends' expressions, the end of sharing, the same one
 * again after a reconnect, and the current one the server shows when the chat
 * opens (`current`). One watcher per open chat; next() gives the emoji to play,
 * or null.
 */
export function createMoodWatcher() {
  let friend: string | null = null;
  let seen: string | null = null; // the last expression of this friend, kept while not shared

  return {
    next(data: any, friendId?: string | null): string | null {
      if (!data || !friendId || String(data.profileId || '') !== String(friendId)) return null;
      if (friend !== String(friendId)) {
        friend = String(friendId);
        seen = null;
      }
      const emotion = String(data.emotion || '').trim();
      if (!emotion || data.ended) return null;
      const emoji = String(data.emoji || '').trim() || emotion.split(' ')[0];
      // By the emoji, not the words: "Maybe happy" turning into "Smiling" is
      // the same mood growing surer, not a new one.
      const key = `${emoji}|${data.expression || 'none'}`;
      if (key === seen) return null;
      seen = key;
      if (data.current) return null;
      // Another person's device sends this: only a symbol, never words.
      return emoji.length <= 16 && !/[ -~]/.test(emoji) ? emoji : null;
    },
  };
}

// The emojis run out of the left foot one behind the other until the arc is
// full, stay a moment and fall. Straight lines between these moments.
const ARC_FULL = 0.42;
const FALL_FROM = 0.54;
const MOMENTS = [
  0, 0.04, 0.08, 0.12, 0.16, 0.2, 0.24, 0.28, 0.32, 0.36, 0.4, 0.44, 0.48, 0.54, 0.6, 0.66, 0.72,
  0.79, 0.86, 0.93, 1,
];

/**
 * Where every emoji is at every moment, for a chat of this size.
 * `x`/`y` are the top left corner of a square box of `box` pixels.
 */
export function layoutMoodRainbow(
  width: number,
  height: number,
  random: () => number = Math.random,
): MoodRainbowLayout {
  const size = Math.round(clamp(Math.min(width * 0.082, height * 0.075), 20, 42));
  const box = Math.round(size * 1.4);
  const radiusX = Math.min(width / 2 - box * 0.6, height * 0.85, 460);
  const radiusY = Math.min(radiusX, height * 0.5);
  const footY = Math.min(height * 0.08 + box / 2 + radiusY, height * 0.7);

  const flakes: MoodRainbowFlake[] = [];
  RAINBOW_ROWS.forEach((count, row) => {
    const rx = radiusX - row * box * 1.05;
    const ry = radiusY - row * box * 1.05;
    for (let i = 0; i < count; i += 1) {
      const spot = i / (count - 1); // 0 = left foot, 1 = right foot
      const fallAt = FALL_FROM + random() * 0.14;
      const drift = (random() - 0.5) * box * 1.6;
      const spin = (random() - 0.5) * 220;
      const flake: MoodRainbowFlake = { x: [], y: [], rotate: [], scale: [], opacity: [] };
      MOMENTS.forEach((at) => {
        const out = 1 - (1 - clamp(at / ARC_FULL, 0, 1)) ** 2;
        const run = out * 1.12 - (1 - spot); // how far this one is out of the foot
        const angle = Math.PI * (1 - clamp(run, 0, spot));
        const fall = clamp((at - fallAt) / (1 - fallAt), 0, 1);
        const centerY = footY - Math.sin(angle) * ry;
        const pop = 1 - Math.min(1, Math.abs(at - 0.48) / 0.08);
        flake.x.push(Math.round(width / 2 + Math.cos(angle) * rx + drift * fall - box / 2));
        flake.y.push(Math.round(centerY + (height - centerY) * fall ** 1.8 - box / 2));
        flake.rotate.push(Math.round(spin * fall));
        flake.scale.push(Number((0.6 + 0.4 * clamp(run / 0.12, 0, 1) + 0.18 * pop).toFixed(3)));
        flake.opacity.push(
          Number(Math.min(clamp(run / 0.1, 0, 1), clamp((1 - fall) / 0.35, 0, 1)).toFixed(3)),
        );
      });
      flakes.push(flake);
    }
  });
  return { size, box, moments: MOMENTS, flakes };
}
