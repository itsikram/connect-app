import { EXPRESSION_CLASSIFIER_JS } from './expressionClassifierSource';
import { FACE_MODEL_JS } from './faceModelPage';

/**
 * Hidden page for ExpressionDetector's WebView: detects the user's facial
 * expression on the phone, in real time.
 *
 * It replaces still photos sent to the face service. Each photo took
 * 150-400 ms to take and then crossed Connect's server and the face host
 * and came back (about 1-2 frames a second), so friends saw a change
 * seconds late. Here a live getUserMedia stream goes through MediaPipe Face
 * Landmarker at 15-20 frames a second (faceModelPage.ts) and the classifier
 * shared with the website (expressionClassifierSource.ts) turns the face into
 * a label. Only label changes leave the page.
 *
 * Same origin trick as the face login page and the call engine: the app
 * loads this HTML with baseUrl https://localhost/ so getUserMedia is allowed.
 *
 * Commands arrive through window.__exprHandle({ type }):
 *   start | stop | profile { profile }   (what the person taught, or null)
 * The camera is video only (audio: false): the microphone is never asked
 * for, so voice notes, voice typing and calls keep it. While the page is
 * hidden no frames are analysed.
 * Events go to React Native as JSON through window.ReactNativeWebView:
 *   loaded | loading | ready { delegate, width, height }
 *   expression { label, expression, emoji, confidence }
 *   camera-error { name, message } | camera-ended | unsupported { message }
 *   stats { fps, faceRatio }
 */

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
${FACE_MODEL_JS}
</script>
<script>
(function () {
  var HIDDEN_POLL_MS = 1000;
  var MAX_CONSECUTIVE_ERRORS = 5;
  var STATS_EVERY_MS = 10000;

  var video = document.getElementById('video');
  var stream = null;
  var cameraRequest = null;
  var cameraGen = 0;
  var wanted = false;
  var runId = 0;
  var timer = null;
  var classifier = createExpressionClassifier();
  var model = createFaceModel(function () { post({ type: 'loading' }); });
  var pace = createPace();

  function post(message) {
    try {
      window.ReactNativeWebView.postMessage(JSON.stringify(message));
    } catch (e) {}
  }

  function errorText(error) {
    return String((error && (error.message || error.name)) || error || 'unknown error');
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
        frameRate: { ideal: 24, max: 30 }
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
      if (model.ready() && video.readyState >= 2 && video.videoWidth > 0) {
        if (video.currentTime === lastVideoTime) {
          timer = setTimeout(tick, pace.retry(startedAt));
          return;
        }
        lastVideoTime = video.currentTime;
        try {
          var seen = model.read(video, startedAt);
          errors = 0;
          frames += 1;
          if (seen.frame) faceFrames += 1;
          var out = classifier.update(seen.frame, startedAt);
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
            var retry = model.retryOnCpu();
            if (retry) {
              retry.then(function () {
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
        post({ type: 'stats', fps: Math.round((frames / seconds) * 10) / 10, faceRatio: frames ? Math.round((faceFrames / frames) * 100) / 100 : 0, delegate: model.delegate() });
        frames = 0;
        faceFrames = 0;
        statsSince = now;
      }
      var spent = now - startedAt;
      timer = setTimeout(tick, pace.next(startedAt, spent));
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
    var loaded = model.load().catch(function (error) {
      if (id === runId) giveUp(error);
      throw error;
    });
    Promise.all([camera, loaded]).then(function () {
      if (id !== runId || !wanted || cameraFailed) return;
      post({ type: 'ready', delegate: model.delegate(), width: video.videoWidth, height: video.videoHeight });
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
    else if (command.type === 'profile') classifier.setProfile(command.profile);
  };

  window.addEventListener('pagehide', stop);
  post({ type: 'loaded' });
})();
</script>
</body>
</html>`;
