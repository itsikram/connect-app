import { EXPRESSION_CLASSIFIER_JS } from './expressionClassifierSource';
import { TASKS_VISION_VERSION } from './expressionDetectorHtml';

/**
 * Visible camera page for ExpressionTestScreen (Menu → Expression test).
 *
 * Runs exactly what a chat runs in its hidden detector (MediaPipe Face
 * Landmarker from the same CDN release, the shared classifier in
 * expressionClassifierSource.ts), but shows the camera with the tracked face
 * points drawn on it and reports what the classifier sees, so a user can
 * check that detection is quick and right on their phone.
 *
 * Commands arrive through window.__labHandle({ type }): start | stop
 * Events go to React Native as JSON through window.ReactNativeWebView:
 *   loaded | loading | ready { delegate, width, height, loadMs }
 *   frame { label, expression, emoji, confidence, face, reliable, emotion,
 *           scores, features, speaking, laughing, jawTransitions,
 *           jawAmplitude, candidate, candidateExpression, pendingMs,
 *           fps, ms, delegate }   (about 8 a second)
 *   expression { label, expression, emoji, confidence }   (on each change)
 *   camera-error { name, message } | camera-ended | unsupported { message }
 * The camera is video only; nothing leaves the phone.
 */
export const EXPRESSION_LAB_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0b0f17; }
  #stage { position: relative; width: 100%; height: 100%; }
  /* Mirrored like a selfie camera; the overlay is mirrored the same way. */
  #video, #overlay { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); }
  #overlay { pointer-events: none; }
</style>
</head>
<body>
<div id="stage">
  <video id="video" muted playsinline></video>
  <canvas id="overlay"></canvas>
</div>
<script>
${EXPRESSION_CLASSIFIER_JS}
</script>
<script>
(function () {
  var VERSION = '${TASKS_VISION_VERSION}';
  var BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + VERSION;
  var MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  var FRAME_INTERVAL_MS = 66;
  var REPORT_EVERY_MS = 125;
  var MAX_CONSECUTIVE_ERRORS = 5;
  // Face outline, brows, eyes, nose and lips.
  var POINTS = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
    152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 70, 63, 105, 66,
    107, 336, 296, 334, 293, 300, 33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380, 1, 4, 61,
    291, 0, 17, 13, 14, 78, 308, 39, 269, 181, 405];

  var video = document.getElementById('video');
  var canvas = document.getElementById('overlay');
  var stream = null;
  var landmarker = null;
  var loading = null;
  var delegate = null;
  var useCpu = false;
  var runId = 0;
  var timer = null;
  var classifier = createExpressionClassifier();

  function post(message) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) {}
  }
  function errorText(error) {
    return String((error && (error.message || error.name)) || error || 'unknown error');
  }
  function round(value) {
    return Math.round((Number(value) || 0) * 100) / 100;
  }
  function roundAll(object) {
    var out = {};
    if (!object) return out;
    Object.keys(object).forEach(function (key) { out[key] = round(object[key]); });
    return out;
  }

  function createLandmarker(vision, fileset, kind) {
    return vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: kind },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: false,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    }).then(function (created) { delegate = kind; return created; });
  }

  function loadLandmarker() {
    if (landmarker) return Promise.resolve(landmarker);
    if (loading) return loading;
    post({ type: 'loading' });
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

  function stopCamera() {
    if (stream) stream.getTracks().forEach(function (track) { try { track.stop(); } catch (e) {} });
    stream = null;
    video.srcObject = null;
  }

  function startCamera(id) {
    if (stream) return Promise.resolve();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject({ name: 'NotSupportedError', message: 'getUserMedia is not available' });
    }
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    }).then(function (granted) {
      if (id !== runId || stream) {
        granted.getTracks().forEach(function (track) { track.stop(); });
        return;
      }
      stream = granted;
      video.srcObject = granted;
      granted.getVideoTracks().forEach(function (track) {
        track.addEventListener('ended', function () {
          if (stream !== granted) return;
          stream = null;
          post({ type: 'camera-ended' });
        });
      });
      return video.play().catch(function () {});
    });
  }

  function clearOverlay() {
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  function drawOverlay(landmarks, reliable) {
    var width = canvas.clientWidth, height = canvas.clientHeight;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    if (!landmarks || !video.videoWidth) return;
    var scale = Math.max(width / video.videoWidth, height / video.videoHeight);
    var offsetX = (width - video.videoWidth * scale) / 2;
    var offsetY = (height - video.videoHeight * scale) / 2;
    ctx.fillStyle = reliable ? 'rgba(18, 200, 234, 0.9)' : 'rgba(248, 113, 113, 0.9)';
    for (var i = 0; i < POINTS.length; i++) {
      var point = landmarks[POINTS[i]];
      if (!point) continue;
      ctx.beginPath();
      ctx.arc(offsetX + point.x * video.videoWidth * scale, offsetY + point.y * video.videoHeight * scale, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function loop(id) {
    var lastVideoTime = -1;
    var errors = 0;
    var recent = [];
    var lastReport = 0;

    function tick() {
      timer = null;
      if (id !== runId) return;
      if (document.hidden) { timer = setTimeout(tick, 500); return; }
      var startedAt = performance.now();
      if (landmarker && video.readyState >= 2 && video.videoWidth > 0 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        try {
          var result = landmarker.detectForVideo(video, startedAt);
          errors = 0;
          var landmarks = result && result.faceLandmarks && result.faceLandmarks[0];
          var shapes = result && result.faceBlendshapes && result.faceBlendshapes[0];
          var frame = null;
          if (landmarks && shapes && shapes.categories) {
            frame = { blendshapes: blendshapeMap(shapes.categories), pose: poseFromLandmarks(landmarks) };
          }
          var out = classifier.update(frame, startedAt);
          var inside = classifier.inspect();
          drawOverlay(landmarks, inside.reliable !== false);
          if (out.changed && out.label) {
            post({ type: 'expression', label: out.label, expression: out.expression, emoji: out.emoji, confidence: round(out.confidence) });
          }
          var spent = performance.now() - startedAt;
          recent.push({ at: startedAt, ms: spent });
          while (recent.length && startedAt - recent[0].at > 2000) recent.shift();
          if (startedAt - lastReport >= REPORT_EVERY_MS) {
            lastReport = startedAt;
            var span = recent.length > 1 ? (recent[recent.length - 1].at - recent[0].at) / 1000 : 0;
            var total = 0;
            for (var r = 0; r < recent.length; r++) total += recent[r].ms;
            post({
              type: 'frame',
              label: out.label,
              expression: out.expression,
              emoji: out.emoji,
              confidence: round(out.confidence),
              face: !!inside.face,
              reliable: inside.reliable !== false,
              emotion: inside.emotion || null,
              scores: roundAll(inside.scores),
              features: roundAll(inside.features),
              speaking: !!inside.speaking,
              laughing: !!inside.laughing,
              jawTransitions: inside.jawTransitions || 0,
              jawAmplitude: round(inside.jawAmplitude),
              candidate: inside.candidate || null,
              candidateExpression: inside.candidateExpression || 'none',
              pendingMs: Math.round(inside.pendingMs || 0),
              fps: span > 0 ? Math.round(((recent.length - 1) / span) * 10) / 10 : 0,
              ms: recent.length ? Math.round(total / recent.length) : 0,
              delegate: delegate
            });
          }
        } catch (error) {
          errors += 1;
          if (errors >= MAX_CONSECUTIVE_ERRORS) {
            if (!useCpu) {
              useCpu = true;
              try { if (landmarker && landmarker.close) landmarker.close(); } catch (e) {}
              landmarker = null;
              loadLandmarker().then(function () {
                if (id === runId) { errors = 0; timer = setTimeout(tick, 0); }
              }, function (loadError) {
                if (id === runId) { stop(); post({ type: 'unsupported', message: errorText(loadError) }); }
              });
              return;
            }
            stop();
            post({ type: 'unsupported', message: errorText(error) });
            return;
          }
        }
      }
      var used = performance.now() - startedAt;
      timer = setTimeout(tick, Math.max(FRAME_INTERVAL_MS - used, used * 0.5, 15));
    }
    tick();
  }

  function start() {
    var id = ++runId;
    if (timer) clearTimeout(timer);
    timer = null;
    classifier.reset();
    var startedAt = performance.now();
    var cameraFailed = false;
    var camera = startCamera(id).catch(function (error) {
      cameraFailed = true;
      if (id === runId) post({ type: 'camera-error', name: (error && error.name) || 'Error', message: errorText(error) });
    });
    var model = loadLandmarker().catch(function (error) {
      if (id === runId) { stop(); post({ type: 'unsupported', message: errorText(error) }); }
      throw error;
    });
    Promise.all([camera, model]).then(function () {
      if (id !== runId || cameraFailed) return;
      post({ type: 'ready', delegate: delegate, width: video.videoWidth, height: video.videoHeight, loadMs: Math.round(performance.now() - startedAt) });
      loop(id);
    }, function () {});
  }

  function stop() {
    runId += 1;
    if (timer) clearTimeout(timer);
    timer = null;
    stopCamera();
    clearOverlay();
  }

  window.__labHandle = function (command) {
    if (!command || typeof command !== 'object') return;
    if (command.type === 'start') start();
    else if (command.type === 'stop') stop();
  };
  window.addEventListener('pagehide', stop);
  post({ type: 'loaded' });
})();
</script>
</body>
</html>`;
