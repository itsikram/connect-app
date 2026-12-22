/**
 * How wide a card inside a chat bubble may be, in pixels.
 *
 * A bubble may take 80% of its row (the screen less 10 on each side), and pads
 * its content by 13 on each side plus a border. That limit is a percentage two
 * views above the content. Plain text keeps to it, but a row (icon, text,
 * button) keeps its full width and runs off the screen. So such a row takes its
 * limit from here.
 */
export const bubbleCardMaxWidth = (screenWidth: number, most = 320): number =>
  Math.min(most, Math.max(0, Math.floor((screenWidth - 20) * 0.8) - 30));
