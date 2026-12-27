'use strict';

/**
 * Keeps the developer tools of Metro and Expo on this PC while a tunnel runs.
 *
 * Whoever has the tunnel address could otherwise list the connected phones,
 * attach the debugger and read what the app stores, its login included. Expo
 * only checks that a request comes from this PC, and the tunnel program runs
 * on this PC.
 *
 * It sits in front of the whole server (not in Metro's middleware) because
 * Expo answers these paths, and all web sockets, before Metro's middleware.
 * Phones do not need them: bundles, /hot, /message (reload, dev menu),
 * /status, /symbolicate and /inspector/device stay open.
 */

const http = require('http');
const net = require('net');

const LOCAL_ONLY =
  /^\/(json|open-debugger|debugger-frontend|open-stack-frame|events|expo-dev-plugins|inspector\/(debug|network)|_expo\/(open|debugger|mcp|atlas|plugins|touch))([/.]|$)/;

/** Every way the servers behind this may read the path. */
function pathsOf(rawUrl) {
  const raw = String(rawUrl || '/');
  const paths = [raw.split(/[?#]/)[0]];
  try {
    paths.push(new URL(raw, 'http://localhost').pathname);
  } catch (_) {
    // only the raw form then
  }
  return paths.map((one) => {
    let path = one;
    try {
      path = decodeURIComponent(one);
    } catch (_) {
      // not encoded properly: compare as it is
    }
    path = path.replace(/[\\/]+/g, '/').toLowerCase();
    return new URL(`http://localhost${path.startsWith('/') ? '' : '/'}${path.replace(/[?#]/g, '_')}`).pathname;
  });
}

const isLocalOnlyPath = (rawUrl) => pathsOf(rawUrl).some((path) => LOCAL_ONLY.test(path));

/** Tunnels add forwarding headers and keep their own host name; this PC and phones on the Wi-Fi use neither. */
function isThroughTunnel(headers) {
  if (['x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host', 'forwarded', 'cf-connecting-ip', 'cf-ray'].some((name) => headers[name])) {
    return true;
  }
  const host = String(headers.host || '')
    .replace(/:\d+$/, '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase();
  return !(host === 'localhost' || host.endsWith('.localhost') || net.isIP(host));
}

/**
 * Expo's own tunnel opens web sockets from this PC without any of those marks
 * and without an Origin. The debugger is a web page, so it always has one.
 */
const isUnmarkedSocket = (req) =>
  !req.headers.origin && /^(::1|(::ffff:)?127\.[\d.]+)$/.test((req.socket && req.socket.remoteAddress) || '');

const isRefused = (req, isSocket = false) =>
  isLocalOnlyPath(req.url) && (isThroughTunnel(req.headers) || (isSocket && isUnmarkedSocket(req)));

/** Refuses those requests on every HTTP server of this process. */
function installTunnelGuard(Server = http.Server) {
  if (Object.prototype.hasOwnProperty.call(Server.prototype, 'emit') && Server.prototype.emit.tunnelGuard) return;
  const emit = Server.prototype.emit;
  const guarded = function guardedEmit(event, req, target, ...rest) {
    if (event === 'request' && isRefused(req)) {
      target.writeHead(403, { 'Content-Type': 'text/plain', Connection: 'close' });
      target.end('Only on the computer that runs Expo.');
      return true;
    }
    if (event === 'upgrade' && isRefused(req, true)) {
      target.on('error', () => {});
      target.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return true;
    }
    return emit.call(this, event, req, target, ...rest);
  };
  guarded.tunnelGuard = true;
  Server.prototype.emit = guarded;
}

module.exports = { installTunnelGuard, isRefused };
