# Chor Police, Call Break and 8 Ball Pool in the app

One shell for the three games. Each game gives it a table component.

## Three ways to the host of a game
`link.ts` picks one by the game id; all answer the same events (`<key>:...`).

| Game id | Host | Internet |
|---|---|---|
| `dev-<key>-…` | the table on this phone (`device.js`): computer, Pass and play | none |
| `lanpo-`, `lancb-`, `lanpl-` | a phone nearby (`lan.ts` on `../ludo/lan`) | none |
| anything else | the Connect server (socket) | needed |

Saved device games are under `parlor.games.<key>`, kept per account (`lib/accountData.ts`).

## Shared files
`core.js`, `police.js`, `callbreak.js`, `pool.js`, `poolPhysics.js`, `device.js`, `poolBot.js`,
`cards.js`, `words.js`, `sounds.js` are copies: edit the originals and run
`node scripts/sync-parlor.js` (`--check` only reports). Then, if `sounds.js` changed,
`node scripts/generate-parlor-sounds.mjs`. 8 Ball Pool has its sounds with Carrom's in
`src/lib/gameSounds`: `node scripts/generate-game-sounds.js`.

## The pool table
`PoolTable.tsx` is a placeholder. The real table replaces it and keeps the name
`PoolTable` and the type `React.FC<TableProps<PoolView>>` (`types.ts`). The shell draws the
header, waiting room, pause, lost connection, result card and the Give up button.

| Prop | What it is |
|---|---|
| `state` | the whole viewer state: players, `mode`, `mySeat`, `mySeats`, `turnSeat`, `lastAction` (its `event` is the last shot), `paused`, `result` |
| `match` | `state.match`: `seq`, `phase`, `turn`, `balls`, `groups`, `need`, `mustCall`, `inHand`, `shots`, `winner`, `reason` |
| `width`, `height` | the room for the table. It must fit: the page does not scroll |
| `names` | first names by seat |
| `viewSeat`, `handSeat` | the player's own seat (pool has nothing hidden) |
| `actingSeat` | the seat this phone may shoot or choose for now, else null. In Pass and play both seats are this phone's |
| `ready` | a move may be sent: connected, running, not paused |
| `botSeat`, `botLevel` | the computer's turn that THIS phone has to work out (`poolBot.js`: `chooseMove`, `thinkAhead`) and send with `onMove`; null otherwise |
| `onMove(move)` | sends `{type:'shot', ...integers}` or `{type:'choose', ...}` with the match's `seq`; resolves `{ok, error?, message?}`. Errors are already shown |
| `sendAim(aim)` | shows the other player where this one aims (many a second; some are dropped). Does nothing harmful on a device table |
| `onAim(listener)` | gets `{seat, seq, aim}` from the other player; returns the stop function |
| `play(name)` | `cue, hit, wall, pocket, foul, turn, start, win, lose, click, error`. The shell plays `start`, `turn`, `win`, `lose` itself |
| `reduceMotion` | no animation: put the balls where they end |

The table is remounted when a new game starts (`key` is `epoch.round`). Android's back gesture
cannot be stopped; on iPhone the swipe back is off while a pool table is open.
