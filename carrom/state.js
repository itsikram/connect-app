// What the stand-in server knows about the newest carrom game: node state.js -> JSON on one line
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const { io } = require(process.env.SRV + '/node_modules/socket.io/client-dist/socket.io.js');
const s = io('http://127.0.0.1:4465', { query: { profile: (process.argv[2] || 'a').repeat(24) }, transports: ['websocket'], rejectUnauthorized: false });
const ask = (e, p = {}) => new Promise((d) => s.emit(e, p, d));
setTimeout(() => { console.log('{"error":"no answer"}'); process.exit(1); }, 9000);
s.on('connect_error', (e) => console.error(e.message));
s.on('connect', async () => {
  const { games = [] } = await ask('carrom:games:get');
  const game = games.sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (!game) { console.log('{"error":"no game"}'); process.exit(1); }
  // Asking for the state does not take the seat's place on the board.
  const { state } = await ask('carrom:state:get', { gameId: game.gameId });
  console.log(JSON.stringify({ gameId: game.gameId, shots: state.shots, turnSeat: state.turnSeat, status: state.status, paused: state.paused, round: state.round, pieces: state.pieces, mode: state.mode, lastAction: state.lastAction && { ...state.lastAction, from: undefined } }));
  process.exit(0);
});
