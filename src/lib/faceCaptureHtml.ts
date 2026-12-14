/**
 * Camera page for FaceCapture's WebView.
 *
 * It records frames exactly like the web app's camera panel
 * (web/src/components/face/FaceCapture.js), so face login and registration
 * behave the same in the app and on the website:
 * - a live getUserMedia stream (not still photos), sampled every 140 ms, so a
 *   quick blink lands between two frames;
 * - frames at most 400 px wide, re-encoded smaller until the whole burst fits
 *   the face service host's ~1 MB upload limit;
 * - a "Blink now" cue shortly after the burst starts.
 *
 * Commands arrive through window.__faceHandle({ type, ... }):
 *   start | stop | capture { mode: 'login' | 'register' } | phase { phase }
 * Events go to React Native as JSON through window.ReactNativeWebView:
 *   loaded | camera-ready | camera-error | camera-ended | progress | cue |
 *   frames { frames } | interrupted
 */
export const FACE_CAPTURE_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0f17;
    -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
  #stage { position: relative; width: 100%; height: 100%; overflow: hidden; background: #0b0f17; }
  /* Mirror the preview like a selfie camera; captured frames are unmirrored. */
  #video { width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); display: block; }
  .mask { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; }
  .oval { width: 66%; height: 72%; border-radius: 50%; border: 2px dashed rgba(255,255,255,0.85);
    box-shadow: 0 0 0 999px rgba(11,15,23,0.45); }
  .ring-active .oval { border-style: solid; border-color: #60a5fa; animation: pulse 1.1s ease-in-out infinite; }
  .ring-success .oval { border-style: solid; border-color: #4ade80; }
  .ring-error .oval { border-color: #f87171; }
  @keyframes pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.03); } }
  #cue { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); display: none; align-items: center;
    gap: 8px; padding: 8px 16px; border-radius: 999px; background: rgba(37,99,235,0.92); color: #fff;
    font: 700 16px/1.2 -apple-system, Roboto, sans-serif; white-space: nowrap; box-shadow: 0 6px 18px rgba(15,23,42,0.35); }
  #cue.show { display: inline-flex; animation: cue-in 0.2s ease-out; }
  @keyframes cue-in { from { opacity: 0; transform: translate(-50%, -6px); } to { opacity: 1; transform: translate(-50%, 0); } }
  #overlay { position: absolute; inset: 0; display: none; flex-direction: column; align-items: center; justify-content: center;
    gap: 10px; color: #fff; font: 600 15px -apple-system, Roboto, sans-serif; background: rgba(11,15,23,0.45); }
  #overlay.show { display: flex; }
  .spinner { width: 36px; height: 36px; border-radius: 50%; border: 3px solid rgba(255,255,255,0.3); border-top-color: #fff;
    animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  #progress { position: absolute; left: 12px; right: 12px; bottom: 12px; height: 6px; border-radius: 3px;
    background: rgba(255,255,255,0.25); overflow: hidden; display: none; }
  #progress.show { display: block; }
  #bar { height: 100%; width: 0; border-radius: 3px; background: #3b82f6; transition: width 0.12s linear; }
</style>
</head>
<body>
<div id="stage" class="ring-idle">
  <video id="video" muted playsinline autoplay></video>
  <div class="mask" aria-hidden="true"><div class="oval"></div></div>
  <div id="cue" aria-hidden="true">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>
    <span>Blink now</span>
  </div>
  <div id="overlay"></div>
  <div id="progress"><div id="bar"></div></div>
</div>
<script>
(function () {
  // ~3.4 s of frames: long enough that a blink lands inside the burst even
  // when the user reacts late to the cue. Registration needs no blink, only
  // a clear steady face.
  var LOGIN_FRAME_COUNT = 24;
  var REGISTER_FRAME_COUNT = 16;
  var FRAME_INTERVAL_MS = 140;
  var MAX_FRAME_WIDTH = 400;
  // The face service's host rejects uploads over 1 MB, so each frame gets a
  // share of a safe budget: try these [size, JPEG quality] steps until one fits.
  var UPLOAD_BUDGET_CHARS = 840000;
  var ENCODE_STEPS = [[1, 0.7], [1, 0.58], [1, 0.46], [0.85, 0.5], [0.75, 0.45], [0.65, 0.4], [0.5, 0.35]];
  // The cue appears just after capture starts, so the first frames show the
  // eyes open and the blink comes after them.
  var BLINK_CUE_DELAY_MS = 350;

  var video = document.getElementById('video');
  var stage = document.getElementById('stage');
  var cue = document.getElementById('cue');
  var overlay = document.getElementById('overlay');
  var progress = document.getElementById('progress');
  var bar = document.getElementById('bar');
  var canvas = document.createElement('canvas');
  var stream = null;
  var starting = null;
  var capturing = false;

  function post(message) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) { /* not in the app */ }
  }
  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function liveTrack() {
    var track = stream && stream.getVideoTracks()[0];
    return track && track.readyState === 'live' ? track : null;
  }

  function setRing(ring) { stage.className = 'ring-' + ring; }
  function setOverlay(kind, text) {
    if (!kind) { overlay.className = ''; overlay.innerHTML = ''; return; }
    var icon = kind === 'spinner'
      ? '<span class="spinner"></span>'
      : '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#4ade80" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 12.5l2.5 2.5L16 9.5"/></svg>';
    overlay.innerHTML = icon + (text ? '<span>' + text + '</span>' : '');
    overlay.className = 'show';
  }
  function setProgress(value) {
    if (value === null) { progress.className = ''; bar.style.width = '0'; return; }
    progress.className = 'show';
    bar.style.width = value + '%';
  }
  function showCue(show) { cue.className = show ? 'show' : ''; }

  function stopCamera() {
    if (stream) stream.getTracks().forEach(function (track) { track.stop(); });
    stream = null;
    try { video.srcObject = null; } catch (e) { /* ignore */ }
  }

  async function waitForVideoReady() {
    for (var attempt = 0; attempt < 60; attempt += 1) {
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) return;
      await sleep(50);
    }
    throw new Error('Camera video did not provide usable frames');
  }

  function startCamera() {
    if (starting) return starting;
    setOverlay('spinner');
    setRing('idle');
    starting = (async function () {
      try {
        stopCamera();
        var next = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'user' },
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
          },
        });
        stream = next;
        next.getVideoTracks()[0].addEventListener('ended', function () {
          if (stream === next) post({ type: 'camera-ended' });
        });
        video.srcObject = next;
        try { await video.play(); } catch (e) { /* autoplay is allowed; readiness is checked below */ }
        await waitForVideoReady();
        setOverlay(null);
        post({ type: 'camera-ready', width: video.videoWidth, height: video.videoHeight });
      } catch (error) {
        setOverlay(null);
        setRing('error');
        post({
          type: 'camera-error',
          name: (error && error.name) || 'Error',
          message: String((error && error.message) || error),
        });
      } finally {
        starting = null;
      }
    })();
    return starting;
  }

  async function recordBurst(mode) {
    var track = liveTrack();
    if (capturing) return;
    if (!track || !video.videoWidth || !video.videoHeight) {
      post({ type: 'interrupted', reason: 'no-camera' });
      startCamera();
      return;
    }
    capturing = true;
    var isRegister = mode === 'register';
    var frameCount = isRegister ? REGISTER_FRAME_COUNT : LOGIN_FRAME_COUNT;
    var frameBudget = Math.floor(UPLOAD_BUDGET_CHARS / frameCount);
    var baseScale = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
    var context = canvas.getContext('2d');
    var step = 0;
    function grabFrame() {
      for (;;) {
        var size = ENCODE_STEPS[step][0];
        var quality = ENCODE_STEPS[step][1];
        var width = Math.round(video.videoWidth * baseScale * size);
        var height = Math.round(video.videoHeight * baseScale * size);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        context.drawImage(video, 0, 0, width, height);
        var frame = canvas.toDataURL('image/jpeg', quality);
        if (frame.length <= frameBudget || step >= ENCODE_STEPS.length - 1) return frame;
        // Too big: step down, and stay there for the following frames.
        step += 1;
      }
    }

    setOverlay(null);
    setRing('active');
    setProgress(0);
    showCue(false);
    var cueTimer = setTimeout(function () {
      if (!isRegister) showCue(true);
      post({ type: 'cue', mode: mode });
    }, BLINK_CUE_DELAY_MS);

    var frames = [];
    var startedAt = performance.now();
    try {
      for (var index = 0; index < frameCount; index += 1) {
        if (track.readyState !== 'live') {
          setProgress(null);
          post({ type: 'interrupted', reason: 'camera-stopped' });
          return;
        }
        frames.push(grabFrame());
        var percent = Math.round(((index + 1) / frameCount) * 100);
        setProgress(percent);
        post({ type: 'progress', value: percent });
        if (index < frameCount - 1) {
          // Keep an even pace: JPEG encoding time on slow phones would
          // otherwise stretch the gaps and skip over a quick blink.
          var due = startedAt + (index + 1) * FRAME_INTERVAL_MS;
          await sleep(Math.max(0, due - performance.now()));
        }
      }
    } catch (error) {
      setProgress(null);
      post({ type: 'interrupted', reason: String((error && error.message) || error) });
      return;
    } finally {
      clearTimeout(cueTimer);
      showCue(false);
      capturing = false;
    }
    post({
      type: 'frames',
      frames: frames,
      width: canvas.width,
      height: canvas.height,
      durationMs: Math.round(performance.now() - startedAt),
    });
  }

  // React Native mirrors its phase here for the ring and overlay.
  function showPhase(phase) {
    if (phase === 'verifying') {
      setRing('active');
      setProgress(100);
      setOverlay('spinner', 'Verifying\\u2026');
    } else if (phase === 'success') {
      setRing('success');
      setProgress(null);
      setOverlay('check', 'Verified');
    } else if (phase === 'error') {
      setRing('error');
      setProgress(null);
      setOverlay(null);
    } else if (phase === 'ready') {
      setRing('idle');
      setProgress(null);
      setOverlay(null);
    }
  }

  window.__faceHandle = function (command) {
    if (!command) return;
    if (command.type === 'start') startCamera();
    else if (command.type === 'stop') { stopCamera(); setOverlay(null); }
    else if (command.type === 'capture') recordBurst(command.mode);
    else if (command.type === 'phase') showPhase(command.phase);
  };

  post({ type: 'loaded' });
  startCamera();
})();
</script>
</body>
</html>`;
