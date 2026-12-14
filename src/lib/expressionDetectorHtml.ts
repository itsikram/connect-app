import { EXPRESSION_CLASSIFIER_JS } from './expressionClassifierSource';

/**
 * Hidden page for ExpressionDetector's WebView: detects the user's facial
 * expression on the phone, in real time.
 *
 * It replaces still photos sent to the face service. Each photo took
 * 150-400 ms to take and then crossed Connect's server and the face host
 * and came back (about 1-2 frames a second), so friends saw a change
 * seconds late. Here a live getUserMedia stream goes through MediaPipe Face
 * Landmarker at ~15 frames a second and the classifier shared with the
 * website (expressionClassifierSource.ts) turns the blendshapes into a
 * label. Only label changes leave the page.
 *
 * Same origin trick as the face login page and the call engine: the app
 * loads this HTML with baseUrl https://localhost/ so getUserMedia is allowed.
 * The MediaPipe runtime (~9.5 MB) and model (~3.7 MB) come from public CDNs
 * and stay in the WebView's HTTP cache.
 *
 * Commands arrive through window.__exprHandle({ type }):
 *   start | stop
 * The camera is video only (audio: false): the microphone is never asked
 * for, so voice notes, voice typing and calls keep it. While the page is
 * hidden no frames are analysed.
 * Events go to React Native as JSON through window.ReactNativeWebView:
 *   loaded | loading | ready { delegate, width, height }
 *   expression { label, expression, emoji, confidence }
 *   camera-error { name, message } | camera-ended | unsupported { message }
 *   stats { fps, faceRatio }
 */

// Must match web/src/utils/onDeviceExpressions.js (and web's installed
// @mediapipe/tasks-vision): the JS bundle and the wasm runtime are one release.
export const TASKS_VISION_VERSION = '0.10.22-rc.20250304';

export const EXPRESSION_DETECTOR_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }
  /* Kept inside the viewport: Android pauses muted videos it thinks are off screen. */
  #video { width: 100%; height: 100%; object-fit: cover; display: block; }
</style>
</head>
<body>
<video id="video" muted playsinline></video>
<script>
${EXPRESSION_CLASSIFIER_JS}
</script>
<script>
(function () {
  var VERSION = '${TASKS_VISION_VERSION}';
  var BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + VERSION;
  var MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  var FRAME_INTERVAL_MS = 66;
  var HIDDEN_POLL_MS = 1000;
  var MAX_CONSECUTIVE_ERRORS = 5;
  var STATS_EVERY_MS = 10000;

  var video = document.getElementById('video');
  var stream = null;
  var cameraRequest = null;
  var cameraGen = 0;
  var landmarker = null;
  var loading = null;
  var delegate = null;
  var useCpu = false;
  var wanted = false;
  var runId = 0;
  var timer = null;
  var classifier = createExpressionClassifier();

  function post(message) {
    try {
      window.ReactNativeWebView.postMessage(JSON.stringify(message));
    } catch (e) {}
  }

  function errorText(error) {
    return String((error && (error.message || error.name)) || error || 'unknown error');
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
    }).then(function (created) {
      delegate = kind;
      return created;
    });
  }

  function loadLandmarker() {
    if (landmarker) return Promise.resolve(landmarker);
    if (loading) return loading;
    post({ type: 'loading' });
    loading = import(BASE + '/vision_bundle.mjs')
      .then(function (vision) {
        return vision.FilesetResolver.forVisionTasks(BASE + '/wasm').then(function (fileset) {
          if (useCpu) return createLandmarker(vision, fileset, 'CPU');
          return createLandmarker(vision, fileset, 'GPU').catch(function () {
            useCpu = true;
            return createLandmarker(vision, fileset, 'CPU');
          });
        });
      })
      .then(function (created) {
        landmarker = created;
        loading = null;
        return created;
      }, function (error) {
        loading = null;
        throw error;
      });
    return loading;
  }

  function closeLandmarker(instance) {
    try { if (instance && instance.close) instance.close(); } catch (e) {}
  }

  function stopCamera() {
    // A getUserMedia still pending is dropped when it resolves.
    cameraGen += 1;
    cameraRequest = null;
    if (stream) {
      stream.getTracks().forEach(function (track) {
        try { track.stop(); } catch (e) {}
      });
    }
    stream = null;
    video.srcObject = null;
  }

  function startCamera() {
    if (stream) return Promise.resolve();
    // One request at a time: a second one would leave the first stream open.
    if (cameraRequest) return cameraRequest;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject({ name: 'NotSupportedError', message: 'getUserMedia is not available' });
    }
    var gen = cameraGen;
    var request = navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 15, max: 30 }
      },
      audio: false
    }).then(function (granted) {
      if (cameraRequest === request) cameraRequest = null;
      if (!wanted || gen !== cameraGen || stream) {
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
    }, function (error) {
      if (cameraRequest === request) cameraRequest = null;
      throw error;
    });
    cameraRequest = request;
    return request;
  }

  function loop(id) {
    var lastVideoTime = -1;
    var errors = 0;
    var frames = 0;
    var faceFrames = 0;
    var statsSince = performance.now();

    function tick() {
      timer = null;
      if (id !== runId || !wanted) return;
      // App in the background or the view hidden: no inference.
      if (document.hidden) {
        timer = setTimeout(tick, HIDDEN_POLL_MS);
        return;
      }
      var startedAt = performance.now();
      if (landmarker && video.readyState >= 2 && video.videoWidth > 0 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        try {
          var result = landmarker.detectForVideo(video, startedAt);
          errors = 0;
          frames += 1;
          var landmarks = result && result.faceLandmarks && result.faceLandmarks[0];
          var shapes = result && result.faceBlendshapes && result.faceBlendshapes[0];
          var frame = null;
          if (landmarks && shapes && shapes.categories) {
            faceFrames += 1;
            frame = { blendshapes: blendshapeMap(shapes.categories), pose: poseFromLandmarks(landmarks) };
          }
          var out = classifier.update(frame, startedAt);
          if (out.changed && out.label) {
            post({
              type: 'expression',
              label: out.label,
              expression: out.expression,
              emoji: out.emoji,
              confidence: Math.round(out.confidence * 100) / 100
            });
          }
        } catch (error) {
          errors += 1;
          if (errors >= MAX_CONSECUTIVE_ERRORS) {
            if (!useCpu) {
              // A lost GPU context: try once more on the CPU.
              useCpu = true;
              closeLandmarker(landmarker);
              landmarker = null;
              loadLandmarker().then(function () {
                if (id === runId && wanted) { errors = 0; timer = setTimeout(tick, 0); }
              }, function (loadError) {
                if (id === runId) giveUp(loadError);
              });
              return;
            }
            giveUp(error);
            return;
          }
        }
      }
      var now = performance.now();
      if (now - statsSince >= STATS_EVERY_MS) {
        var seconds = (now - statsSince) / 1000;
        post({ type: 'stats', fps: Math.round((frames / seconds) * 10) / 10, faceRatio: frames ? Math.round((faceFrames / frames) * 100) / 100 : 0, delegate: delegate });
        frames = 0;
        faceFrames = 0;
        statsSince = now;
      }
      var spent = now - startedAt;
      timer = setTimeout(tick, Math.max(FRAME_INTERVAL_MS - spent, spent * 0.5, 15));
    }
    tick();
  }

  // The model cannot run here: release the camera and tell the app.
  function giveUp(error) {
    stop();
    post({ type: 'unsupported', message: errorText(error) });
  }

  function start() {
    wanted = true;
    var id = ++runId;
    var cameraFailed = false;
    var camera = startCamera().catch(function (error) {
      cameraFailed = true;
      post({ type: 'camera-error', name: (error && error.name) || 'Error', message: errorText(error) });
    });
    var model = loadLandmarker().catch(function (error) {
      if (id === runId) giveUp(error);
      throw error;
    });
    Promise.all([camera, model]).then(function () {
      if (id !== runId || !wanted || cameraFailed) return;
      post({ type: 'ready', delegate: delegate, width: video.videoWidth, height: video.videoHeight });
      if (timer) clearTimeout(timer);
      loop(id);
    }, function () {});
  }

  function stop() {
    wanted = false;
    runId += 1;
    if (timer) clearTimeout(timer);
    timer = null;
    stopCamera();
    // A restart reports the current expression again, as the friend may
    // have seen nothing while the camera was off.
    classifier.reset();
  }

  window.__exprHandle = function (command) {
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
