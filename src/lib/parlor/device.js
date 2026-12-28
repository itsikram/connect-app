// Games against the computer and Pass & play: the table host (./core.js) runs on
// this device, so they need no internet at all. It talks like the server does
// (same events, same answers), so a screen does not care which one it has.
//
// Identical copy: expo-connect-app/src/lib/parlor/device.js. No object spread
// (the website's build loses the exports of a CommonJS file that uses it).
"use strict";

const { createTableCore } = require("./core");

const KEPT = 12; // unfinished games of one kind that stay saved
const FOREVER = 1e15;

// Event name (after `<key>:`) -> the core's action.
const ACTIONS = {
  join: "join",
  accept: "accept",
  "state:get": "state",
  "invites:dismiss": "decline",
  invite: "invite",
  reinvite: "reinvite",
  start: "start",
  move: "move",
  aim: "aim",
  resign: "resign",
  answer: "answer",
  rematch: "rematch",
  restart: "restart",
  pause: "pause",
  resume: "resume",
  "replace:bot": "replaceBot",
  "seat:update": "updateSeat",
  leave: "leave",
  "board:closed": "away",
};
const OPENS = ["join", "accept", "state:get"];

const deviceGameId = (key) => `dev-${key}-`;
const isDeviceGame = (gameId) => String(gameId || "").startsWith("dev-");

/**
 * game      the game's definition
 * profileId who is playing on this device (any stable id when signed out)
 * storage   { load(): records | Promise<records>, save(records) } for this account and game
 */
function createDeviceTable({ game, profileId, storage, now = () => Date.now(), random = Math.random, timings = {} }) {
  const me = String(profileId || "device-player");
  const listeners = new Map();
  const records = new Map(); // gameId -> record
  let timer = null;
  const open = new Set(); // boards being looked at

  const later = (fn) => {
    Promise.resolve().then(() => {
      try {
        fn();
      } catch (_e) {}
    });
  };
  const deliver = (event, payload) => {
    const set = listeners.get(event);
    if (!set) return;
    later(() => [...set].forEach((fn) => fn(payload)));
  };

  const persist = () => {
    const list = [...records.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    const unfinished = list.filter((r) => !r.ended).slice(0, KEPT);
    const ended = list.filter((r) => r.ended).slice(0, 2);
    records.clear();
    unfinished.concat(ended).forEach((r) => records.set(r.gameId, r));
    try {
      const done = storage.save([...records.values()]);
      if (done && done.catch) done.catch(() => {});
    } catch (_e) {}
  };

  const core = createTableCore({
    game,
    now,
    random,
    newGameId: () => `${deviceGameId(game.key)}${now().toString(36)}${Math.floor(random() * 1e9).toString(36)}`,
    timings: Object.assign({ presenceTtlMs: FOREVER }, timings),
    emit: (target, event, payload) => {
      // One person: everything sent to them or to a board is for this screen.
      if (target === `user_${me}` || target.startsWith(`${game.key}_`)) deliver(event, payload);
    },
    hooks: {
      save: (g) => {
        records.set(g.gameId, core.toRecord(g));
        persist();
      },
      removed: (g) => {
        records.delete(g.gameId);
        persist();
      },
    },
  });

  const loaded = Promise.resolve()
    .then(() => storage.load())
    .then((list) => {
      (Array.isArray(list) ? list : []).forEach((r) => {
        if (r && r.gameId && r.data && !records.has(r.gameId)) records.set(r.gameId, r);
      });
    })
    .catch(() => {});

  const stopTicking = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  const watch = (gameId, on) => {
    if (on) open.add(gameId);
    else open.delete(gameId);
    if (!open.size) stopTicking();
    else if (!timer) {
      timer = setInterval(() => core.tick(), core.timings.tickMs);
      if (timer && timer.unref) timer.unref();
    }
  };

  const bring = (gameId) => {
    if (!core.has(gameId) && records.has(gameId)) core.restore(records.get(gameId));
  };

  const listGames = () =>
    [...records.values()]
      .filter((r) => !r.ended)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((r) => Object.assign(core.savedSummary(r, me), { device: true }));

  const run = (event, payload) => {
    const name = event.startsWith(`${game.key}:`) ? event.slice(game.key.length + 1) : "";
    const body = payload || {};
    const gameId = String(body.gameId || "");
    const ctx = { socketId: "device" };
    if (name === "ping") {
      if (gameId) core.handle("presence", me, { gameId }, ctx);
      return { serverTs: now() };
    }
    if (name === "games:get") {
      const games = listGames();
      deliver(`${game.key}:games`, { games });
      return { ok: true, games };
    }
    if (name === "invites:get") return { ok: true, invites: [] };
    if (name === "create") {
      const result = core.handle("create", me, body, ctx);
      if (result.ok) {
        watch(result.gameId, true);
        deliver(`${game.key}:state`, result.state);
      }
      return result;
    }
    const action = ACTIONS[name];
    if (!action) return { ok: false, error: "unknown_action" };
    bring(gameId);
    const result = core.handle(action, me, body, ctx);
    if (OPENS.includes(name)) {
      if (result.ok) {
        watch(gameId, true);
        deliver(`${game.key}:state`, result.state);
      } else if (result.error === "not_found") {
        deliver(`${game.key}:game:removed`, { gameId, reason: "not_found", serverTs: now() });
      }
    }
    if (name === "board:closed" || name === "leave") watch(gameId, false);
    // A saved game that was deleted without ever being opened.
    if (name === "leave" && records.has(gameId) && !core.has(gameId)) {
      records.delete(gameId);
      persist();
    }
    return result;
  };

  return {
    isConnected: true,
    device: true,
    /** The same shape as a socket's emit: answers through `ack`, never throws. */
    emit(event, payload, ack) {
      const data = typeof payload === "function" ? {} : payload;
      const answer = typeof payload === "function" ? payload : ack;
      loaded.then(() => {
        let result;
        try {
          result = run(event, data);
        } catch (_e) {
          result = { ok: false, error: "server_error", message: "Something went wrong. Try again." };
        }
        if (answer) later(() => answer(result));
      });
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
    },
    off(event, fn) {
      if (!fn) listeners.delete(event);
      else if (listeners.has(event)) listeners.get(event).delete(fn);
    },
    /** Stops the clock; saved games stay. */
    close() {
      open.clear();
      stopTicking();
    },
    ready: loaded,
  };
}

module.exports = { createDeviceTable, isDeviceGame, deviceGameId };
