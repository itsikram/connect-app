/**
 * The face model for the pages that read expressions in a WebView
 * (expressionDetectorHtml.ts, expressionLabHtml.ts), as plain JavaScript. The
 * website's counterpart is web/src/utils/onDeviceExpressions.js.
 *
 * The MediaPipe runtime (~2 MB compressed) is cached by the WebView for a
 * year, but the model's host only allows one hour, so the model is kept in
 * Cache Storage and downloaded once per phone. Both load side by side.
 *
 * The text must not contain backticks, backslashes or "${" of its own.
 */

// Must match web/src/utils/onDeviceExpressions.js (and web's installed
// @mediapipe/tasks-vision): the JS bundle and the wasm runtime are one release.
export const TASKS_VISION_VERSION = '0.10.22-rc.20250304';

export const FACE_MODEL_JS = `
function createFaceModel(onLoading) {
  var VERSION = '${TASKS_VISION_VERSION}';
  var BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + VERSION;
  var MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  var CACHE_NAME = 'connect-face-model-v1';
  // A cached copy smaller than this is a broken download, not the model.
  var MIN_MODEL_BYTES = 1000000;

  var landmarker = null;
  var loading = null;
  var delegate = null;
  var useCpu = false;

  function savedModel() {
    if (typeof caches === 'undefined') return Promise.resolve(null);
    return caches.open(CACHE_NAME).then(function (cache) {
      return cache.match(MODEL_URL);
    }).then(function (saved) {
      return saved ? saved.arrayBuffer() : null;
    }).then(function (buffer) {
      return buffer && buffer.byteLength >= MIN_MODEL_BYTES ? new Uint8Array(buffer) : null;
    }).catch(function () { return null; });
  }

  // The model's bytes, or null when they cannot be had this way (MediaPipe
  // then downloads the model itself).
  function modelBytes() {
    return savedModel().then(function (saved) {
      if (saved || typeof fetch === 'undefined') return saved;
      return fetch(MODEL_URL, { credentials: 'omit' }).then(function (response) {
        return response.ok ? response.arrayBuffer() : null;
      }).then(function (buffer) {
        if (!buffer || buffer.byteLength < MIN_MODEL_BYTES) return null;
        var bytes = new Uint8Array(buffer);
        if (typeof caches !== 'undefined') {
          caches.open(CACHE_NAME).then(function (cache) {
            return cache.put(MODEL_URL, new Response(bytes));
          }).catch(function () {});
        }
        return bytes;
      });
    }).catch(function () { return null; });
  }

  function create(vision, fileset, bytes, kind) {
    return vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: bytes
        ? { modelAssetBuffer: bytes, delegate: kind }
        : { modelAssetPath: MODEL_URL, delegate: kind },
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

  function load() {
    if (landmarker) return Promise.resolve(landmarker);
    if (loading) return loading;
    if (onLoading) onLoading();
    var model = modelBytes();
    loading = import(BASE + '/vision_bundle.mjs').then(function (vision) {
      return vision.FilesetResolver.forVisionTasks(BASE + '/wasm').then(function (fileset) {
        // MediaPipe asks for the wasm only after its loader script and the
        // model: put it in the WebView's cache meanwhile.
        if (fileset && fileset.wasmBinaryPath && typeof fetch !== 'undefined') {
          fetch(fileset.wasmBinaryPath).then(function (response) {
            return response.arrayBuffer();
          }).catch(function () {});
        }
        return model.then(function (bytes) {
          if (useCpu) return create(vision, fileset, bytes, 'CPU');
          return create(vision, fileset, bytes, 'GPU').catch(function () {
            useCpu = true;
            return create(vision, fileset, bytes, 'CPU');
          });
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

  // One analysed camera picture: { landmarks, frame }. 'frame' is what the
  // classifier takes, null when there is no face. Throws when the model fails.
  function read(video, now) {
    var result = landmarker.detectForVideo(video, now);
    var landmarks = result && result.faceLandmarks && result.faceLandmarks[0];
    var shapes = result && result.faceBlendshapes && result.faceBlendshapes[0];
    if (!landmarks || !shapes || !shapes.categories) return { landmarks: null, frame: null };
    return {
      landmarks: landmarks,
      frame: {
        blendshapes: blendshapeMap(shapes.categories),
        landmarks: landmarks,
        aspect: video.videoHeight / video.videoWidth,
        pose: poseFromLandmarks(landmarks)
      }
    };
  }

  // A lost GPU context: once more on the CPU. Null when already there.
  function retryOnCpu() {
    if (useCpu) return null;
    useCpu = true;
    try { if (landmarker && landmarker.close) landmarker.close(); } catch (e) {}
    landmarker = null;
    return load();
  }

  return {
    load: load,
    read: read,
    retryOnCpu: retryOnCpu,
    ready: function () { return !!landmarker; },
    delegate: function () { return delegate; }
  };
}

// When to look at the next picture: 20 a second on a phone that needs little
// time for one, about 15 on others, and a breather for slow ones.
function createPace() {
  var average = 16;
  var lastNew = -Infinity;
  return {
    // After an analysed picture that took 'spent' ms.
    next: function (startedAt, spent) {
      lastNew = startedAt;
      average += (spent - average) * 0.1;
      return Math.max((average <= 16 ? 50 : 66) - spent, spent * 0.5, 10);
    },
    // The camera had no new picture yet: look again soon, unless it stalled.
    retry: function (now) {
      return now - lastNew > 1000 ? 66 : 10;
    }
  };
}
`;
