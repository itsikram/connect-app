// What the board and the pieces look like, as plain shapes in board units
// (1000 by 1000, see physics.js). The website draws them with SVG, the app with
// react-native-svg, so both show the same board.
//
// Identical copies: web/src/pages/carrom/lib/art.js and
// expo-connect-app/src/lib/carrom/art.js
//
// Shapes: { type: 'circle' | 'line' | 'path', fill, stroke, width, ...place }
//
// No {...spread} of objects and no [x, y] = unpacking in here, see copyTable in ./rules.js.
// eslint-disable-next-line strict -- this file also runs in Node
"use strict";

const { BASE_MAX_X, BASE_MIN_X, BASE_Y, PIECE_R, POCKETS, POCKET_R, SIZE, STRIKER_R } = require("./physics");

const COLORS = {
  // Birch, lighter in the middle where the light falls.
  woodLight: "#F5DFB4",
  wood: "#E9C98F",
  woodDark: "#D7AE6C",
  // The rosewood frame.
  frame: "#5A2C1B",
  frameLight: "#7E4429",
  frameDark: "#36180E",
  ink: "#3B2417",
  red: "#B8322A",
  pocket: "#0B0F14",
  pocketRim: "#2B1710",
  net: "rgba(255, 255, 255, 0.10)",
};

const FRAME = 62; // the frame's width around the playing surface
const HALF_ROOT_2 = Math.sqrt(2) / 2;

const markings = () => {
  const shapes = [];
  const circle = (cx, cy, r, look) => shapes.push(Object.assign({ type: "circle", cx, cy, r }, look));
  const line = (x1, y1, x2, y2, width = 3, stroke = COLORS.ink) => shapes.push({ type: "line", x1, y1, x2, y2, stroke, width });
  const thin = { fill: "none", stroke: COLORS.ink, width: 3 };
  const half = PIECE_R;

  // The four lines the strikers stand on, each two strokes with a red circle at both ends.
  BASE_Y.forEach((y, index) => {
    const inner = index === 0 ? -1 : 1;
    line(BASE_MIN_X, y + half * -inner, BASE_MAX_X, y + half * -inner, 6);
    line(BASE_MIN_X, y + half * inner, BASE_MAX_X, y + half * inner, 2.5);
    line(y + half * -inner, BASE_MIN_X, y + half * -inner, BASE_MAX_X, 6);
    line(y + half * inner, BASE_MIN_X, y + half * inner, BASE_MAX_X, 2.5);
  });
  BASE_Y.forEach((y) => {
    [BASE_MIN_X, BASE_MAX_X].forEach((x) => {
      [
        [x, y],
        [y, x],
      ].forEach((spot) => {
        circle(spot[0], spot[1], half, { fill: COLORS.woodLight, stroke: COLORS.ink, width: 3 });
        circle(spot[0], spot[1], half * 0.72, { fill: COLORS.red, stroke: "none", width: 0 });
      });
    });
  });

  // The arrows that point at the pockets.
  POCKETS.forEach((pocket) => {
    const px = pocket[0];
    const py = pocket[1];
    const sx = px < SIZE / 2 ? 1 : -1;
    const sy = py < SIZE / 2 ? 1 : -1;
    const at = (d) => [px + sx * d * HALF_ROOT_2, py + sy * d * HALF_ROOT_2];
    const start = at(64);
    const end = at(322);
    line(start[0], start[1], end[0], end[1], 2.5);
    const cx = at(300)[0];
    const cy = at(300)[1];
    const r = 34;
    // Three quarters of a circle, open towards the pocket.
    const from = [cx - sx * r, cy];
    const to = [cx, cy - sy * r];
    const d = `M${from[0].toFixed(1)} ${from[1].toFixed(1)}A${r} ${r} 0 1 ${sx * sy > 0 ? 0 : 1} ${to[0].toFixed(1)} ${to[1].toFixed(1)}`;
    shapes.push(Object.assign({ type: "path", d }, thin));
    const tx = at(58)[0];
    const ty = at(58)[1];
    const wing = 16;
    shapes.push({
      type: "path",
      d: `M${tx.toFixed(1)} ${ty.toFixed(1)}L${(tx + sx * wing * 1.5).toFixed(1)} ${(ty + sy * wing * 0.35).toFixed(1)}L${(tx + sx * wing * 0.35).toFixed(1)} ${(ty + sy * wing * 1.5).toFixed(1)}Z`,
      fill: COLORS.ink,
      stroke: "none",
      width: 0,
    });
  });

  // The middle: two rings, a flower of eight petals, and the queen's place.
  const c = SIZE / 2;
  circle(c, c, 124, { fill: "none", stroke: COLORS.ink, width: 5 });
  circle(c, c, 114, { fill: "none", stroke: COLORS.red, width: 2.5 });
  const turn = [
    [1, 0],
    [HALF_ROOT_2, HALF_ROOT_2],
    [0, 1],
    [-HALF_ROOT_2, HALF_ROOT_2],
    [-1, 0],
    [-HALF_ROOT_2, -HALF_ROOT_2],
    [0, -1],
    [HALF_ROOT_2, -HALF_ROOT_2],
  ];
  turn.forEach((way, index) => {
    const ux = way[0];
    const uy = way[1];
    const tip = [c + ux * 110, c + uy * 110];
    const root = [c + ux * 28, c + uy * 28];
    const middle = 66;
    const wide = 17;
    const left = [c + ux * middle - uy * wide, c + uy * middle + ux * wide];
    const right = [c + ux * middle + uy * wide, c + uy * middle - ux * wide];
    const spot = (p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    shapes.push({
      type: "path",
      d: `M${spot(root)}Q${spot(left)} ${spot(tip)}Q${spot(right)} ${spot(root)}Z`,
      fill: index % 2 ? COLORS.ink : COLORS.red,
      stroke: "none",
      width: 0,
      opacity: 0.86,
    });
  });
  circle(c, c, PIECE_R + 3, { fill: COLORS.red, stroke: COLORS.ink, width: 3 });
  return shapes;
};

// Turned wood: an edge, a face, and rings cut into it. Radii as part of the whole.
const PIECES = {
  w: { edge: "#B98F55", face: "#F6E7C6", light: "#FFFBEF", ring: "#C79E63" },
  b: { edge: "#0B0D11", face: "#33363F", light: "#5D636F", ring: "#7B818D" },
  q: { edge: "#7E1019", face: "#D92C3A", light: "#FF8087", ring: "#FFB9B4" },
  // The striker is Connect's own: cyan, clear like the acrylic ones.
  s: { edge: "#04738C", face: "#12C8EA", light: "#C9F6FF", ring: "#FFFFFF" },
};
const RINGS = [0.74, 0.46, 0.18];

module.exports = { COLORS, FRAME, PIECES, RINGS, MARKINGS: markings(), POCKETS, POCKET_R, PIECE_R, STRIKER_R, SIZE };
