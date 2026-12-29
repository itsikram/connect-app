// Ben, the second player of Chor Police, Call Break and pool: accepts every invitation and plays with the server's own rules. Prints what happens.
const { io } = require(process.env.SRV + '/node_modules/socket.io/client-dist/socket.io.js'); const G = process.env.SRV + '/sockets/parlor/';
const games = { police: require(G + 'police.js').policeGame, callbreak: require(G + 'callbreak.js').callbreakGame, pool: require(G + 'pool.js').poolGame };
const s = io('http://127.0.0.1:4465', { query: { profile: 'b'.repeat(24) }, transports: ['websocket'] }); const out = (o) => console.log(JSON.stringify(o)); const done = {};
const ask = (e, p) => new Promise((d) => { const t = setTimeout(() => d({ ok: false, error: 'no answer' }), 8000); s.emit(e, p, (a) => { clearTimeout(t); d(a || {}); }); });
s.on('connect', () => out({ up: true }));
const shoot = (m, seat) => { const cue = m.balls[0] || [0, 0], group = m.groups && m.groups[seat]; let t = null; for (let i = 1; i < m.balls.length; i += 1) if (m.balls[i] && i !== 8 && (!group || (i < 8 ? 'solid' : 'stripe') === group)) { t = m.balls[i]; break; } t = t || m.balls[8]; const dx = t[0] - cue[0], dy = t[1] - cue[1], n = Math.hypot(dx, dy) || 1; return { type: 'shot', dx: Math.round(dx / n * 9000), dy: Math.round(dy / n * 9000), power: 650, top: 0, side: 0, call: group && t === m.balls[8] ? 0 : null }; };
for (const [g, rules] of Object.entries(games)) {
  s.on(`${g}:invite`, async (i) => { out({ invited: g, by: i.host && i.host.name }); await new Promise((d) => setTimeout(d, 5000)); let r = await ask(`${g}:accept`, { gameId: i.gameId }); if (!r.ok) r = await ask(`${g}:join`, { gameId: i.gameId }); out({ accepted: g, ok: r.ok, error: r.error }); setInterval(() => s.emit(`${g}:ping`, { gameId: i.gameId }, () => {}), 4000); });
  s.on(`${g}:state`, async (st) => { const m = st.match; if (!m || st.status !== 'playing' || st.turnSeat !== st.mySeat) return; const key = `${g}${st.gameId}${m.seq}`; if (done[key]) return; done[key] = 1; await new Promise((d) => setTimeout(d, 900));
    let mv; if (g === 'pool') mv = m.phase === 'choose' ? { type: 'choose', choice: 'play' } : shoot(m, st.mySeat); else mv = rules.bot(m, st.mySeat, 'easy', Math.random); if (!mv) return;
    const r = await ask(`${g}:move`, { gameId: st.gameId, seq: m.seq, move: mv }); out({ moved: g, move: mv.type, ok: !!r.ok, error: r.error }); });
}
