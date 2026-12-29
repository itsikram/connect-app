// Ben on another phone in the same network: the app's own nearby code over real TCP.   node near.js guest|host      one JSON per line in, what happens out.
const L = require('./lan.cjs'); const role = process.argv[2]; const BEN = { profileId: 'b'.repeat(24), name: 'Ben Test' }; const out = (o) => console.log(JSON.stringify(o));
const s = L.createLanSession({ native: L.createFakeLanNative({ bindIp: '127.0.0.1', only: ['127.0.0.1'] }), addresses: async () => [{ ip: role === 'guest' ? '127.0.0.4' : '127.0.0.40', prefix: 24 }], game: L.CARROM_LAN });
let last = null, game = null, aims = 0; const ask = (e, p = {}) => new Promise((d) => { const t = setTimeout(() => d({ ok: false, error: 'no answer' }), 8000); s.emit(e, p, (a) => { clearTimeout(t); d(a || {}); }); });
const brief = (x) => ({ gameId: x.gameId, shots: x.shots, turnSeat: x.turnSeat, status: x.status, paused: x.paused, round: x.round, pieces: x.pieces, variant: x.variant, seats: x.players.map((p) => `${p.name}/${p.kind}/${p.online ? 'here' : 'away'}`), result: x.result });
s.on('carrom:state', (m) => { last = m.state || m; }); s.on('carrom:aim', () => { aims += 1; }); s.on('carrom:game:removed', () => out({ removed: true }));
setInterval(() => game && s.emit('carrom:ping', { gameId: game }, () => {}), 4000);
(async () => {
  if (role === 'host') { const r = await s.hostGame(BEN, { opponent: { kind: 'open' }, variant: 'classic', color: 'w' }); game = r.gameId; out({ hosting: r.ok, port: s.getStatus().port, code: s.getStatus().code }); if (r.ok) await ask('carrom:join', { gameId: game }); return; }
  for (let i = 0; i < 40; i++) {
    const { rooms } = await s.findRooms(BEN); if (!rooms.length) { await new Promise((d) => setTimeout(d, 1500)); continue; }
    const j = await s.joinRoom(BEN, rooms[0]); game = rooms[0].gameId; await ask('carrom:join', { gameId: game }); const a = await ask('carrom:accept', { gameId: game }); return out({ seated: Boolean(j.ok && a.ok), room: rooms[0].hostName, open: rooms[0].open });
  }
  out({ seated: false });
})();
require('readline').createInterface({ input: process.stdin }).on('line', async (l) => {
  const c = JSON.parse(l); let r = { ok: true };
  if (c.do === 'state') return out({ state: last ? { ...brief(last), aims } : null });
  if (c.do === 'shoot') { const up = last.turnSeat === 0 ? -1 : 1; const shot = { x: 500, dx: c.dx || 700, dy: up * 9975, power: c.power || 700 }; for (const p of [200, 450, 700]) { s.emit('carrom:aim', { gameId: game, x: shot.x, dx: shot.dx, dy: shot.dy, power: p }); await new Promise((d) => setTimeout(d, 260)); } if (c.hold) await new Promise((d) => setTimeout(d, c.hold)); r = await ask('carrom:shoot', { gameId: game, shots: last.shots, ...shot }); }
  else if (c.do === 'quit') { s.leave(); out({ answer: 'quit', ok: true }); setTimeout(() => process.exit(0), 500); return; }
  else r = await ask(c.do, { gameId: game, ...(c.with || {}) });
  out({ answer: c.do, ok: r.ok, error: r.error, message: r.message });
});
