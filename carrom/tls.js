// Lets the unchanged app reach the stand-in server: https on 4463, passed on to http on 4465.
const fs = require('fs'), tls = require('tls'), net = require('net');
tls.createServer({ key: fs.readFileSync('tls/srv.key'), cert: fs.readFileSync('tls/srv.pem') }, (s) => {
  const c = net.connect(4465, '127.0.0.1'); s.pipe(c).pipe(s); s.on('error', () => c.destroy()); c.on('error', () => s.destroy());
}).listen(4463, '0.0.0.0', () => console.log('tls up'));
process.on('uncaughtException', (e) => console.log('tls', e.message));
