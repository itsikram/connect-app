import { PULSE_ESTIMATOR_JS } from './pulseEstimatorSource';
import { TASKS_VISION_VERSION } from './faceModelPage';

/**
 * Camera page for HeartRateScreen (Menu → Heart rate).
 *
 * Runs the estimator shared with the website (pulseEstimatorSource.ts, a
 * generated copy of web/src/utils/pulseEstimator.js) on the camera, two ways:
 * - finger: back camera with the flash (torch) on; the average colour of a
 *   fingertip over the lens.
 * - face: front camera; the skin colour of the forehead and cheeks, placed by
 *   MediaPipe Face Landmarker (loaded from the CDN like the expression
 *   detector), or inside an oval guide if the model can't load.
 * Draws the camera preview and pulse wave itself; the screen shows the
 * numbers. Every camera frame is sampled (the estimator's frame loop:
 * requestVideoFrameCallback, with a timer taking over if those calls stop),
 * and for a fingertip the estimator's camera helper keeps the flash on and
 * the picture measurable.
 *
 * Commands arrive through window.__hrHandle({ type, mode? }): start | stop
 * Events go to React Native as JSON through window.ReactNativeWebView:
 *   loaded | ready { mode, torch } | tracking { tracking: landmarks|guide }
 *   frame { contact, away, progress, extended, live, quality, hint, tip }
 *     tip (face, while it is not being measured): find | closer | bright | dark
 *   result { bpm, quality, mode } | no-result { mode, torch, reason }
 *     hint: dark | bright | still | null (what to fix while measuring)
 *     reason: no-contact | dark | bright | unsteady | no-picture (why there is no reading)
 *   camera-error { name, message } | camera-ended
 * Frames never leave the phone.
 */
export const HEART_RATE_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0f17; }
  #cam { position: absolute; right: 8px; top: 8px; width: 56px; height: 56px; border-radius: 28px;
         object-fit: cover; border: 2px solid rgba(255,255,255,0.25); opacity: 0.01; background: #000; }
  #cam.on { opacity: 1; }
  body.face #cam { left: 0; top: 0; right: auto; width: 100%; height: 100%; border: 0; border-radius: 0;
                   transform: scaleX(-1); }
  #overlay { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; display: none; }
  body.face #overlay { display: block; }
  #wave { position: absolute; left: 0; right: 0; bottom: 0; width: 100%; height: 100%; }
  body.face #wave { height: 34%; background: linear-gradient(rgba(11,15,23,0), rgba(11,15,23,0.75)); }
</style>
</head>
<body>
<video id="cam" muted playsinline autoplay></video>
<canvas id="overlay"></canvas>
<canvas id="wave"></canvas>
<script>
${PULSE_ESTIMATOR_JS}
(function () {
  var FINGER_W = 80, FINGER_H = 60, FACE_W = 320;
  // Camera calls that some phones never answer get this long, then the scan goes on without them.
  var DEVICES_WAIT_MS = 1500, PLAY_WAIT_MS = 3000, TORCH_WAIT_MS = 3000;
  var NO_PICTURE_MS = 10000; // a camera that shows nothing for this long ends the scan
  var VERSION = '${TASKS_VISION_VERSION}';
  var BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + VERSION;
  var MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  var MODEL_WAIT_MS = 20000; // then measure inside the oval guide instead
  var MIN_FACE_SIZE = 0.09;
  var ACCENT = '#12c8ea';

  var video = document.getElementById('cam');
  var wave = document.getElementById('wave');
  var overlay = document.getElementById('overlay');
  var sample = document.createElement('canvas');
  var sctx = sample.getContext('2d', { willReadFrequently: true });
  var stream = null;
  var runId = 0;
  var frameLoop = null, faceTimer = 0;
  var landmarker = null, loading = null, useCpu = false;
  // Keeps the measured face areas steady and paces the detector, so most of
  // the time goes to sampling the camera.
  var tracker = createPulseFaceTracker();

  function post(message) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) {}
  }

  function sizeCanvas(canvas) {
    var ratio = window.devicePixelRatio || 1;
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio);
    if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }

  function drawWave(points) {
    var c = sizeCanvas(wave), ctx = c.ctx, w = c.w, h = c.h;
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    if (!points || points.length < 2) return;
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (var i = 0; i < points.length; i++) {
      var x = (i / (points.length - 1)) * w;
      var y = h / 2 - Math.max(-3, Math.min(3, points[i])) * (h / 7);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Measured skin areas (or the oval guide) over the mirrored, cover-fitted
  // preview. regions are in pixels of the sample canvas.
  function drawOverlay(regions, sw, sh, tracked) {
    var c = sizeCanvas(overlay), ctx = c.ctx;
    var vw = video.videoWidth || sw, vh = video.videoHeight || sh;
    var scale = Math.max(c.w / vw, c.h / vh);
    var ox = (c.w - vw * scale) / 2, oy = (c.h - vh * scale) / 2;
    var k = vw / sw;
    function px(x, y) { return [c.w - (ox + x * k * scale), oy + y * k * scale]; } // mirrored like the video
    ctx.lineWidth = 2;
    if (!tracked) {
      var centre = px(PULSE_FACE_GUIDE.x * sw, PULSE_FACE_GUIDE.y * sh);
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.ellipse(centre[0], centre[1], PULSE_FACE_GUIDE.rx * sw * k * scale, PULSE_FACE_GUIDE.ry * sh * k * scale, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }
    ctx.strokeStyle = ACCENT;
    (regions || []).forEach(function (q) {
      var vx = -q.uy, vy = q.ux;
      var corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      ctx.beginPath();
      corners.forEach(function (ab, i) {
        var p = px(q.x + q.ux * q.hu * ab[0] + vx * q.hv * ab[1], q.y + q.uy * q.hu * ab[0] + vy * q.hv * ab[1]);
        if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
      });
      ctx.closePath();
      ctx.stroke();
    });
  }

  function createLandmarker(vision, fileset, kind) {
    return vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: kind },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
  }

  function loadLandmarker() {
    if (landmarker) return Promise.resolve(landmarker);
    if (loading) return loading;
    loading = import(BASE + '/vision_bundle.mjs').then(function (vision) {
      return vision.FilesetResolver.forVisionTasks(BASE + '/wasm').then(function (fileset) {
        if (useCpu) return createLandmarker(vision, fileset, 'CPU');
        return createLandmarker(vision, fileset, 'GPU').catch(function () {
          useCpu = true;
          return createLandmarker(vision, fileset, 'CPU');
        });
      });
    }).then(function (created) {
      landmarker = created;
      loading = null;
      return created;
    }, function (error) {
      loading = null;
      throw error;
    });
    return loading;
  }

  // Landmarks as often as the tracker allows (at most 10 a second, less on a
  // slow phone); after repeated failures, onFail switches the measurement to
  // the oval guide.
  function trackFace(id, onFail) {
    var errors = 0;
    function tick() {
      faceTimer = 0;
      if (id !== runId || !landmarker) return;
      var started = performance.now();
      if (video.readyState >= 2 && video.videoWidth) {
        try {
          var result = landmarker.detectForVideo(video, started);
          var points = result && result.faceLandmarks && result.faceLandmarks[0];
          tracker.update(points || null, started, performance.now() - started, video.videoHeight / video.videoWidth);
          errors = 0;
        } catch (e) {
          errors++;
          if (errors > 5) { tracker.reset(); onFail(); return; }
        }
      }
      faceTimer = setTimeout(tick, tracker.nextDelay());
    }
    tick();
  }

  function stop() {
    runId++;
    if (frameLoop) frameLoop.stop();
    frameLoop = null;
    clearTimeout(faceTimer); faceTimer = 0;
    tracker.reset();
    if (stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
    stream = null;
    video.srcObject = null;
    video.className = '';
    drawWave(null);
    sizeCanvas(overlay);
  }

  function torchCapable(track) {
    try { return !!(track && track.getCapabilities && track.getCapabilities().torch); } catch (e) { return false; }
  }

  function stopStream(s) {
    if (s) s.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
  }

  // Phones with several back cameras sometimes open one without the flash
  // beside it: try the other back cameras for one that has it.
  function preferTorchCamera(s, constraints) {
    var track = s.getVideoTracks()[0];
    var supported = navigator.mediaDevices.getSupportedConstraints ? navigator.mediaDevices.getSupportedConstraints() : {};
    if (!supported.torch || torchCapable(track) || !navigator.mediaDevices.enumerateDevices) return Promise.resolve(s);
    var current = track.getSettings ? track.getSettings().deviceId : '';
    return pulseWithin(navigator.mediaDevices.enumerateDevices(), DEVICES_WAIT_MS, []).then(function (devices) {
      var backs = devices.filter(function (d) {
        return d.kind === 'videoinput' && d.deviceId && d.deviceId !== current && /back|rear|environment/i.test(d.label || '');
      }).slice(0, 3);
      if (!backs.length) return s;
      stopStream(s);
      var rest = { width: constraints.width, height: constraints.height, frameRate: constraints.frameRate };
      function tryNext(i) {
        if (i >= backs.length) return navigator.mediaDevices.getUserMedia({ audio: false, video: constraints });
        rest.deviceId = { exact: backs[i].deviceId };
        return navigator.mediaDevices.getUserMedia({ audio: false, video: rest }).then(function (candidate) {
          if (torchCapable(candidate.getVideoTracks()[0])) return candidate;
          stopStream(candidate);
          return tryNext(i + 1);
        }, function () { return tryNext(i + 1); });
      }
      return tryNext(0);
    }, function () { return s; });
  }

  function turnOnTorch(track) {
    if (!torchCapable(track)) return Promise.resolve(false);
    return track.applyConstraints({ advanced: [{ torch: true }] }).catch(function () {
      return track.applyConstraints({ torch: true });
    }).then(function () {
      var settings = track.getSettings ? track.getSettings() : {};
      return settings.torch !== false;
    }, function () { return false; });
  }

  function start(mode) {
    stop();
    var id = runId;
    mode = mode === 'face' ? 'face' : 'finger';
    document.body.className = mode === 'face' ? 'face' : '';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      post({ type: 'camera-error', name: 'NotSupportedError', message: 'getUserMedia is not available' });
      return;
    }
    var constraints = mode === 'face'
      ? { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }
      : { facingMode: { ideal: 'environment' }, width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 30 } };
    navigator.mediaDevices.getUserMedia({ audio: false, video: constraints }).then(function (s) {
      return mode === 'finger' ? preferTorchCamera(s, constraints) : s;
    }).then(function (s) {
      if (id !== runId) { stopStream(s); return; }
      stream = s;
      var track = s.getVideoTracks()[0];
      track.addEventListener('ended', function () {
        if (id === runId) { stop(); post({ type: 'camera-ended' }); }
      });
      video.srcObject = s;
      video.className = 'on';
      var playing = video.play ? video.play() : null;
      return pulseWithin(Promise.resolve(playing).catch(function () {}), PLAY_WAIT_MS).then(function () {
        return mode === 'finger' ? pulseWithin(turnOnTorch(track), TORCH_WAIT_MS, false) : false;
      }).then(function (torch) {
        if (id !== runId) return;
        post({ type: 'ready', mode: mode, torch: torch });
        var how = { mode: mode, torch: torch, tracking: mode === 'face' ? 'loading' : null, track: track };
        if (mode === 'face') {
          var decided = false;
          var giveUp = setTimeout(function () {
            if (decided || id !== runId) return;
            decided = true;
            how.tracking = 'guide';
            post({ type: 'tracking', tracking: 'guide' });
          }, MODEL_WAIT_MS);
          loadLandmarker().then(function () {
            if (decided || id !== runId) return;
            decided = true;
            clearTimeout(giveUp);
            how.tracking = 'landmarks';
            post({ type: 'tracking', tracking: 'landmarks' });
            trackFace(id, function () {
              if (id !== runId) return;
              how.tracking = 'guide';
              post({ type: 'tracking', tracking: 'guide' });
            });
          }, function () {
            if (decided || id !== runId) return;
            decided = true;
            clearTimeout(giveUp);
            how.tracking = 'guide';
            post({ type: 'tracking', tracking: 'guide' });
          });
        }
        measure(id, how);
      });
    }).catch(function (error) {
      if (id !== runId) return;
      post({ type: 'camera-error', name: (error && error.name) || 'Error', message: (error && error.message) || '' });
    });
  }

  function measure(id, how) {
    var session = createPulseSession({ mode: how.mode });
    // Fingertip: keeps the flash on and the picture measurable.
    var camera = how.mode === 'finger' ? createPulseCamera(how.track, { torch: how.torch }) : null;
    var lastPost = 0, lastOverlay = 0, wasContact = false, tip = null;
    var noPictureSince = null;

    function sampleFrame(now) {
      if (id !== runId) return;
      if (video.readyState < 2 || !video.videoWidth) {
        if (noPictureSince === null) noPictureSince = now;
        else if (now - noPictureSince > NO_PICTURE_MS) {
          stop();
          post({ type: 'no-result', mode: how.mode, torch: how.torch, reason: 'no-picture' });
        }
        return;
      }
      noPictureSince = null;
      var w, h, state;
      if (how.mode === 'finger') {
        w = FINGER_W; h = FINGER_H;
        if (sample.width !== w) sample.width = w;
        if (sample.height !== h) sample.height = h;
        sctx.imageSmoothingQuality = 'high'; // average the whole frame into the small sample (less noise)
        sctx.drawImage(video, 0, 0, w, h);
        var c = readFingerColour(sctx, w, h);
        camera.update(now, c.r, c.g, c.b);
        state = session.push(now, c.r, c.g, c.b, c.covered);
      } else {
        w = FACE_W; h = Math.max(2, Math.round(FACE_W * video.videoHeight / video.videoWidth));
        if (sample.width !== w) sample.width = w;
        if (sample.height !== h) sample.height = h;
        sctx.drawImage(video, 0, 0, w, h);
        var marks = how.tracking === 'landmarks' ? tracker.current(performance.now()) : null;
        var f = how.tracking === 'loading' || (how.tracking === 'landmarks' && !marks)
          ? null
          : readFaceColour(sctx, w, h, marks);
        var close = !f || how.tracking !== 'landmarks' || f.size >= MIN_FACE_SIZE;
        tip = how.tracking === 'loading' ? null
          : f && !f.covered && (f.look === 'bright' || f.look === 'dark') ? f.look
          : !f || !f.covered ? 'find' : !close ? 'closer' : null;
        state = f ? session.push(now, f.r, f.g, f.b, f.covered && close) : session.push(now, 0, 0, 0, false);
        if (now - lastOverlay > 90) {
          lastOverlay = now;
          drawOverlay(f && f.covered ? f.regions : null, w, h, how.tracking === 'landmarks');
        }
      }
      if (state.estimate) drawWave(state.estimate.wave);
      if (wasContact && !state.contact) drawWave(null);
      wasContact = state.contact;
      if (now - lastPost > 150 || state.done) {
        lastPost = now;
        post({ type: 'frame', contact: state.contact, away: state.away, progress: state.progress, extended: state.extended,
               live: state.live, quality: state.quality, hint: state.hint, tip: tip, tracking: how.tracking });
      }
      if (state.done) {
        stop();
        post(state.result
          ? { type: 'result', bpm: state.result.bpm, quality: state.result.quality, mode: how.mode }
          : { type: 'no-result', mode: how.mode, torch: how.torch, reason: state.reason });
      }
    }

    // One sample per camera frame; a timer takes over if the WebView stops
    // reporting frames, so a scan can't hang.
    frameLoop = createPulseFrameLoop(video, function (now) {
      if (id === runId) sampleFrame(now);
    });
  }

  window.__hrHandle = function (command) {
    if (!command) return;
    if (command.type === 'start') start(command.mode);
    else if (command.type === 'stop') stop();
  };
  drawWave(null);
  post({ type: 'loaded' });
})();
</script>
</body>
</html>`;
