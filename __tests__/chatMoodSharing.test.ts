// Face mode in a chat: the hidden detector reads the face with the engine of
// the Emotion detector screen and names what that screen names; each change
// goes to the friend at once and becomes the reaction to a new message.
import { EXPRESSION_CLASSIFIER_JS } from '../src/lib/expressionClassifierSource';
import { EXPRESSION_DETECTOR_HTML } from '../src/lib/expressionDetectorHtml';
import { EXPRESSION_LAB_HTML } from '../src/lib/expressionLabHtml';
import { MOOD_ENGINE_JS } from '../src/lib/moodEnginePage';
import { createExpressionSharer } from '../src/lib/expressionSharing';
import { REACTION_WINDOW_MS, createMoodReactor } from '../src/lib/moodReactions';
import { createMoodWatcher } from '../src/lib/moodRainbow';
import { averageFace } from './helpers/averageFaces';

jest.setTimeout(90000);

const scriptsOf = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

// Runs a detector page's own scripts against a fake browser with a camera at
// 15 pictures a second; the face in view is whatever `face()` returns.
function openPage(html: string, handler: '__exprHandle' | '__labHandle', face: () => any) {
  const posted: any[] = [];
  let clock = 0;
  let timers: { at: number; run: () => void; id: number }[] = [];
  let lastId = 0;
  const setTimer = (fn: () => void, ms = 0) => {
    lastId += 1;
    timers.push({ at: clock + ms, run: fn, id: lastId });
    return lastId;
  };
  const clearTimer = (id: number) => {
    timers = timers.filter((timer) => timer.id !== id);
  };
  const track = { stop: jest.fn(), addEventListener: () => {} };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const context = { clearRect() {}, beginPath() {}, arc() {}, fill() {} };
  const video: any = {
    readyState: 4,
    videoWidth: 640,
    videoHeight: 480,
    play: () => Promise.resolve(),
    get currentTime() {
      return Math.floor(clock / (1000 / 15));
    },
  };
  const canvas = { width: 0, height: 0, clientWidth: 300, clientHeight: 400, getContext: () => context };
  const landmarker = {
    detectForVideo: () => {
      const seen = face();
      if (!seen) return { faceLandmarks: [], faceBlendshapes: [] };
      const categories = Object.entries(seen.blendshapes).map(([categoryName, score]) => ({ categoryName, score }));
      return { faceLandmarks: [seen.landmarks], faceBlendshapes: [{ categories }] };
    },
  };
  const vision = {
    FilesetResolver: { forVisionTasks: async () => ({}) },
    FaceLandmarker: { createFromOptions: async () => landmarker },
  };
  const win: any = {
    ReactNativeWebView: {
      postMessage: (message: string) => posted.push({ ...JSON.parse(message), at: clock }),
    },
    addEventListener: () => {},
  };
  const doc = { hidden: false, getElementById: (id: string) => (id === 'video' ? video : canvas) };
  const nav = { mediaDevices: { getUserMedia: async () => stream } };
  const code = scriptsOf(html).join('\n').replace(/\bimport\(/g, '__import(');
  new Function('window', 'document', 'navigator', 'performance', 'setTimeout', 'clearTimeout', 'fetch', 'caches', '__import', code)(
    win,
    doc,
    nav,
    { now: () => clock },
    setTimer,
    clearTimer,
    undefined,
    undefined,
    async () => vision,
  );
  return {
    posted,
    track,
    now: () => clock,
    command: (message: object) => win[handler](message),
    all: (type: string) => posted.filter((message) => message.type === type),
    last: (type: string) => posted.filter((message) => message.type === type).slice(-1)[0],
    async pass(ms: number) {
      const end = clock + ms;
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
      while (true) {
        timers.sort((a, b) => a.at - b.at);
        if (!timers.length || timers[0].at > end) break;
        const next = timers.shift()!;
        clock = Math.max(clock, next.at);
        next.run();
        for (let i = 0; i < 5; i += 1) await Promise.resolve();
      }
      clock = end;
    },
  };
}

const said = (event: any) =>
  event && { label: event.label, maybe: event.maybe, text: event.text, reaction: event.reaction };

describe("the chat's hidden detector page", () => {
  it('runs the engine of the Emotion detector screen', () => {
    const [chatShared, chatPage] = scriptsOf(EXPRESSION_DETECTOR_HTML);
    const [labShared, labPage] = scriptsOf(EXPRESSION_LAB_HTML);
    // One classifier, one face model, one engine: the same text in both pages.
    expect(chatShared).toBe(labShared);
    expect(chatShared).toContain(MOOD_ENGINE_JS.trim());
    // Neither page keeps a camera or a frame loop of its own.
    for (const page of [chatPage, labPage]) {
      expect(page).toContain('createMoodEngine(');
      expect(page).not.toContain('getUserMedia');
      expect(page).not.toContain('detectForVideo');
      expect(page).not.toContain('createExpressionClassifier');
    }
  });

  it('names what that screen names, sure or only leaning, the moment it changes', async () => {
    let shown = averageFace();
    const chat = openPage(EXPRESSION_DETECTOR_HTML, '__exprHandle', () => shown);
    const lab = openPage(EXPRESSION_LAB_HTML, '__labHandle', () => shown);
    chat.command({ type: 'start' });
    lab.command({ type: 'start' });
    const both = async (ms: number) => {
      await chat.pass(ms);
      await lab.pass(ms);
    };
    // The big line of the Emotion detector screen, from its own page's report.
    const screenSays = () => {
      const frame = lab.last('frame');
      if (frame.mood === 'Unsure') return frame.maybe ? `Maybe ${frame.maybe}` : 'Neutral';
      return frame.label;
    };
    const chatSays = () => {
      const event = chat.last('expression');
      return event.maybe ? `Maybe ${event.label}` : event.label;
    };

    await both(2500);
    expect(said(chat.last('expression'))).toEqual({ label: 'Neutral', maybe: false, text: 'Neutral', reaction: '' });
    expect(chatSays()).toBe(screenSays());

    // A clear face: named within half a second, like the classifier itself.
    let madeAt = chat.now();
    shown = averageFace('Angry');
    await both(2000);
    expect(said(chat.last('expression'))).toEqual({ label: 'Angry', maybe: false, text: 'Angry', reaction: '😠' });
    expect(chat.last('expression').at - madeAt).toBeLessThanOrEqual(500);
    expect(chatSays()).toBe(screenSays());

    // A face that hardly shows: the screen says "Maybe scared", and so does the chat.
    madeAt = chat.now();
    shown = averageFace('Fear', { strength: 0.4 });
    await both(2500);
    expect(lab.last('frame')).toMatchObject({ mood: 'Unsure', maybe: 'Fear' });
    expect(said(chat.last('expression'))).toEqual({ label: 'Fear', maybe: true, text: 'Maybe scared', reaction: '😨' });
    expect(chat.last('expression').confidence).toBeGreaterThanOrEqual(0.5);
    expect(chat.last('expression').confidence).toBeLessThan(0.85);
    expect(chat.last('expression').at - madeAt).toBeLessThanOrEqual(1200);
    expect(chatSays()).toBe(screenSays());

    shown = averageFace('Smiling');
    await both(2000);
    expect(said(chat.last('expression'))).toEqual({ label: 'Smiling', maybe: false, text: 'Smiling', reaction: '😄' });
    expect(chatSays()).toBe(screenSays());

    shown = averageFace();
    await both(2500);
    expect(said(chat.last('expression'))).toMatchObject({ label: 'Neutral', reaction: '' });
    expect(chatSays()).toBe(screenSays());

    // Nobody in view: the last mood stays, nothing new is said.
    const before = chat.all('expression').length;
    shown = null as any;
    await both(3000);
    expect(chat.all('expression')).toHaveLength(before);

    chat.command({ type: 'stop' });
    lab.command({ type: 'stop' });
    expect(chat.track.stop).toHaveBeenCalled();
  });

  it('says the mood again after the camera was off', async () => {
    const chat = openPage(EXPRESSION_DETECTOR_HTML, '__exprHandle', () => averageFace('Smiling'));
    chat.command({ type: 'start' });
    await chat.pass(3000);
    expect(chat.all('expression').map((event) => event.label)).toEqual(['Smiling']);
    chat.command({ type: 'stop' });
    chat.command({ type: 'start' });
    await chat.pass(3000);
    expect(chat.all('expression').map((event) => event.label)).toEqual(['Smiling', 'Smiling']);
  });
});

describe('the mood on the big line (createShownMood)', () => {
  const api = new Function(`${EXPRESSION_CLASSIFIER_JS}\n${MOOD_ENGINE_JS}\nreturn { createShownMood };`)() as {
    createShownMood: () => { update: (out: any, inside: any, now: number) => any; reset: () => void };
  };
  const neutral = { label: 'Neutral', expression: 'none', emoji: '😐', confidence: 0.4 };
  const face = (maybe: string | null = null, probability = 0.6) => ({
    face: true,
    reliable: true,
    maybe,
    probabilities: maybe ? { [maybe]: probability } : {},
  });
  const STEP = 66;

  it('waits a moment before a lean counts, and keeps it through a flicker', () => {
    const mood = api.createShownMood();
    let t = 0;
    const changes: string[] = [];
    const feed = (out: any, inside: any, ms: number) => {
      for (const end = t + ms; t < end; t += STEP) {
        const now = mood.update(out, inside, t);
        if (now.changed) changes.push(now.text);
      }
    };
    feed(neutral, face(), 500);
    expect(changes).toEqual(['Neutral']);
    // One picture leaning to sad is not a mood.
    feed(neutral, face('Sad'), STEP);
    feed(neutral, face(), 600);
    expect(changes).toEqual(['Neutral']);
    feed(neutral, face('Sad'), 600);
    expect(changes).toEqual(['Neutral', 'Maybe sad']);
    // At the edge: on and off with every picture. Still one mood.
    for (let i = 0; i < 12; i += 1) feed(neutral, face(i % 2 ? 'Sad' : null), STEP);
    expect(changes).toEqual(['Neutral', 'Maybe sad']);
    feed(neutral, face(), 1000);
    expect(changes).toEqual(['Neutral', 'Maybe sad', 'Neutral']);
  });

  it('goes from sure to leaning and back without a relaxed face in between', () => {
    const mood = api.createShownMood();
    const smiling = { label: 'Smiling', expression: 'none', emoji: '😄', confidence: 0.93 };
    expect(mood.update(smiling, face(), 0)).toMatchObject({ changed: true, text: 'Smiling', reaction: '😄', maybe: false });
    expect(mood.update(neutral, face('Smiling', 0.55), 66)).toMatchObject({
      changed: true,
      text: 'Maybe happy',
      reaction: '😄',
      maybe: true,
      confidence: 0.55,
    });
    expect(mood.update(smiling, face(), 132)).toMatchObject({ changed: true, text: 'Smiling', maybe: false });
  });

  it('gives speaking the emoji of the mood under it, and none without one', () => {
    const mood = api.createShownMood();
    const speaking = (expression: string) => ({ label: 'Speaking', expression, emoji: '🗣️', confidence: 0.7 });
    expect(mood.update(speaking('none'), face(), 0)).toMatchObject({ text: 'Speaking', reaction: '' });
    expect(mood.update(speaking('happy'), face(), 66)).toMatchObject({ changed: true, emoji: '🗣️', reaction: '😄' });
    expect(mood.update({ label: 'Laughing', expression: 'none', emoji: '😂', confidence: 0.8 }, face(), 132)).toMatchObject({
      reaction: '😂',
    });
  });

  it('changes nothing for a picture without a face or with the head turned away', () => {
    const mood = api.createShownMood();
    expect(mood.update(neutral, { face: false, reliable: false }, 0)).toEqual({ label: null, changed: false });
    mood.update({ label: 'Sad', expression: 'none', emoji: '😢', confidence: 0.9 }, face(), 66);
    expect(mood.update(neutral, { face: false, reliable: false }, 132)).toMatchObject({ label: 'Sad', changed: false });
    expect(mood.update(neutral, { face: true, reliable: false }, 198)).toMatchObject({ label: 'Sad', changed: false });
  });
});

describe('sending the mood to the friend', () => {
  const ME = { profileId: 'me', connectId: 'ana' };
  const fakeSocket = () => {
    const sent: any[] = [];
    return { sent, connected: true, emit: (event: string, payload: any): void => void sent.push({ event, ...payload }) };
  };
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(1000000);
  });
  afterEach(() => jest.useRealTimers());

  it('sends a lean in the words of the Emotion detector screen', () => {
    const socket = fakeSocket();
    const sharer = createExpressionSharer(socket, { intervalMs: 60 });
    sharer.share({ label: 'Smiling', expression: 'none', emoji: '😄', confidence: 0.62, text: 'Maybe happy' }, ME);
    expect(socket.sent).toHaveLength(1);
    expect(socket.sent[0]).toMatchObject({
      event: 'emotion_change',
      connectId: 'ana',
      emotion: '😄 Maybe happy',
      emotionText: 'Maybe happy',
      emoji: '😄',
      confidence: 0.62,
    });
  });

  it('sends each change at once: sure of it right after leaning to it', () => {
    const socket = fakeSocket();
    const sharer = createExpressionSharer(socket, { intervalMs: 60 });
    sharer.share({ label: 'Smiling', expression: 'none', emoji: '😄', confidence: 0.62, text: 'Maybe happy' }, ME);
    jest.advanceTimersByTime(70);
    sharer.share({ label: 'Smiling', expression: 'none', emoji: '😄', confidence: 0.93, text: 'Smiling' }, ME);
    expect(socket.sent.map((payload) => payload.emotionText)).toEqual(['Maybe happy', 'Smiling']);
    // One right behind another waits 60 ms at most, and the latest goes.
    sharer.share({ label: 'Laughing', expression: 'none', emoji: '😂', confidence: 0.8, text: 'Laughing' }, ME);
    expect(socket.sent).toHaveLength(2);
    jest.advanceTimersByTime(60);
    expect(socket.sent.map((payload) => payload.emotionText)).toEqual(['Maybe happy', 'Smiling', 'Laughing']);
  });

  it("plays the friend's rainbow once when a lean grows sure", () => {
    const watcher = createMoodWatcher();
    const mood = (text: string, emoji: string) => ({
      profileId: 'ana',
      emotion: `${emoji} ${text}`,
      emotionText: text,
      emoji,
      expression: 'none',
    });
    expect(watcher.next(mood('Maybe happy', '😄'), 'ana')).toBe('😄');
    expect(watcher.next(mood('Smiling', '😄'), 'ana')).toBeNull();
    expect(watcher.next(mood('Laughing', '😂'), 'ana')).toBe('😂');
    expect(watcher.next(mood('Maybe sad', '😢'), 'ana')).toBe('😢');
  });
});

describe('reacting to a new message with the mood (createMoodReactor)', () => {
  const setup = () => {
    let clock = 0;
    const reactions: string[] = [];
    const reactor = createMoodReactor({
      react: (id, emoji) => void reactions.push(`${id}:${emoji}`),
      now: () => clock,
    });
    return { reactor, reactions, wait: (ms: number) => void (clock += ms) };
  };

  it('puts the mood that follows a message on that message', () => {
    const { reactor, reactions, wait } = setup();
    reactor.mood('');
    reactor.messageArrived('m1');
    wait(900);
    reactor.mood('😄');
    expect(reactions).toEqual(['m1:😄']);
    // The smile turns into a laugh while it is still being read.
    wait(1500);
    reactor.mood('😂');
    expect(reactions).toEqual(['m1:😄', 'm1:😂']);
  });

  it('does not count a face that was like that already', () => {
    const { reactor, reactions, wait } = setup();
    reactor.mood('😄');
    reactor.messageArrived('m1');
    wait(3000);
    reactor.mood('😄');
    expect(reactions).toEqual([]);
    // Relaxed, then a new smile: that one is about the message.
    reactor.mood('');
    wait(1000);
    reactor.mood('😄');
    expect(reactions).toEqual(['m1:😄']);
  });

  it('gives no reaction for a relaxed face or for speaking without a mood', () => {
    const { reactor, reactions } = setup();
    reactor.mood('😄');
    reactor.messageArrived('m1');
    reactor.mood('');
    expect(reactions).toEqual([]);
  });

  it('reacts to the newest message, within the reading time only', () => {
    const { reactor, reactions, wait } = setup();
    reactor.mood('');
    reactor.messageArrived('m1');
    wait(500);
    reactor.messageArrived('m2');
    wait(REACTION_WINDOW_MS - 1);
    reactor.mood('😲');
    expect(reactions).toEqual(['m2:😲']);
    reactor.mood('');
    reactor.messageArrived('m3');
    wait(REACTION_WINDOW_MS + 1);
    reactor.mood('😢');
    expect(reactions).toEqual(['m2:😲']);
    // Too late for m3; a later mood does not go to it either.
    reactor.mood('');
    reactor.mood('😠');
    expect(reactions).toEqual(['m2:😲']);
  });

  it('takes the first face after the camera starts as how it already was', () => {
    const { reactor, reactions } = setup();
    reactor.messageArrived('m1');
    reactor.mood('😄');
    expect(reactions).toEqual([]);
    reactor.stop();
    // Camera off and on (a call, another screen): nothing is carried over.
    reactor.mood('😢');
    reactor.mood('😄');
    expect(reactions).toEqual([]);
  });
});
