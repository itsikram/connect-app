// What the table says: one short line after a shot, and the result.
//
// Identical copies: web/src/pages/carrom/lib/words.js and
// expo-connect-app/src/lib/carrom/words.js
//
// No {...spread} of objects in here, see copyTable in ./rules.js.
// eslint-disable-next-line strict -- this file also runs in Node
"use strict";

const { QUEEN, VALUES } = require("./rules");
const { kindOf } = require("./physics");

const VARIANT_NAMES = { classic: "Classic", points: "Points" };
const VARIANT_TEXT = {
  classic: "Clear your nine pieces first. The queen has to be covered before the last one, and only counts once a piece of yours is down.",
  points: "Every piece counts for both: black 10, white 20, queen 50. First to 160 wins.",
};

const HOW_TO_PLAY = [
  ["Place the striker", "Slide it along your line. It can't stand on a piece."],
  ["Pull back and let go", "Drag anywhere on the board, away from where you want to shoot. Every direction works, also back at a piece behind your line. A longer pull is a harder shot. Let go near where you started to cancel."],
  ["Keep your turn", "Pocket one of your pieces and you shoot again."],
  ["Cover the queen", "Pocket the red queen, then one of your own pieces in the same shot or the next one. If you miss, she goes back to the middle."],
  ["Mind the striker", "If your striker falls into a pocket, you give back a piece and lose your turn."],
];

/**
 * One line about a shot, or null when there is nothing to say.
 * { text, tone: 'good' | 'bad' | 'plain' }, from the view of the seat `me`
 * (-1: nobody here plays, or both do; then names are used).
 */
const outcomeText = ({ seat, outcome, variant, names, me = -1 }) => {
  if (outcome.winner !== null) return null; // the result says it
  const mine = seat === me;
  const name = names[seat] || "Player";
  const say = (you, they, good) => ({ text: mine ? you : `${name} ${they}`, tone: good === undefined ? "plain" : good === mine || me < 0 ? "good" : "bad" });
  if (outcome.foul === "striker") {
    const cost = outcome.returned.length > 0;
    return Object.assign(
      say(cost ? "Striker pocketed: pieces go back" : "Striker pocketed: turn lost", cost ? "pocketed the striker: pieces go back" : "pocketed the striker"),
      { tone: mine ? "bad" : "plain" },
    );
  }
  if (outcome.foul === "queen_first") return { text: "The queen has to go before the last piece", tone: mine ? "bad" : "plain" };
  if (outcome.queen === "covered") return say("Queen covered!", "covered the queen", true);
  if (outcome.queen === "held") return say("Now cover the queen", "has to cover the queen");
  // She fell and came straight back: there was nothing to cover her with yet.
  if (variant === "classic" && outcome.queen === "returned" && outcome.potted.includes(QUEEN)) {
    return { text: "One of your own pieces has to be down before the queen", tone: mine ? "bad" : "plain" };
  }
  if (outcome.queen === "returned") return { text: "The queen goes back to the middle", tone: mine ? "bad" : "plain" };
  if (variant === "points") {
    const gained = outcome.potted.filter((id) => id !== QUEEN).reduce((sum, id) => sum + VALUES[kindOf(id)], 0);
    return gained ? say(`+${gained}`, `+${gained}`, true) : null;
  }
  if (outcome.potted.length >= 2 && outcome.again) return say(`${outcome.potted.length} in one shot!`, `pocketed ${outcome.potted.length} in one shot`, true);
  if (outcome.potted.length && !outcome.again) return say("That one was theirs", "pocketed a piece that isn't theirs");
  return null;
};

const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/** { title, text } for a finished game. `me` as above. */
const resultText = ({ result, variant, names, me = -1 }) => {
  if (!result) return { title: "", text: "" };
  const { winner, reason, points } = result;
  if (reason === "aborted") return { title: "Game called off", text: "It ended before it had really begun." };
  if (winner === null || winner === undefined) return { title: "Nobody won", text: "The game went on too long." };
  const won = names[winner] || "Player";
  const lost = names[1 - winner] || "Player";
  const title = me < 0 ? `${won} wins!` : winner === me ? "You win!" : `${won} wins`;
  if (reason === "resigned") return { title, text: 1 - winner === me ? "You gave up." : `${lost} gave up.` };
  if (reason === "left") return { title, text: 1 - winner === me ? "You left the game." : `${lost} left the game.` };
  if (variant === "points") return { title, text: `${points} points.` };
  const by = `Won by ${plural(points, "point", "points")}.`;
  if (reason === "gift") return { title, text: `${1 - winner === me ? "You" : lost} pocketed the last piece. ${by}` };
  return { title, text: by };
};

/** The day of a saved game, short enough for a small phone: the year only when it is another one. */
const dayText = (at, now = Date.now()) => {
  const day = new Date(at);
  const sameYear = day.getFullYear() === new Date(now).getFullYear();
  return day.toLocaleDateString(undefined, { day: "numeric", month: "short", year: sameYear ? undefined : "numeric" });
};

module.exports = { HOW_TO_PLAY, VARIANT_NAMES, VARIANT_TEXT, dayText, outcomeText, resultText };
