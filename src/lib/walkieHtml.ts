import { WALKIE_ENGINE_SOURCE } from './walkieEngineSource';

// The walkie-talkie page that runs in a WebView (Expo Go included: no native
// WebRTC module needed). It runs the web app's engine (walkieEngineSource.ts)
// and draws the push-to-talk button itself, so the press is a real touch in
// the page, which iOS needs before it plays sound.
//
// Bridge
//   page -> app (postMessage JSON):
//     { kind: 'ready' }
//     { kind: 'send', event, payload }   emit on the Connect socket
//     { kind: 'state', state }           engine state, for the native header/pill
//     { kind: 'log', args }
//   app -> page (injectJavaScript):
//     __walkie.start({ sid, peerId, peerName, auto, light, nearby, note })
//                                        auto: joined by itself (Auto join); nearby: no server,
//                                        another phone on the same Wi-Fi; sid comes back with
//                                        every message of this session
//     __walkie.note(text)                says this instead of the status, and holds the button
//     __walkie.setName(name)
//     __walkie.setAutoJoin(on) / __walkie.adopt()
//     __walkie.handle(event, payload)    a walkie:* socket event
//     __walkie.rejoin() / __walkie.leave(idle) / __walkie.release()

const PAGE_SCRIPT = String.raw`
(function () {
  var RN = window.ReactNativeWebView;
  function post(msg) { try { RN && RN.postMessage(JSON.stringify(msg)); } catch (e) {} }
  var engine = null;
  var peerName = '';
  var sid = 0;
  var nearby = false;
  var note = '';
  var last = null;
  var btn = document.getElementById('ptt');
  var label = document.getElementById('label');
  var icon = document.getElementById('icon');
  var statusEl = document.getElementById('status');
  var hint = document.getElementById('hint');

  var LINKS = { lan: 'Local network', internet: 'Internet (direct)', turn: 'Internet (TURN relay)', relay: 'Server relay' };
  var NEARBY_LINKS = { lan: 'Local network', relay: 'Nearby', connecting: 'Nearby' };

  function render(s) {
    last = s;
    var first = (peerName || 'They').split(' ')[0];
    var text = 'Connecting...';
    if (s.status === 'error') text = s.error || 'Walkie-talkie is not available.';
    else if (s.status === 'waiting') text = s.declined ? (peerName + " can't talk right now.") : (s.peerOnline ? ('Waiting for ' + peerName + ' to join...') : (peerName + " is offline. We'll let them know."));
    else if (s.status === 'ready') text = 'Connected - ' + ((nearby ? NEARBY_LINKS : LINKS)[(s.peers[0] || {}).link] || 'Connecting...');
    if (note) text = note;
    statusEl.textContent = text;
    statusEl.className = 'status status-' + s.status;
    var canTalk = !note && (s.status === 'ready' || s.status === 'waiting');
    btn.disabled = !canTalk;
    btn.className = 'ptt' + (s.talking === 'me' ? ' me' : '') + (s.talking === 'them' ? ' them' : '');
    label.textContent = s.talking === 'me' ? 'Talking...' : s.talking === 'them' ? (first + ' is talking') : s.requesting ? '...' : 'Hold to talk';
    icon.textContent = s.talking === 'them' ? '🔊' : '🎙️';
    hint.textContent = s.error && s.status !== 'error' ? s.error : 'Hold the button and talk. Let go to listen.';
  }

  function down(e) {
    e.preventDefault();
    if (!engine || btn.disabled) return;
    engine.pressTalk();
  }
  function up(e) {
    if (e) e.preventDefault();
    if (engine) engine.releaseTalk();
  }
  btn.addEventListener('touchstart', down, { passive: false });
  btn.addEventListener('touchend', up, { passive: false });
  btn.addEventListener('touchcancel', up, { passive: false });
  btn.addEventListener('mousedown', down);
  window.addEventListener('mouseup', up);
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('touchstart', function () { if (engine) engine.unlockAudio(); }, { passive: true });
  document.addEventListener('visibilitychange', function () { if (document.hidden) up(); });

  window.__walkie = {
    start: function (o) {
      if (engine) engine.leave();
      peerName = o.peerName || 'your connect';
      document.body.className = o.light ? 'light' : '';
      sid = o.sid || 0;
      nearby = !!o.nearby;
      note = o.note || '';
      var mine = sid;
      engine = createWalkieEngine({
        // Nearby: the microphone is let go as soon as Talk is (online it is
        // kept a while, so the next press is quicker).
        micIdleMs: nearby ? 250 : 0,
        send: function (event, payload) { post({ kind: 'send', sid: mine, event: event, payload: payload }); },
        onState: function (s) { render(s); post({ kind: 'state', sid: mine, state: s }); },
        log: function () { post({ kind: 'log', args: Array.prototype.slice.call(arguments).map(String) }); }
      });
      engine.unlockAudio();
      engine.join(o.peerId, { auto: !!o.auto });
    },
    handle: function (event, payload) { if (engine) engine.handle(event, payload); },
    rejoin: function () { if (engine) engine.rejoin(); },
    release: function () { up(); },
    note: function (text) {
      note = text || '';
      if (note) up();
      if (last) render(last);
      else if (note) statusEl.textContent = note;
    },
    setName: function (name) { peerName = name || peerName; if (last) render(last); },
    setAutoJoin: function (on) { if (engine) engine.setAutoJoin(!!on); },
    adopt: function () { if (engine) engine.adopt(); },
    setLight: function (light) { document.body.className = light ? 'light' : ''; },
    leave: function (idle) { if (engine) engine.leave(idle ? { idle: true } : undefined); engine = null; }
  };
  post({ kind: 'ready' });
})();
`;

const CSS = `
* { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
html, body { margin: 0; height: 100%; background: #111b21; color: #e7eef1;
  font-family: -apple-system, system-ui, Roboto, sans-serif; overflow: hidden;
  -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.wrap { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; gap: 18px; }
.status { margin: 0; font-size: 15px; text-align: center; opacity: 0.85; line-height: 1.4; min-height: 42px; }
.status-ready { color: #7ee2b8; opacity: 1; }
.status-error { color: #ff9b9b; opacity: 1; }
.ptt { width: 210px; height: 210px; border-radius: 50%; border: 5px solid rgba(255,255,255,0.12);
  background: radial-gradient(circle at 35% 30%, #0790b0, #075f78); color: #fff;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  font-size: 17px; font-weight: 700; touch-action: none; outline: none;
  transition: transform 120ms ease, background 120ms ease, box-shadow 120ms ease; }
.ptt:disabled { opacity: 0.5; }
.ptt .icon { font-size: 46px; line-height: 1; }
.ptt.me { transform: scale(0.96); background: radial-gradient(circle at 35% 30%, #f43f5e, #be123c); box-shadow: 0 0 0 14px rgba(244,63,94,0.2); }
.ptt.them { background: radial-gradient(circle at 35% 30%, #10b981, #047857); box-shadow: 0 0 0 14px rgba(16,185,129,0.2); }
.hint { margin: 0; font-size: 13px; opacity: 0.65; text-align: center; line-height: 1.4; }
body.light { background: #f4f7f8; color: #10242c; }
body.light .status-ready { color: #0b7a55; }
body.light .status-error { color: #c0263b; }
body.light .ptt { border-color: rgba(16,36,44,0.12); }
`;

export const WALKIE_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<style>${CSS}</style></head>
<body><div class="wrap">
<p id="status" class="status">Connecting...</p>
<button id="ptt" class="ptt" disabled><span id="icon" class="icon">🎙️</span><span id="label">Hold to talk</span></button>
<p id="hint" class="hint">Hold the button and talk. Let go to listen.</p>
</div>
<script>${WALKIE_ENGINE_SOURCE}</script>
<script>${PAGE_SCRIPT}</script>
</body></html>`;
