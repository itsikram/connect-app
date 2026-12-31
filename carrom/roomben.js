// Ben for the rooms: one JSON command a line on stdin, { event, payload } → the server's answer. Tells also what happens in his games.
const { io } = require(process.env.SRV + '/node_modules/socket.io/client-dist/socket.io.js');
const s = io('http://127.0.0.1:4465', { query: { profile: 'b'.repeat(24) }, transports: ['websocket'] }); const out = (o) => console.log(JSON.stringify(o));
s.on('connect', () => out({ up: true })); const seen = {}, live = new Set();
for (const g of ['ludo', 'chess', 'carrom', 'pool']) s.on(`${g}:state`, (x) => { if (seen[x.gameId] !== x.status) { seen[x.gameId] = x.status; out({ status: x.status, game: g, gameId: x.gameId }); } live.add(`${g} ${x.gameId}`); });
setInterval(() => { for (const x of live) { const [g, gameId] = x.split(' '); s.emit(`${g}:ping`, { gameId }, () => {}); } }, 4000);
require('readline').createInterface({ input: process.stdin }).on('line', (l) => { const { n, event, payload } = JSON.parse(l); const t = setTimeout(() => out({ n, answer: { ok: false, error: 'no answer' } }), 8000); s.emit(event, payload, (a) => { clearTimeout(t); const { state, ...rest } = a || {}; out({ n, answer: rest }); }); });
