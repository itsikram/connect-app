// What the cards and chits look like, as numbers: names, colours, shapes drawn
// for Connect and how a hand of cards is spread. No third party art.
//
// Identical copy: expo-connect-app/src/lib/parlor/cards.js. No object spread
// and no array unpacking (the website's build would lose the exports).
"use strict";

// A card is 0..51: suit = floor(card / 13), rank = card % 13 (0 is a two, 12 an ace).
const SUITS = [
  { id: "spades", name: "Spades", one: "spade", symbol: "\u2660", red: false },
  { id: "hearts", name: "Hearts", one: "heart", symbol: "\u2665", red: true },
  { id: "clubs", name: "Clubs", one: "club", symbol: "\u2663", red: false },
  { id: "diamonds", name: "Diamonds", one: "diamond", symbol: "\u2666", red: true },
];
const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const RANK_NAMES = ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Jack", "Queen", "King", "Ace"];

const suitOf = (card) => Math.floor(card / 13);
const rankOf = (card) => card % 13;
const isRed = (card) => SUITS[suitOf(card)].red;
/** "A\u2660" */
const cardShort = (card) => RANKS[rankOf(card)] + SUITS[suitOf(card)].symbol;
/** "Ace of spades", for screen readers. */
const cardName = (card) => RANK_NAMES[rankOf(card)] + " of " + SUITS[suitOf(card)].name.toLowerCase();

// Suit shapes in a 24 x 24 box, filled.
const SUIT_PATHS = [
  "M12 2.2C9 6.4 3.4 9 3.4 13.6c0 2.7 2 4.5 4.3 4.5 1.3 0 2.400-.5 3.200-1.4-.2 2-.9 3.500-2.300 4.600v.5h6.800v-.5c-1.400-1.100-2.100-2.600-2.300-4.600.8.9 1.900 1.400 3.200 1.4 2.300 0 4.300-1.800 4.300-4.500C20.6 9 15 6.400 12 2.200z",
  "M12 21.400C7 17.300 2.600 13.600 2.600 8.900c0-2.900 2.200-5.100 4.900-5.100 1.900 0 3.600 1.100 4.500 2.800.9-1.700 2.600-2.800 4.500-2.800 2.700 0 4.900 2.200 4.900 5.100 0 4.700-4.400 8.400-9.400 12.500z",
  "M12 2.400a4.300 4.300 0 0 0-3.400 6.900 4.300 4.300 0 1 0 2.600 7.300c-.1 2.2-.8 3.8-2.300 5v.4h6.200v-.4c-1.500-1.2-2.200-2.8-2.300-5a4.300 4.300 0 1 0 2.600-7.300A4.300 4.300 0 0 0 12 2.400z",
  "M12 2c2 3.6 4.600 6.900 7.400 10-2.8 3.1-5.4 6.4-7.4 10-2-3.6-4.6-6.9-7.4-10C7.400 8.900 10 5.600 12 2z",
];

// The little figure on the court cards (J, Q, K), in a 24 x 24 box.
const COURT_PATHS = {
  9: "M5 17h14v2.500H5zM6 15.500 5 7l4.200 3.600L12 5.500l2.800 5.100L19 7l-1 8.500z",
  10: "M5 17.500h14V20H5zM6.200 16 4.5 8.500l4.600 2.700L12 4.500l2.900 6.700 4.600-2.700L17.800 16zM12 2.200a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z",
  11: "M4.500 17.500h15V20h-15zM6 16 4 6.500l5 3.700L11 6H9.800V4.200H11V2.500h2v1.700h1.200V6H13l2 4.200 5-3.700L18 16z",
};

// Chor Police chits: the colour of each and its emblem (24 x 24, filled).
const ROLE_ART = {
  babu: {
    color: "#b7791f",
    soft: "#fde9b8",
    // A gentleman's top hat and moustache.
    path: "M8 3h8l-.7 8H17v2H7v-2h1.7zM12 16.200c1.200-1.300 3.400-1.500 4.600-.3.900.9 2 1 3.4.3-.6 2.300-2.400 3.400-4.4 3.200-1.6-.2-2.8-.9-3.600-1.900-.8 1-2 1.700-3.6 1.900-2 .2-3.800-.9-4.4-3.200 1.4.7 2.5.6 3.4-.3 1.2-1.2 3.4-1 4.6.3z",
  },
  police: {
    color: "#1d4ed8",
    soft: "#cfe0ff",
    // A peaked cap with a star.
    path: "M12 3c4.6 0 9 1.6 9 3.4 0 .9-.8 1.7-1.6 2.3L18.500 14h-13L4.600 8.700C3.800 8.1 3 7.300 3 6.400 3 4.600 7.400 3 12 3zm0 3.600-.9 1.9-2.1.3 1.5 1.5-.4 2.100 1.9-1 1.9 1-.4-2.1 1.5-1.5-2.1-.3zM5.500 15.500h13c0 2.3-2.9 4-6.500 4s-6.500-1.7-6.500-4z",
  },
  dakat: {
    color: "#b91c1c",
    soft: "#ffd3cd",
    // A robber's headband and crossed blades.
    path: "M12 2.500a6 6 0 0 1 6 6v1H6v-1a6 6 0 0 1 6-6zM18 9l3.500-1-1.800 2.400L21 13zM4.200 12.600l1.4-1.4 7.2 7.2 1.3-1.3 1.4 1.4-1.3 1.3 2.2 2.2-1.4 1.4-2.2-2.2-1.3 1.3-1.4-1.4 1.3-1.3zm15.6 0 .6 3.4-9.6 5.2-1.4-1.4z",
  },
  chor: {
    color: "#3f3f46",
    soft: "#e4e4e7",
    // A thief's eye mask.
    path: "M2 9.500c2.500-1.8 5.500-2 8-.7.700.4 1.300.6 2 .6s1.300-.2 2-.6c2.500-1.3 5.500-1.1 8 .7-.2 4.2-2.5 7-5.6 7-1.8 0-3-1-3.6-2.3-.2-.4-.5-.6-.8-.6s-.6.2-.8.6c-.6 1.300-1.8 2.3-3.6 2.3-3.1 0-5.4-2.8-5.6-7zm5.800 1.600c-1.300 0-2.4.6-2.9 1.4.5.9 1.600 1.5 2.9 1.500s2.4-.6 2.9-1.5c-.5-.8-1.6-1.4-2.9-1.4zm8.4 0c-1.300 0-2.4.6-2.9 1.4.5.9 1.6 1.5 2.9 1.5s2.4-.6 2.9-1.5c-.5-.8-1.600-1.4-2.9-1.4z",
  },
};

/**
 * Where the cards of a hand lie across `width`: they overlap as much as needed
 * and never more than the room asks for. Returns { left: [..], step }.
 */
const handLayout = (count, width, cardWidth, gap) => {
  const free = gap === undefined ? 4 : gap;
  const step = count < 2 ? 0 : Math.min(cardWidth + free, (width - cardWidth) / (count - 1));
  const total = count ? cardWidth + step * (count - 1) : 0;
  const left = [];
  for (let i = 0; i < count; i += 1) left.push((width - total) / 2 + step * i);
  return { left, step };
};

module.exports = {
  SUITS,
  RANKS,
  RANK_NAMES,
  SUIT_PATHS,
  COURT_PATHS,
  ROLE_ART,
  suitOf,
  rankOf,
  isRed,
  cardShort,
  cardName,
  handLayout,
};
