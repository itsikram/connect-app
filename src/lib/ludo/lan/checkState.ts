// What another phone sends is only drawn when it has the shape of a game: a
// text or a list in the wrong place would end the app on the guest's phone.

const STATUSES = ['lobby', 'playing', 'ended'];
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{1,16})$/i;

const isObject = (value: any) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isNumber = (value: any, min: number, max: number) => typeof value === 'number' && value >= min && value <= max;
const isInt = (value: any, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
const isText = (value: any, max: number) => typeof value === 'string' && value.length <= max;
/** Not there, or fine. */
const maybe = (value: any, check: (value: any) => boolean) => value == null || check(value);
const isList = (value: any, max: number, check: (value: any) => boolean) => Array.isArray(value) && value.length <= max && value.every(check);

const MAX_PICTURE = 16384; // what the hosts of the games let through

const isPerson = (one: any) =>
  isObject(one) &&
  maybe(one.name, (v) => isText(v, 200)) &&
  maybe(one.color, (v) => isText(v, 16) && COLOR.test(v)) &&
  maybe(one.colorName, (v) => isText(v, 40)) &&
  maybe(one.avatar, (v) => isText(v, MAX_PICTURE)) &&
  maybe(one.cover, (v) => isText(v, MAX_PICTURE)) &&
  maybe(one.profileId, (v) => isText(v, 200)) &&
  maybe(one.rank, (v) => isInt(v, 0, 8));

/** Holds for every game: who plays, and how far it is. */
export const isGameState = (state: any): boolean =>
  isObject(state) &&
  isText(state.gameId, 100) &&
  STATUSES.includes(state.status) &&
  maybe(state.hostId, (v) => isText(v, 200)) &&
  maybe(state.pausedBy, isPerson) &&
  isList(state.players, 4, (player) => isPerson(player) && isText(player.kind, 16));

const SEAT = 3;
const isLudoAction = (action: any) =>
  isObject(action) &&
  isText(action.type, 40) &&
  ['seat', 'piece'].every((key) => maybe(action[key], (v) => isInt(v, 0, SEAT))) &&
  // Every step from one to the other is drawn, so these need an end.
  ['from', 'to', 'value', 'dice'].every((key) => maybe(action[key], (v) => isInt(v, -1, 1000))) &&
  maybe(action.captures, (v) => isList(v, 16, (hit) => isObject(hit) && isInt(hit.seat, 0, SEAT) && isInt(hit.piece, 0, SEAT)));

export const isLudoState = (state: any): boolean =>
  isGameState(state) &&
  isInt(state.playerCount, 2, 4) &&
  state.players.length === state.playerCount &&
  state.players.every(
    (player: any) =>
      isText(player.name, 200) &&
      isText(player.color, 16) &&
      maybe(player.level, isWord) &&
      Array.isArray(player.pieces) &&
      player.pieces.length === 4 &&
      player.pieces.every((piece: any) => isObject(piece) && isNumber(piece.steps, -1, 1000)),
  ) &&
  isInt(state.currentPlayer, 0, SEAT) &&
  isInt(state.diceValue, 0, 6) &&
  isNumber(state.maxSteps, 1, 1000) &&
  isNumber(state.pathLength, 1, 1000) &&
  maybe(state.stepMs, (v) => isNumber(v, 0, 5000)) &&
  isNumber(state.version, 0, Number.MAX_SAFE_INTEGER) &&
  isList(state.movable, 4, (v) => isInt(v, 0, SEAT)) &&
  isList(state.winners, 4, isPerson) &&
  isList(state.standings, 4, isPerson) &&
  maybe(state.lastAction, isLudoAction);

// Chess and carrom: two players, one side each, and the same offers and score.
const isSeat = (value: any) => isInt(value, 0, 1);
const isOffer = (value: any) => isObject(value) && isSeat(value.seat);
const isWord = (value: any) => isText(value, 40);
const isTableGame = (state: any): boolean =>
  isGameState(state) &&
  state.players.length === 2 &&
  state.players.every(
    (player: any) =>
      isText(player.name, 200) &&
      ['w', 'b'].includes(player.color) &&
      maybe(player.level, isWord) &&
      maybe(player.invited, (v) => isPerson(v)),
  ) &&
  isNumber(state.version, 0, Number.MAX_SAFE_INTEGER) &&
  isInt(state.round, 0, 1e6) &&
  isWord(state.mode) &&
  maybe(state.turnSeat, (v) => isInt(v, -1, 1)) &&
  ['drawOffer', 'takeback', 'rematch'].every((key) => maybe(state[key], isOffer)) &&
  isObject(state.score) &&
  isInt(state.score.draws, 0, 1e6) &&
  isList(state.score.wins, 2, (v) => isInt(v, 0, 1e6)) &&
  state.score.wins.length === 2 &&
  maybe(state.result, (v) => isObject(v) && isWord(v.reason) && maybe(v.points, (n) => isInt(n, 0, 1e6))) &&
  maybe(state.lastAction, (v) => isObject(v) && isWord(v.type) && maybe(v.seat, isSeat));

const isStep = (move: any) => isObject(move) && isText(move.from, 2) && isText(move.to, 2);

/** `isPosition` says whether chess can read the text of a position. */
export const isChessState = (state: any, isPosition: (fen: string) => boolean): boolean =>
  isTableGame(state) &&
  isText(state.fen, 100) &&
  isPosition(state.fen) &&
  ['w', 'b'].includes(state.turn) &&
  isInt(state.ply, 0, 5000) &&
  isList(state.moves, 5000, (san) => isText(san, 12)) &&
  maybe(state.lastMove, isStep) &&
  maybe(state.result?.winner, (v) => ['w', 'b'].includes(v)) &&
  (state.lastAction?.type !== 'move' ||
    (isStep(state.lastAction) && ['piece', 'color', 'san', 'captured', 'promotion'].every((key) => maybe(state.lastAction[key], isWord))));

const PIECES = 19; // on a carrom board, the queen among them; the striker comes after them
const isPlace = (value: any) => isNumber(value, -500, 1500);
const isSpot = (value: any) => Array.isArray(value) && value.length === 2 && value.every(isPlace);
const isBoard = (value: any) => isList(value, PIECES, (spot) => spot === null || isSpot(spot)) && value.length === PIECES;
const isPieceId = (value: any) => isInt(value, 0, PIECES);

const isShotOutcome = (one: any) =>
  isObject(one) &&
  isList(one.potted, PIECES + 1, isPieceId) &&
  isList(one.returned, PIECES + 1, (piece) => isObject(piece) && isPieceId(piece.id) && isPlace(piece.x) && isPlace(piece.y)) &&
  ['queen', 'foul', 'reason'].every((key) => maybe(one[key], isWord)) &&
  maybe(one.winner, isSeat);

/** `isShot` says whether the physics can play the shot out. */
export const isCarromState = (state: any, isShot: (from: any, seat: number, shot: any) => boolean): boolean =>
  isTableGame(state) &&
  isWord(state.variant) &&
  isBoard(state.pieces) &&
  isList(state.got, 2, (ids) => isList(ids, PIECES, isPieceId)) &&
  state.got.length === 2 &&
  isObject(state.queen) &&
  isWord(state.queen.at) &&
  maybe(state.queen.seat, isSeat) &&
  isInt(state.shots, 0, 1e6) &&
  state.players.every((player: any) => isInt(player.score, 0, 1000) && maybe(player.left, (v) => isInt(v, 0, PIECES))) &&
  maybe(state.result?.winner, isSeat) &&
  (state.lastAction?.type !== 'shot' ||
    (isSeat(state.lastAction.seat) &&
      isBoard(state.lastAction.from) &&
      isShot(state.lastAction.from, state.lastAction.seat, state.lastAction.shot) &&
      isShotOutcome(state.lastAction.outcome)));

/** The other events of a game carry only words, numbers and yes or no. */
export const isPlainEvent = (payload: any): boolean =>
  isObject(payload) &&
  Object.values(payload).every((value) => value === null || typeof value === 'number' || typeof value === 'boolean' || isText(value, 200));

/** Where the other player holds the striker, while they aim. */
export const isAiming = (payload: any): boolean =>
  isPlainEvent(payload) && isPlace(payload.x) && ['dx', 'dy', 'power'].every((key) => maybe(payload[key], (v) => isNumber(v, -1e6, 1e6)));

// Chor Police, Call Break and 8 Ball Pool (src/lib/parlor): up to four seats,
// and a match made for this player, or none in the waiting room.
const SEATS: Record<string, number> = { police: 4, callbreak: 4, pool: 2 };
const isSeat4 = (value: any) => isInt(value, 0, 3);
const isFour = (value: any, check: (value: any) => boolean) => Array.isArray(value) && value.length === 4 && value.every(check);
const isCard = (value: any) => isInt(value, 0, 51);
const isCount = (value: any) => isInt(value, -100000, 1000000);
const isChit = (value: any) => ['babu', 'police', 'dakat', 'chor'].includes(value);
const isTrick = (value: any) => isList(value, 4, (one) => isObject(one) && isSeat4(one.seat) && isCard(one.card));
const isHistory = (value: any) => isList(value, 20, (points) => isFour(points, isCount));

const MATCHES: Record<string, (match: any) => boolean> = {
  police: (m) =>
    ['guess', 'reveal', 'over'].includes(m.phase) &&
    isInt(m.round, 1, 20) &&
    isInt(m.rounds, 1, 20) &&
    isFour(m.chits, (chit) => chit === null || isChit(chit)) &&
    isSeat4(m.police) &&
    isSeat4(m.babu) &&
    isFour(m.totals, isCount) &&
    isHistory(m.history) &&
    maybe(m.last, (l) => isObject(l) && isSeat4(l.police) && isSeat4(l.guess) && isFour(l.chits, isChit) && isFour(l.points, isCount)),
  callbreak: (m) =>
    ['bid', 'play', 'roundEnd', 'over'].includes(m.phase) &&
    isInt(m.round, 1, 20) &&
    isInt(m.rounds, 1, 20) &&
    isSeat4(m.dealer) &&
    maybe(m.turn, isSeat4) &&
    isFour(m.hands, (hand) => hand === null || isList(hand, 13, isCard)) &&
    isFour(m.counts, (n) => isInt(n, 0, 13)) &&
    isFour(m.bids, (bid) => bid === null || isInt(bid, 1, 13)) &&
    isFour(m.tricks, (n) => isInt(n, 0, 13)) &&
    isObject(m.trick) &&
    isTrick(m.trick.cards) &&
    maybe(m.lastTrick, (t) => isObject(t) && isSeat4(t.winner) && isTrick(t.cards)) &&
    isList(m.legal, 13, isCard) &&
    maybe(m.played, (cards) => isList(cards, 52, (one) => isObject(one) && isSeat4(one.seat) && isCard(one.card))) &&
    isFour(m.totals, isCount) &&
    isHistory(m.history),
  pool: (m) =>
    ['break', 'choose', 'play', 'over'].includes(m.phase) &&
    isSeat(m.turn) &&
    Array.isArray(m.balls) &&
    m.balls.length === 16 &&
    m.balls.every((spot: any) => spot === null || (Array.isArray(spot) && spot.length === 2 && spot.every((n) => isNumber(n, -1e5, 1e5)))) &&
    isList(m.groups, 2, (g) => g === null || isWord(g)) &&
    isList(m.need, 2, isWord),
};

const isParlorAction = (action: any) =>
  isObject(action) && isWord(action.type) && maybe(action.seat, isSeat4) && maybe(action.event, (e) => isObject(e) && isWord(e.type));

export const isParlorState = (key: string, state: any): boolean =>
  isGameState(state) &&
  state.players.length === SEATS[key] &&
  state.players.every((player: any) => isText(player.name, 200) && maybe(player.level, isWord) && maybe(player.invited, isPerson)) &&
  isNumber(state.version, 0, Number.MAX_SAFE_INTEGER) &&
  isWord(state.epoch) &&
  isWord(state.mode) &&
  isObject(state.options) &&
  isInt(state.mySeat, -1, 3) &&
  isList(state.mySeats, 4, isSeat4) &&
  maybe(state.turnSeat, isSeat4) &&
  isList(state.wins, 4, isCount) &&
  maybe(state.rematch, (offer) => isObject(offer) && isList(offer.seats, 4, isSeat4)) &&
  maybe(state.result, (r) => isObject(r) && isWord(r.reason) && maybe(r.winner, isSeat4) && maybe(r.winners, (w) => isList(w, 4, isSeat4)) && isList(r.scores, 4, isCount)) &&
  maybe(state.lastAction, isParlorAction) &&
  (state.match === null ? state.status === 'lobby' : isObject(state.match) && isInt(state.match.seq, 0, Number.MAX_SAFE_INTEGER) && MATCHES[key](state.match));

const text = (value: any, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const count = (value: any, max: number) => (isInt(value, 0, max) ? value : 0);

/** A match as another phone describes it, for the list of games nearby; null when it is not one. */
export const cleanRoom = (room: any) => {
  if (!isObject(room) || !isText(room.gameId, 100) || !STATUSES.includes(room.status)) return null;
  const players = (Array.isArray(room.players) ? room.players.slice(0, 4) : []).filter(isObject);
  return {
    gameId: room.gameId as string,
    status: room.status as 'lobby' | 'playing' | 'ended',
    playerCount: count(room.playerCount, 4) || 2,
    joined: count(room.joined, 4),
    open: count(room.open, 4),
    hostName: text(room.hostName, 80) || 'Player',
    hostAvatar: text(room.hostAvatar, 4096) || null,
    member: room.member === true,
    players: players.map((player: any) => ({
      kind: text(player.kind, 16),
      name: text(player.name, 80),
      color: isText(player.color, 16) && COLOR.test(player.color) ? (player.color as string) : '#888888',
    })),
  };
};
