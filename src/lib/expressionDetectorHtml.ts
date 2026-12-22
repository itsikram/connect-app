import { EXPRESSION_CLASSIFIER_JS } from './expressionClassifierSource';
import { FACE_MODEL_JS } from './faceModelPage';
import { MOOD_ENGINE_JS } from './moodEnginePage';

/**
 * Hidden page for ExpressionDetector's WebView: reads the user's face on the
 * phone, in real time, for the chat that is open.
 *
 * It runs the same engine as the Emotion detector screen (moodEnginePage.ts:
 * camera, MediaPipe Face Landmarker, the classifier shared with the website)
 * and reports the mood that screen names on its big line: the mood when it is
 * sure, "Maybe ..." when it leans to one, Neutral otherwise
 * (createShownMood). Only changes leave the page, the moment they happen.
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
 *   loaded | loading | ready { delegate, width, height, loadMs }
 *   expression { label, expression, emoji, confidence, maybe, text, reaction }
 *     text: what a friend reads ("Smiling", "Maybe happy"); reaction: the
 *     emoji of the feeling on the face, '' when there is none
 *   camera-error { name, message } | camera-ended | unsupported { message }
 *   stats { fps, faceRatio, delegate }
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
${MOOD_ENGINE_JS}
</script>
<script>
(function () {
  var STATS_EVERY_MS = 10000;

  var frames = 0;
  var faceFrames = 0;
  var statsSince = 0;
  var mood = createShownMood();

  function post(message) {
    try {
      window.ReactNativeWebView.postMessage(JSON.stringify(message));
    } catch (e) {}
  }

  var engine = createMoodEngine({
    video: document.getElementById('video'),
    post: post,
    onStart: function () {
      frames = 0;
      faceFrames = 0;
      statsSince = performance.now();
    },
    // A restart reports the current mood again, as the friend may have seen
    // nothing while the camera was off.
    onStop: function () { mood.reset(); },
    onFrame: function (seen, out, inside, startedAt) {
      frames += 1;
      if (seen.frame) faceFrames += 1;
      var now = mood.update(out, inside, startedAt);
      if (now.changed && now.label) {
        post({
          type: 'expression',
          label: now.label,
          expression: now.expression,
          emoji: now.emoji,
          confidence: Math.round(now.confidence * 100) / 100,
          maybe: now.maybe,
          text: now.text,
          reaction: now.reaction
        });
      }
      if (startedAt - statsSince >= STATS_EVERY_MS) {
        var seconds = (startedAt - statsSince) / 1000;
        post({
          type: 'stats',
          fps: Math.round((frames / seconds) * 10) / 10,
          faceRatio: frames ? Math.round((faceFrames / frames) * 100) / 100 : 0,
          delegate: engine.delegate()
        });
        frames = 0;
        faceFrames = 0;
        statsSince = startedAt;
      }
    }
  });

  window.__exprHandle = function (command) {
    if (!command || typeof command !== 'object') return;
    if (command.type === 'start') engine.start();
    else if (command.type === 'stop') engine.stop();
    else if (command.type === 'profile') engine.setProfile(command.profile);
  };

  window.addEventListener('pagehide', engine.stop);
  post({ type: 'loaded' });
  // The page is only loaded for a chat that wants detection: get the model
  // ready at once, while the app is still sending start.
  engine.preload();
})();
</script>
</body>
</html>`;
