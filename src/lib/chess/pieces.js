// Connect's own chess pieces: drawn for a 100 x 100 square, standing on the
// line y = 90. One set of shapes for the website (SVG) and the app
// (react-native-svg); keep the copies identical:
//   web/src/pages/chess/lib/pieces.js
//   expo-connect-app/src/lib/chess/pieces.js
//
// Every piece is a list of parts, painted in order:
//   body   filled with the piece's gradient, with an outline
//   line   an inner line that shows the form
//   dot    a small filled detail (an eye)
//   shine  a soft light on the left side

const FOOT = 'M22 90 C22 84 25.5 81.5 30 81 L70 81 C74.5 81.5 78 84 78 90 Z';
const COLLAR = 'M34 81 C34 76.6 36.4 74.6 40 74 L60 74 C63.6 74.6 66 76.6 66 81 Z';

export const PIECE_PARTS = {
  p: [
    { as: 'body', d: 'M43 45 C43.6 58 40 67 32.5 75 L67.5 75 C60 67 56.4 58 57 45 Z' },
    { as: 'body', d: 'M27 90 C27 82.4 31 78 37 77 L63 77 C69 78 73 82.4 73 90 Z' },
    { as: 'body', d: 'M36.5 46.5 C36.5 42.6 38.6 41 42 41 L58 41 C61.4 41 63.5 42.6 63.5 46.5 C63.5 50 61.4 51 58 51 L42 51 C38.6 51 36.5 50 36.5 46.5 Z' },
    { as: 'body', d: 'M50 15 A14.2 14.2 0 1 1 49.9 15 Z' },
    { as: 'line', d: 'M33 83.4 L67 83.4' },
    { as: 'shine', d: 'M41.6 27.4 C42.6 22.8 45.6 20.4 49.4 20' },
  ],
  r: [
    { as: 'body', d: 'M36 40 L64 40 L66.5 75 L33.5 75 Z' },
    { as: 'body', d: COLLAR },
    { as: 'body', d: FOOT },
    { as: 'body', d: 'M28 17 L38 17 L38 24 L45 24 L45 17 L55 17 L55 24 L62 24 L62 17 L72 17 L72 33 C72 36 70 37.4 67.4 38.4 L63.6 41 L36.4 41 L32.6 38.4 C30 37.4 28 36 28 33 Z' },
    { as: 'line', d: 'M30 31.4 L70 31.4' },
    { as: 'line', d: 'M37 74.6 L63 74.6' },
    { as: 'shine', d: 'M40.6 46 L39 69' },
  ],
  n: [
    {
      as: 'body',
      d:
        'M71.5 81 C73 63 72.6 47 65.5 35.4 C61 28 55 23.4 47.6 21.6 L45.4 13.4 C41.8 15.4 39.6 18.2 38.8 22 ' +
        'C34.6 24.8 32 29 30.2 34.4 L20.6 48.6 C18.4 52 19 55.8 22 58 L25.4 60.6 C28 62.4 31 62 33 59.8 L35.6 57 ' +
        'C40.4 57.6 44.6 56.4 48.2 53.4 C47.4 61 43 66 37.6 70.4 C34.4 73 32.6 76.4 32.4 81 Z',
    },
    { as: 'body', d: FOOT },
    { as: 'line', d: 'M58.4 33.6 C65 43.6 66.4 57 65 74' },
    { as: 'line', d: 'M25.2 53.4 C26.6 52 28.2 51.6 30 52' },
    { as: 'line', d: 'M46.6 22.4 C49.6 27 50 31 48.6 35' },
    { as: 'dot', d: 'M38.6 35 A3 3 0 1 1 38.5 35 Z' },
    { as: 'shine', d: 'M34.6 35.4 L27 47' },
  ],
  b: [
    { as: 'body', d: 'M43 52 C43 62 40 69 34.5 75 L65.5 75 C60 69 57 62 57 52 Z' },
    { as: 'body', d: COLLAR },
    { as: 'body', d: FOOT },
    { as: 'body', d: 'M35.6 53.4 C35.6 49.6 37.6 48 41 48 L59 48 C62.4 48 64.4 49.6 64.4 53.4 C64.4 56.8 62.4 58 59 58 L41 58 C37.6 58 35.6 56.8 35.6 53.4 Z' },
    { as: 'body', d: 'M50 17.4 C59.4 23.6 64 30.6 64 37.6 C64 43 61.6 46.6 58 49 L42 49 C38.4 46.6 36 43 36 37.6 C36 30.6 40.6 23.6 50 17.4 Z' },
    { as: 'body', d: 'M50 9.4 A4.8 4.8 0 1 1 49.9 9.4 Z' },
    { as: 'line', d: 'M57.6 26 L49.4 37.4' },
    { as: 'line', d: 'M37 74.6 L63 74.6' },
    { as: 'shine', d: 'M41.4 38.6 C41.6 33.6 43.6 29.6 47 26' },
  ],
  q: [
    { as: 'body', d: 'M37 55 C38.4 63 37 69.6 33 75 L67 75 C63 69.6 61.6 63 63 55 Z' },
    { as: 'body', d: COLLAR },
    { as: 'body', d: FOOT },
    {
      as: 'body',
      d: 'M32.4 53 L21 27.6 L34.8 38.8 L38 20.4 L46.4 36.6 L50 17.6 L53.6 36.6 L62 20.4 L65.2 38.8 L79 27.6 L67.6 53 C67.6 56.6 65.4 58 62 58 L38 58 C34.6 58 32.4 56.6 32.4 53 Z',
    },
    { as: 'body', d: 'M20.4 21.4 A4 4 0 1 1 20.3 21.4 Z' },
    { as: 'body', d: 'M37.4 14 A4 4 0 1 1 37.3 14 Z' },
    { as: 'body', d: 'M50 10.6 A4.4 4.4 0 1 1 49.9 10.6 Z' },
    { as: 'body', d: 'M62.6 14 A4 4 0 1 1 62.5 14 Z' },
    { as: 'body', d: 'M79.6 21.4 A4 4 0 1 1 79.5 21.4 Z' },
    { as: 'line', d: 'M35.4 50.4 C44 48 56 48 64.6 50.4' },
    { as: 'line', d: 'M37 74.6 L63 74.6' },
    { as: 'shine', d: 'M31 40.4 L35 48' },
  ],
  k: [
    { as: 'body', d: 'M37.6 55 C38.8 63 37 69.6 33 75 L67 75 C63 69.6 61.2 63 62.4 55 Z' },
    { as: 'body', d: COLLAR },
    { as: 'body', d: FOOT },
    { as: 'body', d: 'M46.8 7 L53.2 7 L53.2 12.6 L59 12.6 L59 18.8 L53.2 18.8 L53.2 27 L46.8 27 L46.8 18.8 L41 18.8 L41 12.6 L46.8 12.6 Z' },
    {
      as: 'body',
      d: 'M50 24 C53.4 24 55.6 26.4 56.6 29.6 C64.6 26.6 74 30 74 39 C74 45.6 69 50 65.6 53.6 C65.2 56.8 63.6 58 60.4 58 L39.6 58 C36.4 58 34.8 56.8 34.4 53.6 C31 50 26 45.6 26 39 C26 30 35.4 26.6 43.4 29.6 C44.4 26.4 46.6 24 50 24 Z',
    },
    { as: 'line', d: 'M50 33 L50 48.6' },
    { as: 'line', d: 'M36 51 C44 48.6 56 48.6 64 51' },
    { as: 'line', d: 'M37 74.6 L63 74.6' },
    { as: 'shine', d: 'M31.4 39.4 C31.4 35.6 34 33.6 37.6 33.4' },
  ],
};

/** Colours of the two sides. */
export const PIECE_COLORS = {
  w: { top: '#FFFFFF', mid: '#F3EFE6', bottom: '#CFC6B4', edge: '#3A3F4A', line: '#8C8677', shine: '#FFFFFF', dot: '#2B303A' },
  b: { top: '#5B6B80', mid: '#2C3848', bottom: '#131B27', edge: '#070B11', line: '#8093A8', shine: '#B9CADB', dot: '#E9F4FB' },
};

export const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
