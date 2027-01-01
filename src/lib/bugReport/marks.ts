import type { Box } from './reportText';

/* What a mark is on. The phone gives the boxes at the moment of the picture. */

export type ScreenElement = Box & { name: string };

export const inside = (value: number) => Math.min(1, Math.max(0, value));

export const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
});

/** Where a tap hits nothing that is known. */
export const aroundPoint = ({ x, y }: { x: number; y: number }, shot: { w: number; h: number }): Box => {
  const w = 0.24;
  const h = Math.min(0.24, (w * shot.w * 0.4) / shot.h);
  return { x: inside(Math.min(1 - w, x - w / 2)), y: inside(Math.min(1 - h, y - h / 2)), w, h };
};

const overlap = (a: Box, b: Box) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

/** The element a drawn box fits best; of two equal boxes the inner one says more. */
export function elementInBox(elements: ScreenElement[], box: Box): ScreenElement | null {
  let best: ScreenElement | null = null;
  let bestScore = 0;
  for (const element of elements) {
    const common = overlap(element, box);
    if (!common) continue;
    const score = common / (element.w * element.h + box.w * box.h - common);
    if (score >= bestScore) {
      best = element;
      bestScore = score;
    }
  }
  return best;
}

/** The smallest element under a tap that is still big enough to see. */
export function elementAtPoint(elements: ScreenElement[], x: number, y: number): ScreenElement | null {
  let best: ScreenElement | null = null;
  for (const element of elements) {
    if (x < element.x || y < element.y || x > element.x + element.w || y > element.y + element.h) continue;
    if (element.w < 0.04 || element.h < 0.012) continue;
    if (!best || element.w * element.h <= best.w * best.h) best = element;
  }
  return best;
}
