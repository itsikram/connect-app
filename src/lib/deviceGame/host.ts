// Games that need no second phone and no internet: against the computer, or two
// people passing this phone. The same rules the server uses run here, and the
// screen talks to them with the same three calls (emit with an answer, on,
// off), so a board does not care where its game lives.
//
// The games are kept on this phone, one list per account.
import type { LanGame } from '../ludo/lan/session';

/** The parts of a game's rules (core.js of chess and carrom, Ludo's gameHost.ts) used here. */
export interface DeviceCore {
  handle(action: string, profileId: string, payload?: any, ctx?: { socketId?: string }): any;
  has(gameId: string): boolean;
  restore(record: any): any;
  toRecord(game: any): any;
  savedSummary(record: any, profileId: string): any;
}

export interface DeviceCoreOptions {
  emit: (target: string, event: string, payload: any) => void;
  hooks: { save: (game: any) => void; removed: (game: any) => void };
  newGameId: () => string;
}

export interface DeviceGame {
  game: Pick<LanGame, 'prefix' | 'opens' | 'actions'>;
  /** Start of the ids of games that live here. No other kind of game id begins with it. */
  idPrefix: string;
  createCore: (options: DeviceCoreOptions) => DeviceCore;
}

export interface DeviceStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<unknown>;
}

type Ack = (result: any) => void;
type Listener = (...args: any[]) => void;

const SAVE_MS = 250;
const MAX_GAMES = 30;
const HERE = 'this-phone'; // the one "connection" there is

const str = (value: any) => (value == null ? '' : String(value));

/** Whether everyone in a new game sits at this phone. Ludo lists the other seats, chess and carrom one opponent. */
export const isDeviceSetup = (setup: any) => {
  const kinds = Array.isArray(setup?.seats) ? setup.seats.map((s: any) => s?.kind) : [setup?.opponent?.kind];
  return kinds.length > 0 && kinds.every((kind: any) => kind === 'bot' || kind === 'local');
};

export const createDeviceGames = ({ spec, storage }: { spec: DeviceGame; storage: DeviceStorage }) => {
  const { game, idPrefix } = spec;
  const listeners = new Map<string, Set<Listener>>();
  const isMine = (gameId?: string | null) => str(gameId).startsWith(idPrefix);

  let owner = ''; // the account these games belong to
  let core: DeviceCore | null = null;
  let records = new Map<string, any>();
  let loading: Promise<void> = Promise.resolve();
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<unknown> = Promise.resolve();

  const keyOf = (profileId: string) => `@connect/device-games:${game.prefix}:${profileId}`;

  const deliver = (event: string, payload: any) => {
    [...(listeners.get(event) || [])].forEach((fn) => {
      try {
        fn(payload);
      } catch {}
    });
  };
  // As with a socket, an event reaches the screen after the call that caused it.
  const later = (fn: () => void) => {
    Promise.resolve().then(fn);
  };

  // ---------------------------------------------------------------- saving

  const flush = (): Promise<unknown> => {
    if (saveTimer) clearTimeout(saveTimer);
    else return writing;
    saveTimer = null;
    const key = keyOf(owner);
    const text = JSON.stringify([...records.values()]);
    writing = writing.then(() => storage.setItem(key, text)).catch(() => {});
    return writing;
  };
  const saveSoon = () => {
    if (!saveTimer) saveTimer = setTimeout(flush, SAVE_MS);
  };
  const listChanged = () => later(() => deliver(`${game.prefix}:device-games`, {}));

  const open = (profileId: string) => {
    if (profileId === owner) return loading;
    void flush();
    owner = profileId;
    records = new Map();
    const mine = records;
    const id = () => `${idPrefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const next: DeviceCore = spec.createCore({
      emit: (_target, event, payload) => later(() => core === next && deliver(event, payload)),
      newGameId: id,
      hooks: {
        save: (g) => {
          if (core !== next) return;
          const record = next.toRecord(g);
          const isNew = !mine.has(record.gameId);
          mine.set(record.gameId, record);
          saveSoon();
          if (isNew) listChanged();
        },
        removed: (g) => {
          if (core !== next) return;
          mine.delete(str(g?.gameId));
          saveSoon();
          listChanged();
        },
      },
    });
    core = next;
    loading = storage
      .getItem(keyOf(profileId))
      .then((text) => {
        const saved = JSON.parse(text || '[]');
        (Array.isArray(saved) ? saved : []).forEach((record: any) => {
          if (isMine(record?.gameId) && str(record.host) === profileId && !record.ended && !mine.has(record.gameId)) mine.set(record.gameId, record);
        });
      })
      .catch(() => {});
    return loading;
  };

  // Puts a saved game back on the board. One that cannot be read counts as not found.
  const wake = (gameId: string) => {
    if (!core || core.has(gameId)) return;
    const record = records.get(gameId);
    if (!record) return;
    try {
      core.restore(record);
    } catch {}
  };

  const summaries = () =>
    [...records.values()]
      .filter((record) => !record.ended)
      .map((record) => {
        try {
          return core!.savedSummary(record, owner);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  // --------------------------------------------------------------- playing

  const dispatch = (event: string, payload: any): any => {
    const host = core!;
    const name = event.startsWith(`${game.prefix}:`) ? event.slice(game.prefix.length + 1) : '';
    const gameId = str(payload?.gameId);
    const call = (action: string) => {
      wake(gameId);
      return host.handle(action, owner, { ...(payload || {}), gameId }, { socketId: HERE });
    };
    if (name === 'create') {
      if (!isDeviceSetup(payload)) return { ok: false, error: 'bad_request', message: 'This game needs a second phone.' };
      const open = [...records.values()].filter((record) => !record.ended);
      if (open.length >= MAX_GAMES) {
        return { ok: false, error: 'too_many_games', message: 'You have too many open games. Finish or delete some first.' };
      }
      return host.handle('create', owner, payload || {}, { socketId: HERE });
    }
    if (!gameId) return { ok: false, error: 'bad_request' };
    if (name === 'ping') {
      call('presence');
      return { serverTs: Date.now() };
    }
    if (name === 'leave') {
      const result = call('leave');
      // A game that could not be opened leaves the list all the same.
      if (records.delete(gameId)) {
        saveSoon();
        listChanged();
      }
      return result;
    }
    if (name === 'board:closed') return call('away');
    const action = game.opens[name] || game.actions[name];
    if (!action) return { ok: false, error: 'unknown_action' };
    const result = call(action);
    if (game.opens[name] && result?.ok && result.state) later(() => deliver(`${game.prefix}:state`, result.state));
    return result;
  };

  const emit = (event: string, payload: any, ack?: Ack) => {
    if (!owner) {
      ack?.({ ok: false, error: 'auth', message: 'Sign in to play.' });
      return;
    }
    loading.then(() => {
      let result: any;
      try {
        result = dispatch(event, payload);
      } catch {
        result = { ok: false, error: 'failed', message: 'Something went wrong. Try again.' };
      }
      ack?.(result);
    });
  };

  return {
    isMine,
    /** Whose games these are. Call it before anything else; another account closes the first one's. */
    open,
    emit,
    on: (event: string, fn: Listener) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    },
    off: (event: string, fn?: Listener) => {
      if (fn) listeners.get(event)?.delete(fn);
      else listeners.delete(event);
      if (!listeners.get(event)?.size) listeners.delete(event);
    },
    /** The saved games, newest first. */
    list: async () => {
      await loading;
      return core ? summaries() : [];
    },
    /** Writes what is waiting now: the app may be closed next. */
    flush,
  };
};

export type DeviceGames = ReturnType<typeof createDeviceGames>;
