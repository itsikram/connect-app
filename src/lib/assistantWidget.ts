import { useEffect, useRef } from 'react';
import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import { isAppLockClear, subscribeAppLockState } from './appLockState';

// The Connect AI widgets on the phone's home screen.
//   Android: android/.../assistant (AssistantWidgets.kt draws them)
//   iPhone:  modules/connect-assistant-widget
//
// A widget button only tells which one it was. What that means for the
// assistant is decided here: any app or website can open Connect with such a
// link, so it must never bring its own text along.
export type AssistantLaunch = 'ask' | 'voice' | 'message' | 'call' | 'updates' | 'tasks';

/** Buttons that open a screen of the app, not the assistant. */
export type AssistantOpenKind = 'notes' | 'note' | 'health' | 'ludo' | 'music';

/** One of those with what it names: "health/heart" is { kind: 'health', a: 'heart' }. */
export type AssistantOpen = { kind: AssistantOpenKind; a?: string; b?: string };

/** A tap on a widget, read and checked. */
export type WidgetLaunch =
  | { type: 'assistant'; launch: AssistantLaunch }
  | { type: 'open'; open: AssistantOpen };

/** Android's names for the widgets (AssistantWidget.KINDS). */
export type AssistantWidgetKind = 'panel' | 'bar' | 'talk' | 'notes' | 'health' | 'ludo' | 'music';

/** A button of the Music widget, for the app's own player. */
export type AssistantMusicCommand = 'toggle' | 'next' | 'prev';

/** What the assistant does when it opens. A new `key` is a new request. */
export type AssistantRequest = {
  key: number;
  /** For the text field, or to send. Empty: only show the keyboard. */
  text: string;
  /**
   * Send at once. Only for questions that change nothing, and for what the
   * person already typed or said in the widget's own ask window.
   */
  send: boolean;
};

type Prompt = { en: string; bn: string; send: boolean };

// "Message" and "Call" need a name, so they start the sentence and wait.
const PROMPTS: Record<Exclude<AssistantLaunch, 'voice'>, Prompt> = {
  ask: { en: '', bn: '', send: false },
  message: { en: 'Send a message to ', bn: 'মেসেজ পাঠাও: ', send: false },
  call: { en: 'Call ', bn: 'কল করো: ', send: false },
  updates: { en: 'Any new notifications?', bn: 'নতুন কোনো নোটিফিকেশন আছে?', send: true },
  tasks: { en: 'What are my open tasks?', bn: 'আমার কোন কোন কাজ বাকি আছে?', send: true },
};

const isLaunch = (value: unknown): value is AssistantLaunch =>
  value === 'voice' || (typeof value === 'string' && Object.keys(PROMPTS).includes(value));

// How many parts follow each name, at least and at most: "note/<id>" always
// has one, "ludo/<game>/<slot>" up to two.
const OPEN_PARTS: Record<AssistantOpenKind, [number, number]> = {
  notes: [0, 0],
  note: [1, 1],
  health: [0, 1],
  ludo: [0, 2],
  music: [0, 0],
};
const isOpenKind = (value: string): value is AssistantOpenKind =>
  Object.keys(OPEN_PARTS).includes(value);

// The native sides check the same; any app can open these links.
const PART = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Reads "<kind>", "<kind>/<a>" or "<kind>/<a>/<b>". Null for anything else:
 * a name we do not know, a part with other letters, or parts it does not take.
 */
export function parseWidgetLaunch(raw: unknown): WidgetLaunch | null {
  if (typeof raw !== 'string') return null;
  const parts = raw.split('/');
  if (parts.length > 3 || !parts.every(part => PART.test(part))) return null;
  const [kind, a, b] = parts;
  // The assistant's buttons never bring anything along.
  if (isLaunch(kind)) return parts.length === 1 ? { type: 'assistant', launch: kind } : null;
  if (!isOpenKind(kind)) return null;
  const [least, most] = OPEN_PARTS[kind];
  if (parts.length - 1 < least || parts.length - 1 > most) return null;
  const open: AssistantOpen = { kind };
  if (a) open.a = a;
  if (b) open.b = b;
  return { type: 'open', open };
}

/** `text`: what was already typed or said in the widget's ask window; it is asked at once. */
export const assistantRequestFor = (
  launch: Exclude<AssistantLaunch, 'voice'>,
  bangla: boolean,
  text?: string,
): Omit<AssistantRequest, 'key'> => {
  if (launch === 'ask' && text) return { text, send: true };
  const prompt = PROMPTS[launch];
  return { text: bangla ? prompt.bn : prompt.en, send: prompt.send };
};

// On both phones. All but `takeLaunch` came later: a build made before them
// does not have them, so each is asked for before it is called.
type SharedWidgets = {
  takeLaunch(): Promise<string | null>;
  setPrivate?(on: boolean): unknown;
  setHealth?(json: string): unknown;
  setMusic?(json: string): unknown;
  refresh?(): unknown;
};

type AndroidWidgets = SharedWidgets & {
  setLanguage(language: 'bn' | 'en'): void;
  canAdd(): Promise<boolean>;
  add(kind: AssistantWidgetKind): Promise<boolean>;
  takeText?(): Promise<string | null>;
  takeHealth?(account: string): Promise<string | null>;
  stopMusic?(): unknown;
  takeMusic?(): Promise<string | null>;
};

type IosWidgets = SharedWidgets & {
  setLanguage(language: 'bn' | 'en'): Promise<void>;
  setSession?(json: string): unknown;
  addListener(event: 'onLaunch' | 'onMusic', listener: (event?: unknown) => void): { remove(): void };
};

const android: AndroidWidgets | null =
  Platform.OS === 'android' ? NativeModules.AssistantWidget || null : null;

// Loaded on first use; missing in Expo Go and in builds made before the widgets.
let iosModule: IosWidgets | null | undefined;
const ios = (): IosWidgets | null => {
  if (Platform.OS !== 'ios') return null;
  if (iosModule === undefined) {
    try {
      iosModule =
        require('expo-modules-core').requireOptionalNativeModule('ConnectAssistantWidget') || null;
    } catch {
      iosModule = null;
    }
  }
  return iosModule || null;
};

/** Does this build have the widgets? */
export const hasAssistantWidgets = (): boolean => Boolean(android || ios());

/** The widget button that opened the app, once; null when there was none. */
export async function takeWidgetLaunch(): Promise<WidgetLaunch | null> {
  try {
    return parseWidgetLaunch(await (android || ios())?.takeLaunch());
  } catch {
    return null;
  }
}

/** The same, for the assistant's buttons only: one that opens a screen is dropped. */
export async function takeAssistantLaunch(): Promise<AssistantLaunch | null> {
  const tap = await takeWidgetLaunch();
  return tap?.type === 'assistant' ? tap.launch : null;
}

/**
 * Android: what was typed or said in the widget's own ask window, once. It
 * comes from that window only, never from a link another app can make.
 */
export async function takeAssistantText(): Promise<string | null> {
  try {
    const text = await android?.takeText?.();
    return typeof text === 'string' && text.trim() ? text.trim() : null;
  } catch {
    return null;
  }
}

/** The widgets speak the language of the assistant. */
export function setAssistantWidgetLanguage(bangla: boolean): void {
  const language = bangla ? 'bn' : 'en';
  try {
    if (android) android.setLanguage(language);
    else ios()?.setLanguage(language)?.catch(() => {});
  } catch {
    // The widgets keep the language they have.
  }
}

// Nothing here waits for the native side, and a failure there changes nothing.
const quiet = (answer: unknown): void => {
  (answer as Promise<unknown> | null | undefined)?.catch?.(() => {});
};

// What each was told last: the same words again would only redraw the widgets.
const told: { health?: string; music?: string; session?: string } = {};

/** App Lock is switched on: the widgets show nothing of the person's own. */
export function setAssistantWidgetPrivate(on: boolean): void {
  try {
    quiet((android || ios())?.setPrivate?.(on));
  } catch {
    // An older build: its widgets do not know the setting.
  }
}

/** The newest readings for the Health widget, as JSON; '' takes them away. */
export function setAssistantWidgetHealth(json: string): void {
  if (told.health === json) return;
  try {
    const native = android || ios();
    if (!native?.setHealth) return;
    quiet(native.setHealth(json));
    told.health = json;
  } catch {
    // The widget keeps what it has.
  }
}

/** What the app's player has, for the Music widget, as JSON; '' for nothing. */
export function setAssistantWidgetMusic(json: string): void {
  if (told.music === json) return;
  try {
    const native = android || ios();
    if (!native?.setMusic) return;
    quiet(native.setMusic(json));
    told.music = json;
  } catch {
    // The widget keeps what it has.
  }
}

/** iPhone: who is signed in, so the widgets can load by themselves; '' for nobody. */
export function setAssistantWidgetSession(json: string): void {
  if (told.session === json) return;
  try {
    const native = ios();
    if (!native?.setSession) return;
    quiet(native.setSession(json));
    told.session = json;
  } catch {
    // The widgets keep the session they have.
  }
}

/** Something changed in the app: the widgets load again. */
export function refreshAssistantWidgets(): void {
  try {
    quiet((android || ios())?.refresh?.());
  } catch {
    // They load again by themselves later.
  }
}

/** Android: blood pressure typed into the Health widget for this account, once (JSON). */
export async function takeAssistantWidgetHealth(account: string): Promise<string | null> {
  try {
    const json = await android?.takeHealth?.(account);
    return typeof json === 'string' && json ? json : null;
  } catch {
    return null;
  }
}

/** Android: the app's own player is about to play, so the widget's small one stops. */
export function stopAssistantWidgetMusic(): void {
  try {
    quiet(android?.stopMusic?.());
  } catch {
    // It was not playing.
  }
}

/** Android: how far the widget's small player got while the app was away, once (JSON). */
export async function takeAssistantWidgetMusic(): Promise<string | null> {
  try {
    const json = await android?.takeMusic?.();
    return typeof json === 'string' && json ? json : null;
  } catch {
    return null;
  }
}

/** The buttons of the Music widget while the app runs. Returns how to stop listening. */
export function onAssistantWidgetMusic(listener: (command: AssistantMusicCommand) => void): () => void {
  const pressed = (event?: unknown) => {
    const command = (event as { command?: unknown } | null | undefined)?.command;
    if (command === 'toggle' || command === 'next' || command === 'prev') listener(command);
  };
  try {
    const subscription = android
      ? DeviceEventEmitter.addListener('AssistantWidgetMusic', pressed)
      : ios()?.addListener('onMusic', pressed);
    return () => subscription?.remove();
  } catch {
    return () => {};
  }
}

/** Android: can the app ask the home screen to add a widget? */
export async function canAddAssistantWidget(): Promise<boolean> {
  try {
    return Boolean(await android?.canAdd());
  } catch {
    return false;
  }
}

/** Shows Android's own "Add to home screen" question; false when it cannot. */
export async function addAssistantWidget(kind: AssistantWidgetKind): Promise<boolean> {
  try {
    return Boolean(await android?.add(kind));
  } catch {
    return false;
  }
}

// Taken from the native side, but the app locked before it could be used.
type Taken = { tap: WidgetLaunch; text: string | null };
let held: (Taken & { since: number }) | null = null;
const MAX_AGE_MS = 5 * 60_000;
const takeHeld = (): Taken | null => {
  const waiting = held;
  held = null;
  return waiting && Date.now() - waiting.since < MAX_AGE_MS ? waiting : null;
};

const takeTap = async (): Promise<Taken | null> => {
  const tap = await takeWidgetLaunch();
  if (!tap) return takeHeld();
  const asked = tap.type === 'assistant' && tap.launch === 'ask';
  return { tap, text: asked ? await takeAssistantText() : null };
};

/**
 * Calls `onLaunch` for a tap on a widget once someone is signed in and the app
 * is not locked (or about to be: the assistant would open on top of the lock).
 * Until then the tap waits with the native side, which drops it after five
 * minutes. `text` is what was already typed or said in the widget (Android).
 * A button that opens a screen of the app goes to `onOpen` in the same way.
 */
export function useAssistantLaunch(
  signedIn: boolean,
  onLaunch: (launch: AssistantLaunch, text?: string) => void,
  onOpen?: (open: AssistantOpen) => void,
): void {
  const handler = useRef(onLaunch);
  handler.current = onLaunch;
  const opener = useRef(onOpen);
  opener.current = onOpen;

  useEffect(() => {
    if (!signedIn || !hasAssistantWidgets()) return undefined;
    let active = true;
    const take = async () => {
      if (!isAppLockClear()) return;
      const taken = await takeTap();
      if (!taken) return;
      if (!active || !isAppLockClear()) {
        held = { ...taken, since: Date.now() };
        return;
      }
      if (taken.tap.type === 'open') opener.current?.(taken.tap.open);
      else handler.current(taken.tap.launch, taken.text || undefined);
    };
    void take();
    const tap = android
      ? DeviceEventEmitter.addListener('AssistantWidgetLaunch', take)
      : ios()?.addListener('onLaunch', take);
    // Unlocked, or back in front.
    const unlocked = subscribeAppLockState(take);
    return () => {
      active = false;
      tap?.remove();
      unlocked();
    };
  }, [signedIn]);
}
