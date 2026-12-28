// Where table units land on the screen. The data is always landscape; on a tall
// screen only the drawing is turned (the break end at the bottom).
import { physics } from './engine';

const { W, H } = physics;

/** Wood, cushions and pockets around the playing surface, in table units. */
export const FRAME = 100;
export const LONG = W + FRAME * 2;
export const SHORT = H + FRAME * 2;
/** The columns beside the table: power on the left, spin and fine aim on the right. */
export const SIDE_W = 52;
/** From this width on, the two players and the status share one line. */
export const WIDE_FROM = 560;
export const CARD_H = 48;
export const STATUS_H = 24;
export const MAX_AIM = 10000;

export interface View2D {
  /** Screen points per table unit. */
  u: number;
  turned: boolean;
}

export const fit = (width: number, height: number) => {
  const wide = width >= WIDE_FROM;
  const roomW = Math.max(60, width - SIDE_W * 2 - 8);
  const roomH = Math.max(60, height - (wide ? CARD_H : CARD_H + STATUS_H) - 8);
  const tall = Math.min(roomW / SHORT, roomH / LONG);
  const flat = Math.min(roomW / LONG, roomH / SHORT);
  const turned = tall > flat;
  const u = turned ? tall : flat;
  return { wide, view: { u, turned }, tableW: (turned ? SHORT : LONG) * u, tableH: (turned ? LONG : SHORT) * u, roomH };
};

export const toScreen = (x: number, y: number, { u, turned }: View2D): [number, number] =>
  turned ? [(y + FRAME) * u, (W + FRAME - x) * u] : [(x + FRAME) * u, (y + FRAME) * u];

export const toTable = (sx: number, sy: number, { u, turned }: View2D): [number, number] =>
  turned ? [W + FRAME - sy / u, sx / u - FRAME] : [sx / u - FRAME, sy / u - FRAME];

export const dirOnScreen = (dx: number, dy: number, turned: boolean): [number, number] => (turned ? [dy, -dx] : [dx, dy]);

/** A direction as the two whole numbers a shot is made of, or null for none. */
export const wholeAim = (x: number, y: number) => {
  const length = Math.hypot(x, y);
  if (!(length > 0)) return null;
  return { dx: Math.round((x / length) * MAX_AIM), dy: Math.round((y / length) * MAX_AIM) };
};

/** Turned a little, clockwise on the screen for a positive angle. */
export const turnAim = (dx: number, dy: number, degrees: number) => {
  const a = (degrees * Math.PI) / 180;
  return wholeAim(dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a));
};

/** How a pocket is called where it is seen. */
export const pocketName = (pocket: number, view: View2D) => {
  const [x, y] = toScreen(physics.MOUTHS[pocket][0], physics.MOUTHS[pocket][1], view);
  const w = (view.turned ? SHORT : LONG) * view.u;
  const h = (view.turned ? LONG : SHORT) * view.u;
  const col = x < w / 3 ? 'left' : x > (w * 2) / 3 ? 'right' : 'middle';
  const row = y < h / 3 ? 'top' : y > (h * 2) / 3 ? 'bottom' : 'middle';
  return `${row === 'middle' ? 'Middle' : row === 'top' ? 'Top' : 'Bottom'} ${col === 'middle' ? 'middle' : col} pocket`;
};
