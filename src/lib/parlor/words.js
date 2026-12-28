// What the screens of Chor Police, Call Break and 8 Ball Pool say: names, how
// to play, choices and the lines about what just happened.
//
// Identical copy: expo-connect-app/src/lib/parlor/words.js. No object spread
// and no array unpacking (the website's build would lose the exports).
"use strict";

const GAME_NAMES = { police: "Chor Police", callbreak: "Call Break", pool: "8 Ball Pool" };

const GAME_TAGLINES = {
  police: "Four chits, one thief. Can the police find them?",
  callbreak: "Bid your tricks and keep your word. Spades are trump.",
  pool: "Sink your seven, then the black.",
};

const SEAT_COUNT = { police: 4, callbreak: 4, pool: 2 };

const LEVEL_NAMES = { easy: "Easy", medium: "Medium", hard: "Hard" };
const LEVEL_TEXT = {
  police: { easy: "Guesses at random", medium: "Pays some attention", hard: "Remembers who had what" },
  callbreak: { easy: "Plays loosely", medium: "A fair fight", hard: "Counts the cards" },
  pool: { easy: "Misses a lot", medium: "A fair fight", hard: "Seldom misses" },
};

const HOW_TO_PLAY = {
  police: [
    ["Take a chit", "Four chits are shuffled and each player takes one: Babu, Police, Dakat and Chor."],
    ["Show yourselves", "Babu and Police open their chits. Dakat and Chor stay secret."],
    ["Find the chor", "The Police points at one of the two others. Is that the Chor?"],
    ["Score", "Babu 1000, Police 800, Dakat 600, Chor 400. A wrong guess gives the Police nothing and the Chor keeps 400."],
    ["Win", "The highest total after the last round wins."],
  ],
  callbreak: [
    ["Bid", "Everyone gets 13 cards and says how many tricks they will take, from 1 up."],
    ["Follow suit", "Play the suit that was led, and go higher if you can, unless the trick has already been trumped."],
    ["Spades are trump", "Without the led suit, play a higher spade if you have one. Otherwise play any card."],
    ["Score", "Reach your bid and score it, plus 0.1 for each extra trick. Miss it and lose your bid."],
    ["Win", "After five rounds the highest total wins."],
  ],
  pool: [
    ["Break", "Hit the pack hard to open the game."],
    ["Your group", "The first ball you pot decides it: solids or stripes."],
    ["Keep your turn", "Pot one of your own balls without a foul and you shoot again."],
    ["Fouls", "Potting the white, or hitting nothing or the wrong ball first, gives the other player ball in hand."],
    ["Win", "Clear your group, then pot the black. Potting it too early loses the game."],
  ],
};

const ROUND_CHOICES = [5, 10, 20]; // Chor Police

const ROLE_NAMES = { babu: "Babu", police: "Police", dakat: "Dakat", chor: "Chor" };

const firstName = (name) => String(name || "Player").trim().split(/\s+/)[0] || "Player";

/** Call Break scores are kept in tenths. */
const scoreText = (tenths) => (tenths < 0 ? "-" : "") + (Math.abs(tenths) / 10).toFixed(1);

const pointsText = (game, points) => (game === "callbreak" ? scoreText(points) : String(points));

/**
 * The end of a game. `me` is the seat of the person looking, or -1 when nobody
 * here plays or several do (then names are used).
 * { title, text, outcome: 'won' | 'lost' | 'drawn' }
 */
const resultText = (args) => {
  const game = args.game;
  const result = args.result || {};
  const names = args.names || [];
  const me = args.me === undefined ? -1 : args.me;
  const winners = result.winner === null || result.winner === undefined ? result.winners || [] : [result.winner];
  const scores = result.scores || [];
  const best = winners.length ? scores[winners[0]] : null;
  const points = best === null || best === undefined || game === "pool" ? "" : pointsText(game, best) + (game === "police" ? " points" : " score");
  if (!winners.length) {
    return { title: result.reason === "aborted" ? "Game stopped" : "No winner", text: "Nobody wins this one.", outcome: "drawn" };
  }
  if (winners.length > 1) {
    const who = winners.map((seat) => (seat === me ? "You" : firstName(names[seat]))).join(" and ");
    return { title: "A shared win", text: who + " share first place with " + points + ".", outcome: me < 0 || winners.indexOf(me) >= 0 ? "won" : "lost" };
  }
  const seat = winners[0];
  const mine = seat === me;
  const why = result.reason === "resigned" ? "The other player gave up." : result.reason === "left" ? "The other player left." : "";
  return {
    title: mine ? "You win!" : firstName(names[seat]) + " wins!",
    text: why || (points ? (mine ? "You finished with " : "They finished with ") + points + "." : "Well played."),
    outcome: me < 0 || mine ? "won" : "lost",
  };
};

/** The police's guess, once it is out: view.last of Chor Police. */
const guessText = (last, names, me) => {
  if (!last) return "";
  const police = last.police === me ? "You" : firstName(names[last.police]);
  const chor = last.correct ? last.guess : last.chits.indexOf("chor");
  const thief = chor === me ? "you" : firstName(names[chor]);
  if (last.correct) return police + " caught " + thief + ". Well done!";
  return "Wrong! The chor was " + thief + ".";
};

module.exports = {
  GAME_NAMES,
  GAME_TAGLINES,
  SEAT_COUNT,
  LEVEL_NAMES,
  LEVEL_TEXT,
  HOW_TO_PLAY,
  ROUND_CHOICES,
  ROLE_NAMES,
  firstName,
  scoreText,
  pointsText,
  resultText,
  guessText,
};
