// Stand-in for the native ConnectLudoLan module (src/lib/ludo/lan/native.ts):
// the same calls and events over Node's TCP sockets, so the local-network
// game can be tested phone to phone on one computer. Each "phone" gets its
// own instance.
const net = require('net');

const createFakeLanNative = ({ bindIp = '127.0.0.1', only = null } = {}) => {
  const listeners = new Set();
  const conns = new Map(); // id -> socket
  const accepted = new Set();
  let server = null;
  let serverPort = 0;
  let seq = 0;

  const emit = (event) => listeners.forEach((fn) => fn(event));

  const track = (socket, fromServer) => {
    const id = `c${(seq += 1)}-${Math.random().toString(36).slice(2, 6)}`;
    conns.set(id, socket);
    if (fromServer) accepted.add(id);
    let buffer = '';
    socket.setEncoding('utf8');
    socket.setNoDelay(true);
    socket.on('data', (chunk) => {
      buffer += chunk;
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        const text = buffer.slice(0, at).replace(/\r$/, '');
        buffer = buffer.slice(at + 1);
        emit({ type: 'line', conn: id, text });
      }
    });
    const closed = () => {
      accepted.delete(id);
      if (conns.delete(id)) emit({ type: 'close', conn: id });
    };
    socket.on('close', closed);
    socket.on('error', () => {});
    return id;
  };

  const native = {
    supported: true,
    listen: (port) =>
      new Promise((resolve) => {
        if (server) return resolve(serverPort);
        const attempt = (candidate, left) => {
          const next = net.createServer((socket) => {
            const id = track(socket, true);
            emit({ type: 'open', conn: id, ip: socket.remoteAddress || '' });
          });
          next.once('error', () => (left > 0 ? attempt(candidate + 1, left - 1) : resolve(0)));
          next.listen(candidate, bindIp, () => {
            server = next;
            serverPort = candidate;
            resolve(candidate);
          });
        };
        attempt(port, 9);
      }),
    stopListening: () => {
      if (server) server.close();
      server = null;
      serverPort = 0;
      [...accepted].forEach((id) => conns.get(id)?.destroy());
    },
    connect: (ip, port, timeoutMs = 2500) =>
      new Promise((resolve, reject) => {
        const socket = net.connect({ host: ip, port });
        const timer = setTimeout(() => {
          socket.destroy();
          reject(new Error('connect_failed'));
        }, timeoutMs);
        socket.once('connect', () => {
          clearTimeout(timer);
          resolve(track(socket, false));
        });
        socket.once('error', () => {
          clearTimeout(timer);
          reject(new Error('connect_failed'));
        });
      }),
    send: (conn, text) =>
      new Promise((resolve) => {
        const socket = conns.get(conn);
        if (!socket || socket.destroyed) return resolve(false);
        socket.write(`${text}\n`, (error) => resolve(!error));
      }),
    close: (conn) => {
      conns.get(conn)?.destroy();
    },
    scan: async (ips, port, hello, timeoutMs = 500) => {
      const targets = only ? ips.filter((ip) => only.includes(ip)) : ips;
      const answers = await Promise.all(
        targets.map(
          (ip) =>
            new Promise((resolve) => {
              const socket = net.connect({ host: ip, port });
              let buffer = '';
              const done = (reply) => {
                clearTimeout(timer);
                socket.destroy();
                resolve(reply == null ? null : { ip, reply });
              };
              const timer = setTimeout(() => done(null), timeoutMs);
              socket.setEncoding('utf8');
              socket.once('connect', () => socket.write(`${hello}\n`));
              socket.on('data', (chunk) => {
                buffer += chunk;
                const at = buffer.indexOf('\n');
                if (at >= 0) done(buffer.slice(0, at));
              });
              socket.once('error', () => done(null));
            }),
        ),
      );
      return answers.filter(Boolean);
    },
    onEvent: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // Test helper: cut every connection the way a dropped Wi-Fi does.
    _dropAll: () => [...conns.values()].forEach((socket) => socket.destroy()),
  };
  return native;
};

module.exports = { createFakeLanNative };
