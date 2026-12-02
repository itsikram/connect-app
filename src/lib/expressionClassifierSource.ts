/**
 * The expression classifier as plain JavaScript, for the detector page that
 * runs in a WebView (src/lib/expressionDetectorHtml.ts).
 *
 * This is web/src/utils/expressionClassifier.js word for word, minus the
 * `export` keywords, so the app and the website label the same face the
 * same way. Change both together; __tests__/expressionClassifier.test.ts runs
 * this copy. The text must not contain backticks, backslashes or "${".
 */
export const EXPRESSION_CLASSIFIER_JS = `
/**
 * Real-time facial expression classifier for MediaPipe Face Landmarker
 * blendshapes, run on the user's own device.
 *
 * Detection used to send camera frames to the face service (Connect server
 * -> face host -> back), which managed one or two frames a second and then
 * needed several frames to change its mind: friends saw a new expression
 * seconds late. Face Landmarker runs at ~15 frames a second in the browser
 * (and in the app's WebView), so the label is known in a fraction of a
 * second and only label changes cross the network.
 *
 * How a frame becomes a label:
 * - The 52 blendshapes are reduced to a few left/right-averaged features,
 *   smoothed with a short time-based EMA (frame-rate independent).
 * - Each person's resting face is learned as a baseline from relaxed frames
 *   (it rises only slowly and is capped per feature), so someone whose
 *   resting brows or mouth corners sit low is not read as angry or sad.
 * - Emotions are scored from the baseline-adjusted features; a label needs
 *   its enter threshold to appear and keeps it until it falls below 70%.
 * - Speaking and laughing come from the jaw opening and closing over the
 *   last 1.5 s, which needs a real frame rate to see at all.
 * - A new label must hold for a short time (120-300 ms) before it is shown,
 *   so single-frame flickers never reach the friend.
 * - Frames with the head turned far away or no face are skipped: the last
 *   label stays, and nothing is reported as "Neutral" for an empty frame.
 *
 * Keep in step with expo-connect-app/src/lib/expressionClassifierSource.ts.
 */

const EXPRESSION_EMOJI = {
  Smiling: "😄",
  Laughing: "😂",
  Speaking: "🗣️",
  Surprised: "😲",
  Fear: "😨",
  Angry: "😠",
  Sad: "😢",
  Disgust: "🤢",
  Neutral: "😐",
};

// The face service's words, sent as 'expression' next to Speaking
// ("Speaking • happy").
const EMOTION_WORDS = {
  Smiling: "happy",
  Surprised: "surprised",
  Fear: "fearful",
  Angry: "angry",
  Sad: "sad",
  Disgust: "disgusted",
};

const SMOOTH_TAU_MS = 70;
const BASELINE_DOWN_TAU_MS = 1000;
const BASELINE_UP_TAU_MS = 12000;
// While the face shows an expression, learn it into the baseline far more
// slowly, so a held smile or frown is not absorbed within seconds.
const BASELINE_UP_TAU_EXPRESSIVE_MS = 45000;
// A resting value above the cap is part of an expression, not the face.
const BASELINE_CAPS = {
  smile: 0.2,
  jawOpen: 0.1,
  browInnerUp: 0.3,
  browOuterUp: 0.25,
  browDown: 0.45,
  eyeWide: 0.2,
  eyeSquint: 0.5,
  frown: 0.35,
  sneer: 0.3,
  press: 0.4,
  stretch: 0.25,
  upperUp: 0.3,
  shrugLower: 0.4,
};
const FEATURE_KEYS = Object.keys(BASELINE_CAPS);
// The first frame may already show an expression (someone opens the chat
// smiling), so it only sets a small starting point for the features that
// carry expressions; the rest of the resting face is learned over time.
const FIRST_FRAME_CAPS = {
  ...BASELINE_CAPS,
  smile: 0.1,
  jawOpen: 0.05,
  browInnerUp: 0.15,
  browOuterUp: 0.15,
  eyeWide: 0.1,
  sneer: 0.1,
  upperUp: 0.1,
};

const ENTER = {
  Smiling: 0.32,
  Surprised: 0.42,
  Fear: 0.45,
  Angry: 0.42,
  Sad: 0.32,
  Disgust: 0.42,
};
const EXIT_RATIO = 0.7;
// For test and debug views: the score each emotion needs to appear.
const ENTER_THRESHOLDS = ENTER;

const SPEECH_WINDOW_MS = 1500;
const SPEECH_MIN_AMPLITUDE = 0.08;
const SPEECH_MIN_TRANSITIONS = 3;
// Pauses between words must not flip the label back and forth.
const SPEECH_HOLD_MS = 700;
// A gap this long between frames breaks the jaw history.
const MAX_FRAME_GAP_MS = 500;
const NO_FACE_RESET_MS = 1500;

const HOLD_MS = {
  Neutral: 300,
  Speaking: 60,
  Laughing: 120,
  Surprised: 120,
};
const DEFAULT_HOLD_MS = 160;

const clamp01 = (value) => (value <= 0 ? 0 : value >= 1 ? 1 : value);

/** MediaPipe's 'categories' array as a { name: score } object. */
function blendshapeMap(categories) {
  const map = {};
  if (!Array.isArray(categories)) return map;
  for (const category of categories) {
    if (category && category.categoryName) {
      map[category.categoryName] = Number(category.score) || 0;
    }
  }
  return map;
}

/**
 * Rough head pose from Face Landmarker's 478 normalized landmarks. Blendshapes
 * are unreliable with the head turned far away (a brow pushed up by the angle
 * reads as surprise), so those frames are skipped.
 */
function poseFromLandmarks(landmarks) {
  if (!Array.isArray(landmarks) || landmarks.length < 300) {
    return { reliable: false, yaw: 0.5, pitch: 0.5, eyeDistance: 0 };
  }
  const nose = landmarks[1];
  const eyeA = landmarks[33];
  const eyeB = landmarks[263];
  const lipTop = landmarks[13];
  const lipBottom = landmarks[14];
  const eyeSpan = eyeB.x - eyeA.x;
  const eyeDistance = Math.hypot(eyeSpan, eyeB.y - eyeA.y);
  // 0.5 when the nose sits midway between the eyes (facing the camera).
  const yaw = Math.abs(eyeSpan) > 1e-6 ? (nose.x - eyeA.x) / eyeSpan : 0.5;
  const eyeMidY = (eyeA.y + eyeB.y) / 2;
  const mouthMidY = (lipTop.y + lipBottom.y) / 2;
  const faceHeight = mouthMidY - eyeMidY;
  // Where the nose tip sits between the eye line and the mouth.
  const pitch = Math.abs(faceHeight) > 1e-6 ? (nose.y - eyeMidY) / faceHeight : 0.5;
  const reliable =
    eyeDistance >= 0.04 && yaw >= 0.15 && yaw <= 0.85 && pitch >= 0.15 && pitch <= 1.05;
  return { reliable, yaw, pitch, eyeDistance };
}

function features(shapes) {
  const get = (name) => Number(shapes[name]) || 0;
  const avg = (left, right) => (get(left) + get(right)) / 2;
  return {
    smile: avg("mouthSmileLeft", "mouthSmileRight"),
    jawOpen: get("jawOpen"),
    browInnerUp: get("browInnerUp"),
    browOuterUp: avg("browOuterUpLeft", "browOuterUpRight"),
    browDown: avg("browDownLeft", "browDownRight"),
    eyeWide: avg("eyeWideLeft", "eyeWideRight"),
    eyeSquint: avg("eyeSquintLeft", "eyeSquintRight"),
    frown: avg("mouthFrownLeft", "mouthFrownRight"),
    sneer: avg("noseSneerLeft", "noseSneerRight"),
    press: avg("mouthPressLeft", "mouthPressRight"),
    stretch: avg("mouthStretchLeft", "mouthStretchRight"),
    upperUp: avg("mouthUpperUpLeft", "mouthUpperUpRight"),
    shrugLower: get("mouthShrugLower"),
  };
}

/** Emotion scores (0..1) from baseline-adjusted features. */
function emotionScores(f, speaking = false) {
  const notSmiling = 1 - Math.min(1, f.smile * 1.4);
  const browUp = Math.max(f.browInnerUp, f.browOuterUp);
  // While talking the jaw moves all the time; it says nothing about surprise.
  const jaw = speaking ? 0 : f.jawOpen;
  return {
    Smiling: f.smile,
    Surprised:
      browUp >= 0.25
        ? clamp01(0.55 * browUp + 0.25 * f.eyeWide + 0.35 * jaw) * notSmiling
        : 0,
    Fear:
      f.browInnerUp >= 0.25 && f.eyeWide >= 0.15 && f.stretch >= 0.12
        ? clamp01(0.35 * f.browInnerUp + 0.5 * f.eyeWide + 0.6 * f.stretch) * notSmiling
        : 0,
    Angry:
      f.browDown >= 0.3
        ? clamp01(
            0.7 * f.browDown + 0.35 * Math.max(1.5 * f.press, f.eyeSquint, 1.5 * f.sneer),
          ) *
          notSmiling *
          (1 - Math.min(1, browUp))
        : 0,
    Sad:
      f.frown >= 0.1
        ? clamp01(1.2 * f.frown + 0.3 * Math.max(f.browInnerUp, f.shrugLower)) * notSmiling
        : 0,
    Disgust:
      f.sneer >= 0.25 ? clamp01(0.8 * f.sneer + 0.5 * f.upperUp) * notSmiling : 0,
  };
}

/** The strongest emotion over its threshold, with hysteresis for 'current'. */
function pickEmotion(scores, current) {
  let label = "Neutral";
  let bestRatio = 0;
  let strongest = 0;
  for (const name of Object.keys(ENTER)) {
    const score = scores[name] || 0;
    strongest = Math.max(strongest, score / ENTER[name]);
    const threshold = ENTER[name] * (name === current ? EXIT_RATIO : 1);
    const ratio = score / threshold;
    if (ratio >= 1 && ratio > bestRatio) {
      label = name;
      bestRatio = ratio;
    }
  }
  const confidence =
    label === "Neutral" ? clamp01(1 - strongest * 0.6) : clamp01(scores[label]);
  return { label, confidence };
}

/**
 * How often the jaw opened and closed across the samples, and when it last
 * did ('lastAt', the sample time; null when it never did).
 */
function jawOscillation(samples) {
  if (samples.length < 6) return { transitions: 0, amplitude: 0, lastAt: null };
  let min = Infinity;
  let max = -Infinity;
  for (const sample of samples) {
    if (sample.v < min) min = sample.v;
    if (sample.v > max) max = sample.v;
  }
  const amplitude = max - min;
  if (amplitude < SPEECH_MIN_AMPLITUDE) return { transitions: 0, amplitude, lastAt: null };
  const high = min + amplitude * 0.65;
  const low = min + amplitude * 0.35;
  let state = null;
  let transitions = 0;
  let lastAt = null;
  for (const sample of samples) {
    if (sample.v >= high) {
      if (state === "closed") {
        transitions += 1;
        lastAt = sample.t;
      }
      state = "open";
    } else if (sample.v <= low) {
      if (state === "open") {
        transitions += 1;
        lastAt = sample.t;
      }
      state = "closed";
    }
  }
  return { transitions, amplitude, lastAt };
}

function createExpressionClassifier() {
  let smoothed = null;
  let baseline = null;
  let lastFrameAt = null;
  let lastFaceAt = null;
  let jawSamples = [];
  let speakingUntil = 0;
  let emotion = "Neutral";
  let shown = null; // { label, expression, confidence }
  let pending = null; // { key, since, value }
  // What the last frame looked like inside (see inspect()).
  let last = { face: false, reliable: false };

  // After the face was gone for a while. The emotion still shown stays the
  // reference for hysteresis, so a face that comes back unchanged keeps it.
  const resetMotion = () => {
    smoothed = null;
    jawSamples = [];
    speakingUntil = 0;
    pending = null;
  };

  const result = (changed, face) => ({
    label: shown ? shown.label : null,
    expression: shown ? shown.expression : "none",
    emoji: shown ? EXPRESSION_EMOJI[shown.label] : null,
    confidence: shown ? shown.confidence : 0,
    changed,
    face,
  });

  /**
   * One frame. 'frame' is { blendshapes: { name: score }, pose } or null when
   * no face was found; 'now' is a millisecond timestamp.
   */
  function update(frame, now) {
    const t = Number.isFinite(now) ? now : Date.now();
    if (!frame || !frame.blendshapes) {
      if (lastFaceAt !== null && t - lastFaceAt > NO_FACE_RESET_MS) {
        resetMotion();
        lastFaceAt = null;
      }
      lastFrameAt = null;
      last = { face: false, reliable: false };
      return result(false, false);
    }
    lastFaceAt = t;
    if (frame.pose && frame.pose.reliable === false) {
      lastFrameAt = null;
      last = { face: true, reliable: false, pose: frame.pose };
      return result(false, true);
    }

    const dt = lastFrameAt === null ? 0 : Math.min(MAX_FRAME_GAP_MS, Math.max(0, t - lastFrameAt));
    if (lastFrameAt !== null && t - lastFrameAt > MAX_FRAME_GAP_MS) jawSamples = [];
    lastFrameAt = t;

    const raw = features(frame.blendshapes);
    if (!smoothed) {
      smoothed = { ...raw };
    } else {
      const alpha = 1 - Math.exp(-dt / SMOOTH_TAU_MS);
      for (const key of FEATURE_KEYS) smoothed[key] += (raw[key] - smoothed[key]) * alpha;
    }

    // Speech: the raw (unsmoothed) jaw, so quick syllables are not averaged away.
    jawSamples.push({ t, v: raw.jawOpen });
    while (jawSamples.length && t - jawSamples[0].t > SPEECH_WINDOW_MS) jawSamples.shift();
    const { transitions, amplitude, lastAt } = jawOscillation(jawSamples);
    // Held from the last jaw movement, not from now: once the mouth stops,
    // older movements still in the window must not keep "Speaking" alive.
    if (transitions >= SPEECH_MIN_TRANSITIONS && lastAt !== null) {
      speakingUntil = Math.max(speakingUntil, lastAt + SPEECH_HOLD_MS);
    }
    const speaking = t <= speakingUntil;

    if (!baseline) {
      baseline = {};
      for (const key of FEATURE_KEYS) baseline[key] = Math.min(smoothed[key], FIRST_FRAME_CAPS[key]);
    } else if (dt > 0) {
      // Learn the resting face only from relaxed frames: raised brows during
      // a surprise must not pull the resting brow level down with them.
      const relaxed = emotion === "Neutral" && !speaking;
      for (const key of FEATURE_KEYS) {
        const value = smoothed[key];
        const current = baseline[key];
        let tau;
        if (value < current) {
          if (!relaxed) continue;
          tau = BASELINE_DOWN_TAU_MS;
        } else {
          tau = relaxed ? BASELINE_UP_TAU_MS : BASELINE_UP_TAU_EXPRESSIVE_MS;
        }
        const next = current + (value - current) * (1 - Math.exp(-dt / tau));
        baseline[key] = Math.min(next, BASELINE_CAPS[key]);
      }
    }

    const adjusted = {};
    for (const key of FEATURE_KEYS) {
      const base = baseline[key];
      adjusted[key] = clamp01((smoothed[key] - base) / (1 - base));
    }

    const scores = emotionScores(adjusted, speaking);
    const picked = pickEmotion(scores, emotion);
    emotion = picked.label;

    const wasLaughing = shown && shown.label === "Laughing";
    const laughing = wasLaughing
      ? adjusted.smile >= 0.4 && (speaking || adjusted.jawOpen >= 0.2)
      : adjusted.smile >= 0.5 &&
        ((transitions >= 2 && amplitude >= 0.1) || adjusted.jawOpen >= 0.3);

    let candidate;
    if (laughing) {
      candidate = { label: "Laughing", expression: "none", confidence: clamp01(adjusted.smile) };
    } else if (speaking) {
      candidate = {
        label: "Speaking",
        expression: EMOTION_WORDS[emotion] || "none",
        confidence: clamp01(0.5 + amplitude),
      };
    } else {
      candidate = { label: emotion, expression: "none", confidence: picked.confidence };
    }

    const key = candidate.label + "|" + candidate.expression;
    const shownKey = shown ? shown.label + "|" + shown.expression : null;
    let changed = false;
    if (key === shownKey) {
      pending = null;
      shown.confidence = candidate.confidence;
    } else {
      if (!pending || pending.key !== key) pending = { key, since: t };
      const hold = HOLD_MS[candidate.label] ?? DEFAULT_HOLD_MS;
      if (t - pending.since >= hold) {
        shown = candidate;
        pending = null;
        changed = true;
      }
    }
    last = {
      face: true,
      reliable: true,
      pose: frame.pose || null,
      features: adjusted,
      scores,
      emotion,
      speaking,
      laughing,
      jawTransitions: transitions,
      jawAmplitude: amplitude,
      candidate: candidate.label,
      candidateExpression: candidate.expression,
      pendingMs: pending ? t - pending.since : 0,
    };
    return result(changed, true);
  }

  function reset() {
    resetMotion();
    emotion = "Neutral";
    baseline = null;
    lastFrameAt = null;
    lastFaceAt = null;
    shown = null;
    last = { face: false, reliable: false };
  }

  /**
   * The last frame's internals, for test and debug views: baseline-adjusted
   * features, emotion scores, speech state and the label waiting to be shown.
   */
  function inspect() {
    return last;
  }

  return { update, reset, inspect };
}
`;
