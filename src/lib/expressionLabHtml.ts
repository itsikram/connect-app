import { EXPRESSION_CLASSIFIER_JS } from './expressionClassifierSource';
import { FACE_MODEL_JS } from './faceModelPage';
import { MOOD_ENGINE_JS } from './moodEnginePage';

/**
 * Visible camera page for EmotionDetectorScreen (Menu → Emotions).
 *
 * Runs the same engine as a chat's hidden detector (moodEnginePage.ts: the
 * camera, the face model from faceModelPage.ts, the shared classifier in
 * expressionClassifierSource.ts), but shows the camera with the tracked face
 * points drawn on it and reports what the classifier sees. The guided runs
 * ("Teach it your face", the accuracy check) happen in here too, as they need
 * every analysed picture.
 *
 * Commands arrive through window.__labHandle({ type }):
 *   start | stop | profile { profile }   (what the person taught, or null)
 *   guide { kind: 'train' | 'check' } | guide-cancel
 * Events go to React Native as JSON through window.ReactNativeWebView:
 *   loaded | loading | ready { delegate, width, height, loadMs }
 *   frame { label, mood, expression, emoji, confidence, face, reliable, emotion,
 *           maybe, probabilities, moods: { label: ms }, guide, fps, ms,
 *           delegate }   (about 8 a second; guide is createGuidedRun's state)
 *   expression { label, expression }   (on each change; label may be Unsure)
 *   guide-done { kind: 'train', profile, weak }
 *   guide-done { kind: 'check', right, wrong, unsure, total, steps }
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
${FACE_MODEL_JS}
${MOOD_ENGINE_JS}
</script>
<script>
(function () {
  var REPORT_EVERY_MS = 125;
  // Face outline, brows, eyes, nose and lips.
  var POINTS = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377,
    152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 70, 63, 105, 66,
    107, 336, 296, 334, 293, 300, 33, 160, 158, 133, 153, 144, 362, 385, 387, 263, 373, 380, 1, 4, 61,
    291, 0, 17, 13, 14, 78, 308, 39, 269, 181, 405];

  var video = document.getElementById('video');
  var canvas = document.getElementById('overlay');
  // The shown label's share of this session, and the guided run in progress.
  var moods = {};
  var moodAt = null;
  var guide = null;
  // The last two seconds of analysed pictures, and when the app last heard.
  var recent = [];
  var lastReport = 0;

  function post(message) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) {}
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

  function countMood(label, now) {
    // A gap (app hidden, nobody in view) is not time spent in a mood.
    if (moodAt !== null && label && now - moodAt < 1000) moods[label] = (moods[label] || 0) + (now - moodAt);
    moodAt = label ? now : null;
  }

  function finishGuide() {
    var done = guide;
    guide = null;
    var message = { type: 'guide-done', kind: done.kind };
    if (done.kind === 'train') {
      var built = buildFaceProfile(done.run.steps(), Date.now());
      if (built.profile) engine.setProfile(built.profile);
      message.profile = built.profile;
      message.weak = built.weak;
    } else {
      var score = scoreCheck(done.run.steps());
      message.right = score.right;
      message.wrong = score.wrong;
      message.unsure = score.unsure;
      message.total = score.total;
      message.steps = score.steps;
    }
    post(message);
  }

  function report(out, inside, now) {
    var span = recent.length > 1 ? (recent[recent.length - 1].at - recent[0].at) / 1000 : 0;
    var total = 0;
    for (var r = 0; r < recent.length; r++) total += recent[r].ms;
    var state = guide ? guide.run.state(now) : null;
    if (state) state.kind = guide.kind;
    post({
      type: 'frame',
      label: out.label,
      mood: ownMood(out.label, inside),
      expression: out.expression,
      emoji: out.emoji,
      confidence: round(out.confidence),
      face: !!inside.face,
      reliable: inside.reliable !== false,
      emotion: inside.emotion || null,
      maybe: inside.maybe || null,
      probabilities: roundAll(inside.probabilities),
      moods: moods,
      guide: state,
      fps: span > 0 ? Math.round(((recent.length - 1) / span) * 10) / 10 : 0,
      ms: recent.length ? Math.round(total / recent.length) : 0,
      delegate: engine.delegate()
    });
  }

  var engine = createMoodEngine({
    video: video,
    post: post,
    onStart: function () {
      moods = {};
      moodAt = null;
      guide = null;
      recent = [];
      lastReport = 0;
    },
    onStop: function () {
      guide = null;
      clearOverlay();
    },
    onFrame: function (seen, out, inside, startedAt) {
      drawOverlay(seen.landmarks, inside.reliable !== false);
      countMood(inside.face ? ownMood(out.label, inside) : null, startedAt);
      if (guide) {
        guide.run.add(inside, startedAt);
        if (guide.run.state(startedAt).phase === 'done') finishGuide();
      }
      if (out.changed && out.label) {
        post({ type: 'expression', label: ownMood(out.label, inside), expression: out.expression });
      }
      recent.push({ at: startedAt, ms: performance.now() - startedAt });
      while (recent.length && startedAt - recent[0].at > 2000) recent.shift();
      if (startedAt - lastReport >= REPORT_EVERY_MS) {
        lastReport = startedAt;
        report(out, inside, startedAt);
      }
    }
  });

  window.__labHandle = function (command) {
    if (!command || typeof command !== 'object') return;
    if (command.type === 'start') engine.start();
    else if (command.type === 'stop') engine.stop();
    else if (command.type === 'profile') engine.setProfile(command.profile);
    else if (command.type === 'guide') {
      guide = { kind: command.kind, run: createGuidedRun(command.kind === 'train' ? TRAIN_ORDER : CHECK_ORDER()) };
    } else if (command.type === 'guide-cancel') guide = null;
  };
  window.addEventListener('pagehide', engine.stop);
  post({ type: 'loaded' });
  // Gets ready while the person reads the screen, so Start is quick. If it
  // fails, Start tries again and reports it.
  engine.preload();
})();
</script>
</body>
</html>`;
