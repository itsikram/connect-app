// Ben, the second player, without a screen: talks to the test server like a phone does and answers on stdin commands.
//   {"do":"create"} | accept | aim | shoot | nudge... one JSON per line; prints what it hears.
const { io } = require(process.env.SRV + '/node_modules/socket.io/client-dist/socket.io.js'); const bot = require('./bot/bot.js');
const s = io('http://127.0.0.1:4465', { query: { profile: 'b'.repeat(24) }, transports: ['websocket'] }); let game = null, aims = 0, lastAim = null;
const out = (o) => console.log(JSON.stringify(o)); const ask = (e, p = {}) => new Promise((d) => { const t = setTimeout(() => d({ ok: false, error: 'no answer' }), 8000); s.emit(e, p, (a) => { clearTimeout(t); d(a); }); });
s.on('connect', () => out({ up: true })); s.on('carrom:invite', (i) => { game = game || i.gameId; out({ invited: i.gameId, by: i.host && i.host.name, variant: i.variant }); });
s.on('carrom:aim', (a) => { aims += 1; lastAim = a; }); s.on('carrom:state', (m) => { const st = m.state || m; if (st.lastAction) out({ heard: st.lastAction.type, shots: st.shots, status: st.status }); });
setInterval(() => game && s.emit('carrom:ping', { gameId: game }, () => {}), 4000);
require('readline').createInterface({ input: process.stdin }).on('line', async (l) => {
  const c = JSON.parse(l); let r;
  if (c.do === 'accept') { r = await ask('carrom:accept', { gameId: game }); if (!r.ok) r = await ask('carrom:join', { gameId: game }); }
  else if (c.do === 'invite') { r = await ask('carrom:create', { opponent: { kind: 'invite', profileId: 'a'.repeat(24) }, color: 'w', variant: c.variant || 'classic', host: { name: 'Ben Test' } }); game = r.gameId || game; }
  else if (c.do === 'aims') r = { aims, lastAim };
  else if (c.do === 'shoot') { const { state } = await ask('carrom:state:get', { gameId: game }); const shot = c.shot || { x: 500, dx: 900, dy: 9959, power: 700 };
    for (const p of [200, 450, 700]) { s.emit('carrom:aim', { gameId: game, x: shot.x, dx: shot.dx, dy: shot.dy, power: p }); await new Promise((d) => setTimeout(d, 260)); }
    if (c.hold) await new Promise((d) => setTimeout(d, c.hold)); r = await ask('carrom:shoot', { gameId: game, shots: state.shots, ...shot }); }
  else r = await ask(c.do, { gameId: game, ...(c.with || {}) });
  out({ answer: c.do, ok: r.ok, error: r.error, message: r.message, aims: r.aims, lastAim: r.lastAim });
});
