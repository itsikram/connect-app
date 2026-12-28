// Stands between the two emulators' nearby walkie-talkie (they have no internet
// and no other way to each other): the joiner connects to 10.0.2.2:53350 here,
// and it goes on to the hosting emulator through `adb forward tcp:53351`.
// Logs every line, and how loud each voice chunk is. http://127.0.0.1:4466/hole?on=1
// swallows everything both ways without closing (a lost Wi-Fi).
const net = require('net'), http = require('http'), fs = require('fs');
let hole = false; const T0 = Date.now(); const L = __dirname + '/proxy.log'; fs.writeFileSync(L, '');
const say = (o) => fs.appendFileSync(L, JSON.stringify({ t: (Date.now() - T0) / 1000, ...o }) + '\n');
const decode = (byte) => { const u = ~byte & 0xff, e = (u >> 4) & 7, m = u & 15; const s = (((m << 3) + 0x84) << e) - 0x84; return (u & 0x80 ? -s : s) / 32768; };
const rms = (b64) => { const b = Buffer.from(b64, 'base64'); let sum = 0; for (const x of b) sum += decode(x) ** 2; return +Math.sqrt(sum / Math.max(1, b.length)).toFixed(4); };
let ids = 0;
const pipe = (from, to, dir, id) => {
  let rest = '';
  from.on('data', (d) => {
    rest += d.toString('utf8');
    let i;
    while ((i = rest.indexOf('\n')) >= 0) {
      const line = rest.slice(0, i); rest = rest.slice(i + 1);
      let m = {}; try { m = JSON.parse(line); } catch {}
      const audio = m.t === 'ev' && m.event === 'walkie:audio';
      if (m.t !== 'ping' && m.t !== 'pong') say({ id, dir, type: m.t, event: m.event, ...(audio ? { rms: rms(m.payload.data) } : {}), ...(m.event === 'walkie:floor' ? { holder: m.payload.holder } : {}), ...(m.reason ? { reason: m.reason } : {}), ...(hole ? { swallowed: true } : {}) });
      if (!hole) to.write(line + '\n');
    }
  });
  from.on('close', () => { if (!hole) to.destroy(); });
  from.on('error', () => {});
};
net.createServer((a) => {
  const id = ++ids;
  if (hole) { a.on('error', () => {}); say({ id, swallowedConnection: true }); return; }
  const b = net.connect(53351, '127.0.0.1'); b.on('error', () => a.destroy());
  pipe(a, b, 'toHost', id); pipe(b, a, 'toGuest', id);
}).listen(53350, '127.0.0.1');
http.createServer((q, r) => { hole = /on=1/.test(q.url); say({ hole }); r.end('ok'); }).listen(4466, '127.0.0.1', () => say({ up: true }));
process.on('uncaughtException', (e) => say({ error: e.message }));
