// Turns the stream of `carrom:state` into what the table shows. A shot arrives
// as a few numbers; this plays it out with the same physics as the host, gives
// the view a path for every piece, says when something can be heard, and only
// then lets the new score and turn appear.
//
// Identical copies: web/src/pages/carrom/lib/tableFeed.js and
// expo-connect-app/src/lib/carrom/tableFeed.js
// eslint-disable-next-line strict -- this file also runs in Node
"use strict";

const { simulate, kindOf } = require("./physics");
const { leftOf, playShot, scoreOf } = require("./rules");

const REST_MS = 180; // a breath between the last piece stopping and the verdict
const RETURN_MS = 520; // pieces that come back to the middle
const QUIET = 45; // touches slower than this can't be heard
const SOUND_GAP_MS = 26;
const MAX_SOUNDS = 44;

const sameShot = (a, b) => Boolean(a && b && a.x === b.x && a.dx === b.dx && a.dy === b.dy && a.power === b.power);

/** The table inside a state, as rules.js wants it. */
const tableOf = (state) => ({
  variant: state.variant,
  colors: state.players.map((player) => player.color),
  pieces: state.pieces,
  got: state.got,
  queen: state.queen,
  turn: state.turnSeat,
  shots: state.shots,
});

/** The state as it will be after a shot, until the host's own arrives. */
const stateAfter = (state, table, outcome) =>
  Object.assign(
    {},
    state,
    {
      pieces: table.pieces,
      got: table.got,
      queen: table.queen,
      shots: table.shots,
      turnSeat: table.turn,
      players: state.players.map((player, seat) =>
        Object.assign({}, player, {
          score: scoreOf(table, seat),
          left: table.variant === "classic" ? leftOf(table, table.colors[seat]) : null,
        })
      ),
    },
    outcome.winner === null
      ? {}
      : { status: "ended", gameEnded: true, result: { winner: outcome.winner, reason: outcome.reason, points: outcome.points } }
  );

/** What is worth hearing: the loudest of the touches that fall together, and how many (`count`) there were. */
const soundsOf = (events) => {
  const heard = [];
  events.forEach((event) => {
    if (event.type !== "pocket" && event.speed < QUIET) return;
    const last = heard[heard.length - 1];
    if (event.type !== "pocket" && last && last.type !== "pocket" && event.t - last.t < SOUND_GAP_MS) {
      const count = last.count + 1;
      if (event.speed > last.speed) heard[heard.length - 1] = Object.assign({}, event, { t: last.t, count });
      else last.count = count;
      return;
    }
    heard.push(Object.assign({}, event, { count: 1 }));
  });
  if (heard.length <= MAX_SOUNDS) return heard;
  const least = heard
    .filter((event) => event.type !== "pocket")
    .map((event) => event.speed)
    .sort((a, b) => b - a)[MAX_SOUNDS - 1];
  return heard.filter((event) => event.type === "pocket" || event.speed >= least);
};

/**
 * onChange()            something on screen changed; read snapshot() again
 * onEvent(kind, detail) for sounds, effects and messages:
 *   shot     { seat, shot, replay }            the striker is off
 *   hit      { speed, count, x, y, a, b }      two pieces touch (speed 45..3500), `count` of them at once
 *   wall     { speed, x, y, a }
 *   pocket   { id, kind: 'w'|'b'|'q'|'s', x, y, speed }   's' is the striker
 *   outcome  { seat, outcome, state }          everything rests (see rules.js); not for a replay
 *   turn     { seat, again }                   whose turn it is now
 *   end      { winner, reason, points }
 *   and the host's other actions by their own type: start, pause, resume,
 *   rematch_offer, rematch_declined, replaced, seat, ... with the action
 * instant()             true: shots are not animated (reduced motion)
 */
const createTableFeed = ({ onChange, onEvent, now = () => Date.now(), instant = () => false } = {}) => {
  let shown = null; // the state on screen
  let queue = []; // states that wait for a shot to finish
  let playing = null; // { id, seat, shot, from, sim, startedAt, replay, local, next, outcome }
  let local = null; // our own shot the host has not confirmed yet: { shot, shots, base }
  let returning = []; // pieces on their way back to the middle
  let lastShot = null; // { from, shot, seat }
  let waiting = false; // returned pieces are still travelling
  let ids = 0;
  let disposed = false;
  const timers = new Set();

  const emit = (kind, detail) => {
    try {
      onEvent?.(kind, detail);
    } catch (_e) {}
  };
  const changed = () => {
    if (!disposed) onChange?.();
  };
  const later = (ms, fn) => {
    const timer = setTimeout(
      () => {
        timers.delete(timer);
        if (!disposed) fn();
      },
      Math.max(0, ms),
    );
    timers.add(timer);
  };
  const stopTimers = () => {
    timers.forEach((timer) => clearTimeout(timer));
    timers.clear();
  };
  const halt = () => {
    stopTimers();
    playing = null;
    returning = [];
    waiting = false;
  };

  const settle = (state, seat, outcome) => {
    const turned = shown && shown.turnSeat !== state.turnSeat;
    shown = state;
    returning = outcome.returned.map((piece) => piece.id);
    emit("outcome", { seat, outcome, state });
    if (state.status === "ended") emit("end", state.result);
    else emit("turn", { seat: state.turnSeat, again: !turned });
    if (returning.length && !instant()) {
      waiting = true;
      later(RETURN_MS, () => {
        waiting = false;
        returning = [];
        run();
        changed();
      });
    } else returning = [];
  };

  const finish = () => {
    const done = playing;
    playing = null;
    if (!done.replay) settle(done.next, done.seat, done.outcome);
    run();
    changed();
  };

  const play = (shot) => {
    const sim = shot.sim || simulate(shot.from, shot.shot, shot.seat);
    ids += 1;
    playing = Object.assign({}, shot, { id: ids, startedAt: now(), sim });
    lastShot = { from: shot.from, shot: shot.shot, seat: shot.seat };
    emit("shot", { seat: shot.seat, shot: shot.shot, replay: Boolean(shot.replay) });
    if (instant()) {
      sim.potted.forEach((id) => emit("pocket", { id, kind: kindOf(id), x: 0, y: 0, speed: 0 }));
      if (sim.striker) emit("pocket", { id: 19, kind: "s", x: 0, y: 0, speed: 0 });
      finish();
      return;
    }
    soundsOf(sim.events).forEach((event) => {
      later(event.t, () => {
        if (event.type === "pocket") {
          emit("pocket", { id: event.a, kind: event.a === 19 ? "s" : kindOf(event.a), x: event.x, y: event.y, speed: event.speed });
        } else emit(event.type, event);
      });
    });
    later(sim.duration + REST_MS, finish);
  };

  /**
   * Did the game end between these two? True however the news came: with a
   * shot, late, after a reload, or when a whole rematch was missed.
   */
  const justEnded = (before, next) =>
    Boolean(before) && before.gameId === next.gameId && next.status === "ended" && !(before.status === "ended" && before.round === next.round);

  /** Shows what is waiting, up to the next shot that has to be played out. */
  function run() {
    while (queue.length && !playing && !waiting && !disposed) {
      const next = queue.shift();
      const action = next.lastAction;
      const isNew = Boolean(action && (!shown || !shown.lastAction || action.id !== shown.lastAction.id));
      if (isNew && action.type === "shot") {
        const ours = local && local.shots === action.shots && sameShot(local.shot, action.shot);
        local = null;
        if (ours) {
          // Already seen. The host has the last word on where everything lies,
          // and on a game that has gone on for too long.
          const over = justEnded(shown, next);
          shown = next;
          if (over) emit("end", next.result);
        } else {
          play({ from: action.from, shot: action.shot, seat: action.seat, outcome: action.outcome, next });
        }
      } else {
        if (local) {
          // Something else happened first and the host can still take our shot:
          // keep showing it. In any other case the host's board is the right one.
          const open =
            next.shots === local.shots - 1 && next.status === "playing" && !next.paused && !(isNew && action.type === "start");
          if (open) {
            local.base = next; // where a refused shot goes back to
            shown = Object.assign({}, next, pick(shown));
            if (isNew) emit(action.type, action);
            continue;
          }
          local = null;
        }
        // The end itself may have been missed: say it before what came after it.
        const over = justEnded(shown, next) && !(isNew && action.type === "end");
        shown = next;
        if (!next.shots) lastShot = null; // a new game: nothing to show again
        if (over) emit("end", next.result);
        if (isNew) emit(action.type, action);
      }
    }
  }

  const pick = (state) => ({
    pieces: state.pieces,
    got: state.got,
    queen: state.queen,
    shots: state.shots,
    turnSeat: state.turnSeat,
    status: state.status,
    gameEnded: state.gameEnded,
    result: state.result,
    players: state.players,
  });

  const push = (next) => {
    if (!next || disposed) return;
    const newest = queue[queue.length - 1] || shown;
    const sameGame = Boolean(newest && newest.gameId === next.gameId && newest.epoch === next.epoch);
    if (sameGame && Number(next.version) <= Number(newest.version)) return;
    if (!sameGame) {
      // The first state, or the game was loaded again: take it as it is.
      halt();
      queue = [];
      local = null;
      const over = justEnded(shown, next);
      shown = next;
      const action = next.lastAction;
      lastShot = action && action.type === "shot" ? { from: action.from, shot: action.shot, seat: action.seat } : null;
      if (over) emit("end", next.result);
      changed();
      return;
    }
    queue.push(next);
    // Far behind (the screen was away for a while): only the newest shot is played.
    const shots = queue.filter((state) => state.lastAction && state.lastAction.type === "shot");
    if (shots.length > 3) queue = queue.slice(queue.indexOf(shots[shots.length - 1]));
    run();
    changed();
  };

  /** Our own shot (or the computer's): shown at once. False when it isn't allowed. */
  const shootLocal = (shot) => {
    if (!shown || playing || waiting || local || queue.length || shown.status !== "playing" || shown.paused) return false;
    const table = tableOf(shown);
    const seat = table.turn;
    const played = playShot(table, shot);
    if (played.error) return false;
    local = { shot, shots: played.table.shots, base: shown };
    play({
      from: shown.pieces,
      shot,
      seat,
      sim: played.sim, // worked out already; a slow phone would notice doing it twice
      outcome: played.outcome,
      next: stateAfter(shown, played.table, played.outcome),
      local: true,
    });
    changed();
    return true;
  };

  /**
   * The host refused the shot we made after `shots` others: everything goes
   * back to where it was. False when that shot isn't waiting for the host any
   * more, as after a lost connection that came back.
   */
  const rejectLocal = (shots) => {
    if (!local || (shots !== undefined && local.shots !== shots + 1)) return false;
    // Confirmed while it still rolls here.
    if (queue.some(({ lastAction }) => lastAction && lastAction.shots === local.shots && sameShot(local.shot, lastAction.shot))) return false;
    const { base } = local;
    local = null;
    if (!playing || playing.local) halt();
    lastShot = null;
    shown = base;
    run();
    changed();
    return true;
  };

  /** Shows the last shot once more. */
  const replay = () => {
    if (!lastShot || !shown || playing || waiting || local || queue.length) return false;
    play(Object.assign({}, lastShot, { replay: true }));
    changed();
    return true;
  };

  /** Jumps to the end of what is playing. */
  const skip = () => {
    if (!playing) return;
    stopTimers();
    finish();
  };

  const snapshot = () => ({
    state: shown,
    /** Where the pieces lie, or lay when the shot on screen began. */
    pieces: playing ? playing.from : shown ? shown.pieces : [],
    playing,
    returning,
    /** Nothing moves and the host agrees with what is on screen: a player may act. */
    settled: Boolean(shown) && !playing && !waiting && !local && !queue.length,
    canReplay: Boolean(lastShot) && !playing && !waiting && !local && !queue.length,
  });

  const dispose = () => {
    disposed = true;
    stopTimers();
  };

  /** The newest state there is, also when it still waits for a shot to end. */
  const getLatest = () => queue[queue.length - 1] || shown;

  return { push, shootLocal, rejectLocal, replay, skip, snapshot, dispose, getState: () => shown, getLatest };
};

module.exports = { REST_MS, RETURN_MS, createTableFeed, soundsOf, tableOf };
