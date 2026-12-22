/**
 * One detection engine for every page that reads a face in a WebView, as
 * plain JavaScript: the Emotion detector screen (expressionLabHtml.ts) and the
 * hidden detector of a chat (expressionDetectorHtml.ts). Both run this same
 * code, so a chat reads a face exactly as that screen does: same camera
 * settings, same model (faceModelPage.ts), same classifier
 * (expressionClassifierSource.ts), same pace.
 *
 * createMoodEngine({ video, post, onFrame, onStart, onStop }) gives
 * { start, stop, setProfile, preload, delegate }:
 * - start() opens the front camera (video only: the microphone is never asked
 *   for) and loads the model side by side. A model that does not load is
 *   tried again a few times before the page gives up: on a phone the usual
 *   reason is a network that dropped for a moment, not a WebView that cannot
 *   run it.
 * - Each analysed picture goes to onFrame(seen, out, inside, startedAt):
 *   the face model's result, the classifier's result and its inspect().
 * - While the page is hidden no pictures are analysed.
 * - It posts: loading | ready { delegate, width, height, loadMs } |
 *   camera-error { name, message } | camera-ended | unsupported { message }.
 *
 * createShownMood() turns what the classifier says about each picture into
 * the one mood the Emotion detector screen names on its big line, steady
 * enough to send to a friend: the mood when it is sure, "Maybe ..." when it
 * only leans to one, Neutral otherwise.
 *
 * The text must not contain backticks, backslashes or "${" of its own.
 */
export const MOOD_ENGINE_JS = `
function createMoodEngine(options) {
  var HIDDEN_POLL_MS = 500;
  var MAX_CONSECUTIVE_ERRORS = 5;
  // Waits before loading the model again after it failed.
  var LOAD_RETRY_MS = [1500, 4000];

  var video = options.video;
  var post = options.post;
  var stream = null;
  var cameraRequest = null;
  var cameraGen = 0;
  var wanted = false;
  var runId = 0;
  var timer = null;
  var classifier = createExpressionClassifier();
  var model = createFaceModel(function () { post({ type: 'loading' }); });
  var pace = createPace();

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
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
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

  // The model, loaded again after a failure while this run is still wanted.
  function loadModel(id, attempt) {
    return model.load().catch(function (error) {
      if (id !== runId || !wanted || attempt >= LOAD_RETRY_MS.length) throw error;
      return new Promise(function (resolve) {
        setTimeout(resolve, LOAD_RETRY_MS[attempt]);
      }).then(function () {
        if (id !== runId || !wanted) throw error;
        return loadModel(id, attempt + 1);
      });
    });
  }

  // The model cannot run here: release the camera and tell the app.
  function giveUp(error) {
    stop();
    post({ type: 'unsupported', message: errorText(error) });
  }

  function loop(id) {
    var lastVideoTime = -1;
    var errors = 0;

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
          var out = classifier.update(seen.frame, startedAt);
          options.onFrame(seen, out, classifier.inspect(), startedAt);
        } catch (error) {
          errors += 1;
          if (errors >= MAX_CONSECUTIVE_ERRORS) {
            var retry = model.retryOnCpu();
            if (!retry) { giveUp(error); return; }
            retry.then(function () {
              if (id === runId && wanted) { errors = 0; timer = setTimeout(tick, 0); }
            }, function (loadError) {
              if (id === runId) giveUp(loadError);
            });
            return;
          }
        }
      }
      timer = setTimeout(tick, pace.next(startedAt, performance.now() - startedAt));
    }
    tick();
  }

  function start() {
    var fresh = !wanted;
    wanted = true;
    var id = ++runId;
    if (timer) clearTimeout(timer);
    timer = null;
    // A new run reports the current mood again, as nobody saw one meanwhile.
    if (fresh) classifier.reset();
    if (options.onStart) options.onStart(fresh);
    var startedAt = performance.now();
    var cameraFailed = false;
    var camera = startCamera().catch(function (error) {
      cameraFailed = true;
      if (id === runId) post({ type: 'camera-error', name: (error && error.name) || 'Error', message: errorText(error) });
    });
    var loaded = loadModel(id, 0).catch(function (error) {
      if (id === runId) giveUp(error);
      throw error;
    });
    Promise.all([camera, loaded]).then(function () {
      if (id !== runId || !wanted || cameraFailed) return;
      post({
        type: 'ready',
        delegate: model.delegate(),
        width: video.videoWidth,
        height: video.videoHeight,
        loadMs: Math.round(performance.now() - startedAt)
      });
      loop(id);
    }, function () {});
  }

  function stop() {
    wanted = false;
    runId += 1;
    if (timer) clearTimeout(timer);
    timer = null;
    stopCamera();
    classifier.reset();
    if (options.onStop) options.onStop();
  }

  return {
    start: start,
    stop: stop,
    setProfile: function (profile) { classifier.setProfile(profile); },
    // Gets the model ready before it is needed. A failure is reported by start().
    preload: function () { model.load().catch(function () {}); },
    delegate: function () { return model.delegate(); }
  };
}

// How the Emotion detector screen names a mood it only leans to ("Maybe happy").
var MOOD_NAMES = {
  Smiling: 'happy',
  Angry: 'angry',
  Sad: 'sad',
  Fear: 'scared',
  Disgust: 'disgusted',
  Surprised: 'surprised'
};

/**
 * The mood on the Emotion detector screen's big line, one picture after the
 * other: update(out, inside, now) takes the classifier's result and its
 * inspect() and gives
 *   { label, expression, emoji, confidence, maybe, text, reaction, changed }.
 * - Sure of a mood (or laughing, speaking): that label, as the classifier
 *   gives it. It has held it long enough already.
 * - Not sure, but leaning to one mood: that mood with maybe = true and the
 *   text "Maybe happy". A lean must last a moment before it counts and is
 *   kept a moment after it was last seen, so a face at the edge does not
 *   flicker between the two.
 * - Otherwise Neutral.
 * 'reaction' is the emoji of the feeling on the face, '' when there is none
 * (relaxed, or speaking without a mood): what a message is reacted with.
 * Pictures without a face, or with the head turned away, change nothing.
 */
function createShownMood() {
  var LEAN_HOLD_MS = 250;
  var LEAN_KEEP_MS = 500;
  var shown = null;
  var lean = null; // { label, since, lastAt }

  function feelingOf(label, expression) {
    if (label === 'Neutral') return null;
    if (label !== 'Speaking') return label;
    var found = null;
    Object.keys(EMOTION_WORDS).forEach(function (mood) {
      if (EMOTION_WORDS[mood] === expression) found = mood;
    });
    return found;
  }

  function sure(out) {
    var feeling = feelingOf(out.label, out.expression);
    return {
      label: out.label,
      expression: out.expression || 'none',
      emoji: out.emoji || EXPRESSION_EMOJI[out.label] || '',
      confidence: out.confidence,
      maybe: false,
      text: out.label,
      reaction: feeling ? EXPRESSION_EMOJI[feeling] : ''
    };
  }

  function leaning(label, inside) {
    return {
      label: label,
      expression: 'none',
      emoji: EXPRESSION_EMOJI[label],
      confidence: (inside.probabilities && inside.probabilities[label]) || 0.5,
      maybe: true,
      text: 'Maybe ' + (MOOD_NAMES[label] || label.toLowerCase()),
      reaction: EXPRESSION_EMOJI[label]
    };
  }

  function result(changed) {
    var out = {};
    Object.keys(shown).forEach(function (key) { out[key] = shown[key]; });
    out.changed = changed;
    return out;
  }

  function update(out, inside, now) {
    if (!out || !out.label || !inside || !inside.face || inside.reliable === false) {
      return shown ? result(false) : { label: null, changed: false };
    }
    var next;
    if (out.label !== 'Neutral') {
      lean = null;
      next = sure(out);
    } else if (inside.maybe) {
      if (!lean || lean.label !== inside.maybe) {
        // A mood it was sure of a moment ago and still leans to needs no wait.
        var carried = shown && shown.label === inside.maybe;
        lean = { label: inside.maybe, since: carried ? now - LEAN_HOLD_MS : now, lastAt: now };
      }
      lean.lastAt = now;
      if (now - lean.since >= LEAN_HOLD_MS) next = leaning(lean.label, inside);
      else if (shown && shown.maybe) next = shown;
      else next = sure(out);
    } else if (lean && shown && shown.maybe && now - lean.lastAt < LEAN_KEEP_MS) {
      next = shown;
    } else {
      lean = null;
      next = sure(out);
    }
    var changed = !shown || shown.label !== next.label || shown.expression !== next.expression || shown.maybe !== next.maybe;
    shown = next;
    return result(changed);
  }

  return {
    update: update,
    reset: function () { shown = null; lean = null; }
  };
}
`;
