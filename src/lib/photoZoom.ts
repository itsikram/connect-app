// The sums behind pinching, double-tapping and dragging a photo.
// The website has the same ones in web/src/hooks/usePinchZoom.js.

export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
/** `x` and `y` move the photo's middle away from the middle of the screen. */
export type View = { scale: number; x: number; y: number };

export const MAX_SCALE = 4;
export const DOUBLE_TAP_SCALE = 2.5;
export const RESTING: View = { scale: 1, x: 0, y: 0 };

export const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

export const spread = ([a, b]: Point[]) => Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1);
export const middle = ([a, b]: Point[]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The size a photo has when all of it is shown on the stage. */
export const fittedSize = (photo: Size | undefined, stage: Size): Size => {
  if (!photo || !(photo.width > 0) || !(photo.height > 0)) return stage;
  const ratio = Math.min(stage.width / photo.width, stage.height / photo.height);
  return { width: photo.width * ratio, height: photo.height * ratio };
};

/** Keeps the zoomed photo's edges from being dragged into the screen. */
export const contain = (view: View, stage: Size, picture: Size): View => {
  if (view.scale <= 1) return RESTING;
  const reachX = Math.max((picture.width * view.scale - stage.width) / 2, 0);
  const reachY = Math.max((picture.height * view.scale - stage.height) / 2, 0);
  return {
    scale: view.scale,
    x: clamp(view.x, -reachX, reachX),
    y: clamp(view.y, -reachY, reachY),
  };
};

/** Zooms to `scale` with the point under the fingers staying under them. */
export const zoomAt = (view: View, scale: number, from: Point, to: Point = from): View => ({
  scale,
  x: to.x - ((from.x - view.x) / view.scale) * scale,
  y: to.y - ((from.y - view.y) / view.scale) * scale,
});
