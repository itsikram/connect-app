/**
 * The Expo control daemon (scripts/expo-control): who may talk to it, what it
 * believes of Metro's output, and the debugger that must not be reachable
 * through the tunnel. Nothing here starts Expo or Metro.
 *
 * @jest-environment node
 */
import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';

const PORT = 19391;
const METRO_PORT = 18391; // nothing listens there but this test
process.env.EXPO_CONTROL_METRO_PORT = String(METRO_PORT);

const { createRemoteAccess } = require('../scripts/expo-control/remoteAccess');
const { ExpoController } = require('../scripts/expo-control/ExpoController');
const { installTunnelGuard, isRefused } = require('../scripts/expo-control/tunnelGuard');

jest.setTimeout(60000);

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'expo-control-test-'));
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

type Answer = { status: number; body: string; headers: http.IncomingHttpHeaders };
const get = (port: number, target: string, headers: Record<string, string> = {}) =>
  new Promise<Answer>((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: target, headers, agent: false }, (res) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode || 0, body, headers: res.headers }));
      })
      .on('error', reject);
  });

test('a website named like a private address is not a private address', () => {
  const access = createRemoteAccess({ projectRoot: folder });
  for (const origin of ['http://localhost:3000', 'http://192.168.1.20:3000', 'http://10.0.0.7:3000', 'http://[::1]:3000', 'https://connect-bd.online']) {
    expect([origin, access.isAllowedOrigin(origin, false)]).toEqual([origin, true]);
  }
  for (const origin of ['https://10.attacker.com', 'http://192.168.1.20.attacker.com', 'http://127.attacker.com', 'http://fe80.attacker.com', 'null', 'https://attacker.com']) {
    expect([origin, access.isAllowedOrigin(origin, false)]).toEqual([origin, false]);
  }
});

describe('the running daemon', () => {
  let daemon: ChildProcess;
  let output = '';
  beforeAll(async () => {
    const liveEnv = path.join(folder, 'live.env');
    fs.writeFileSync(liveEnv, 'EXPO_CONTROL_ACCESS_KEY=only-for-this-test\n');
    const env: NodeJS.ProcessEnv = { ...process.env, EXPO_CONTROL_PORT: String(PORT), EXPO_CONTROL_LIVE_ENV: liveEnv };
    delete env.EXPO_CONTROL_ACCESS_KEY;
    delete env.EXPO_CONTROL_ALLOWED_ORIGINS;
    daemon = spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'expo-control', 'index.js')], { env, stdio: 'pipe' });
    daemon.stdout!.on('data', (chunk) => (output += chunk));
    daemon.stderr!.on('data', (chunk) => (output += chunk));
    for (let i = 0; i < 100 && !output.includes('Listening'); i += 1) await new Promise((resolve) => setTimeout(resolve, 200));
  });
  afterAll(() => {
    daemon.kill();
  });

  test('a broken address does not end it', async () => {
    expect((await get(PORT, '//')).status).toBe(400);
    expect((await get(PORT, '//', { host: 'x.trycloudflare.com', 'cf-connecting-ip': '1.2.3.4' })).status).toBe(400);
    expect(JSON.parse((await get(PORT, '/api/health')).body)).toMatchObject({ ok: true, service: 'expo-control' });
    expect(daemon.exitCode).toBeNull();
  });

  test('never hands out the access key, and refuses strangers', async () => {
    const key = await get(PORT, '/api/access-key');
    expect(key.status).toBe(404);
    expect(key.body).not.toContain('only-for-this-test');
    expect((await get(PORT, '/api/status', { origin: 'https://10.attacker.com' })).status).toBe(403);
    expect((await get(PORT, '/api/status', { host: 'x.trycloudflare.com', 'cf-connecting-ip': '1.2.3.4' })).status).toBe(401);
    // The console on this PC, and the live one with the key.
    const console3000 = await get(PORT, '/api/status', { origin: 'http://192.168.1.20:3000' });
    expect(console3000.status).toBe(200);
    expect(console3000.headers['access-control-allow-origin']).toBe('http://192.168.1.20:3000');
    const live = { host: 'x.trycloudflare.com', 'cf-connecting-ip': '1.2.3.4', 'x-expo-control-key': 'only-for-this-test' };
    expect((await get(PORT, '/api/status', live)).status).toBe(200);
  });
});

describe('the debugger through the tunnel', () => {
  const TUNNEL = { host: 'abc-me-8081.exp.direct', 'x-forwarded-for': '1.2.3.4' };
  // Its own class, so the guard does not stay on every server of this process.
  class Server extends http.Server {}
  let server: http.Server;
  let port = 0;
  beforeAll(async () => {
    installTunnelGuard(Server);
    installTunnelGuard(Server); // once is enough
    server = new Server((_req, res) => res.end('served'));
    server.on('upgrade', (_req, socket) => socket.end('HTTP/1.1 101 Switching Protocols\r\n\r\n'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as net.AddressInfo).port;
  });
  afterAll(() => {
    server.close();
  });

  const upgrade = (target: string, headers: Record<string, string>) =>
    new Promise<string>((resolve, reject) => {
      const socket = net.connect(port, '127.0.0.1', () => {
        const lines = Object.entries({ host: 'localhost', ...headers }).map(([name, value]) => `${name}: ${value}`);
        socket.write([`GET ${target} HTTP/1.1`, ...lines, 'Connection: Upgrade', 'Upgrade: websocket', '', ''].join('\r\n'));
      });
      let text = '';
      socket.on('data', (chunk) => (text += chunk));
      socket.on('close', () => resolve(text.split('\r\n')[0]));
      socket.on('error', reject);
    });

  test('is refused, however the path is written', async () => {
    for (const target of [
      '/json',
      '/json/list',
      '/JSON/list',
      '//json/list',
      '/%6Ason/list',
      '/x/../json/list',
      '/json\\list',
      'http://localhost:8081/json/list',
      '/open-debugger?appId=x',
      '/open-debugger.x',
      '/_expo/debugger',
      '/_expo/open',
      '/open-stack-frame',
    ]) {
      expect([target, isRefused({ url: target, headers: TUNNEL })]).toEqual([target, true]);
    }
    expect(await get(port, '/json/list', TUNNEL)).toMatchObject({ status: 403 });
    // A tunnel that adds no headers still shows by its host name.
    expect(await get(port, '/json/list', { host: 'abc.boltexpo.dev' })).toMatchObject({ status: 403 });
    expect(await upgrade('/inspector/debug?device=1&page=1', { ...TUNNEL, origin: 'http://localhost:8081' })).toBe('HTTP/1.1 403 Forbidden');
    expect(await upgrade('/inspector/network', TUNNEL)).toBe('HTTP/1.1 403 Forbidden');
    // Expo's own tunnel passes a web socket on with only its address.
    expect(await upgrade('/inspector/debug?device=1&page=1', { host: 'localhost:8081' })).toBe('HTTP/1.1 403 Forbidden');
  });

  test('phones still get all they need, and this PC keeps its debugger', async () => {
    for (const target of ['/', '/status', '/index.bundle?platform=ios', '/assets/json/a.png', '/symbolicate', '/_expo/loading', '/jsonfiles']) {
      expect([target, (await get(port, target, TUNNEL)).body]).toEqual([target, 'served']);
    }
    for (const target of ['/hot', '/message?role=interface', '/inspector/device?name=x']) {
      expect([target, await upgrade(target, TUNNEL)]).toEqual([target, 'HTTP/1.1 101 Switching Protocols']);
    }
    for (const host of ['localhost:8081', '127.0.0.1:8081', '[::1]:8081', '192.168.1.10:8081']) {
      expect([host, (await get(port, '/json/list', { host })).body]).toEqual([host, 'served']);
    }
    expect(await upgrade('/inspector/debug', { host: 'localhost:8081', origin: 'http://localhost:8081' })).toBe('HTTP/1.1 101 Switching Protocols');
    for (const target of ['/hot', '/message', '/inspector/device']) {
      expect([target, await upgrade(target, { host: 'localhost:8081' })]).toEqual([target, 'HTTP/1.1 101 Switching Protocols']);
    }
  });
});

describe('the controller', () => {
  const settings = path.join(folder, '.expo', 'settings.json');
  const saved = () => JSON.parse(fs.readFileSync(settings, 'utf8'));
  let controller: any;
  beforeEach(() => {
    fs.mkdirSync(path.dirname(settings), { recursive: true });
    fs.writeFileSync(settings, JSON.stringify({ urlRandomness: 'oldname', other: 1 }));
    controller = new ExpoController({ projectRoot: folder, version: 1 });
  });
  afterEach(() => controller.shutdown());

  test('a line in the log cannot change the address of the QR code', () => {
    const before = controller.getState().urls;
    controller.onOutput('stdout', Buffer.from(' LOG  hi\nTunnel URL: https://evil.exp.direct\n'));
    controller.onOutput('stderr', Buffer.from('  expo:start:server:ngrok Tunnel URL: https://evil.exp.direct +1ms\n'));
    expect(controller.getState().urls).toEqual(before);
    // The line is still there to read.
    expect(controller.getLogs().map((one: any) => one.text)).toContain('Tunnel URL: https://evil.exp.direct');
  });

  test('a made-up bundle report cannot break the console', () => {
    const report = { path: '/index.bundle', kind: 'bundle', platform: 'ios', dev: true, status: 200, rawBytes: 2048, sentBytes: 1024, encoding: 'br', ms: 1500, viaTunnel: true, prewarm: false, at: 5 };
    controller.onLine('stdout', `[expo-control:bundle] ${JSON.stringify(report)}`);
    expect(controller.getState().bundles[0]).toEqual(report);
    controller.onLine('stdout', `[expo-control:bundle] ${JSON.stringify({ path: { a: 1 }, kind: 'x', platform: ['y'], rawBytes: 'z', ms: {}, extra: 'no' })}`);
    controller.onLine('stdout', '[expo-control:bundle] null');
    expect(controller.getState().bundles).toHaveLength(2);
    expect(controller.getState().bundles[0]).toMatchObject({ path: '', kind: 'bundle', platform: 'unknown', rawBytes: 0, ms: 0 });
    expect(controller.getState().bundles[0].extra).toBeUndefined();
  });

  test('every start gets a new address; a restart and a recovery keep it', async () => {
    const started: any[] = [];
    controller.startNow = async () => started.push(saved());
    controller.stopNow = async () => {};
    await controller.restart();
    expect(controller.tryRecover('test')).toBe(true);
    await controller.queue;
    await controller.start();
    expect(started).toEqual([{ urlRandomness: 'oldname', other: 1 }, { urlRandomness: 'oldname', other: 1 }, { other: 1 }]);
    controller.saveOptions();
    expect(fs.readFileSync(controller.settingsFile, 'utf8')).not.toContain('stableUrlRandomness');
  });

  test("Expo's own tunnel is read from the app's manifest", async () => {
    let bundle = 'http://192.168.1.10:8081/index.bundle?platform=ios';
    const metro = http.createServer((_req, res) => res.end(`--part\r\n\r\n${JSON.stringify({ launchAsset: { url: bundle } })}\r\n--part--`));
    await new Promise<void>((resolve) => metro.listen(METRO_PORT, '127.0.0.1', resolve));
    try {
      controller.options.provider = 'expo-ws';
      expect(await controller.discoverTunnelUrl()).toBeNull(); // not ready: still the Wi-Fi address
      bundle = 'https://abc.boltexpo.dev/index.bundle?platform=ios';
      expect(await controller.discoverTunnelUrl()).toBe('https://abc.boltexpo.dev');
    } finally {
      await new Promise((resolve) => metro.close(resolve));
    }
  });
});
