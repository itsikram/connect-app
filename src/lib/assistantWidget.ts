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

/** Android's names for the widgets (AssistantWidget.KINDS). */
export type AssistantWidgetKind = 'panel' | 'bar' | 'talk';

/** What the assistant does when it opens. A new `key` is a new request. */
export type AssistantRequest = {
  key: number;
  /** For the text field, or to send. Empty: only show the keyboard. */
  text: string;
  /** Send at once. Only for questions that change nothing. */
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

export const assistantRequestFor = (
  launch: Exclude<AssistantLaunch, 'voice'>,
  bangla: boolean,
): Omit<AssistantRequest, 'key'> => {
  const prompt = PROMPTS[launch];
  return { text: bangla ? prompt.bn : prompt.en, send: prompt.send };
};

type AndroidWidgets = {
  takeLaunch(): Promise<string | null>;
  setLanguage(language: 'bn' | 'en'): void;
  canAdd(): Promise<boolean>;
  add(kind: AssistantWidgetKind): Promise<boolean>;
};

type IosWidgets = {
  takeLaunch(): Promise<string | null>;
  setLanguage(language: 'bn' | 'en'): Promise<void>;
  addListener(event: 'onLaunch', listener: () => void): { remove(): void };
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
export async function takeAssistantLaunch(): Promise<AssistantLaunch | null> {
  try {
    const launch = await (android || ios())?.takeLaunch();
    return isLaunch(launch) ? launch : null;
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
let held: { launch: AssistantLaunch; since: number } | null = null;
const MAX_AGE_MS = 5 * 60_000;
const takeHeld = () => {
  const waiting = held;
  held = null;
  return waiting && Date.now() - waiting.since < MAX_AGE_MS ? waiting.launch : null;
};

/**
 * Calls `onLaunch` for a tap on a widget once someone is signed in and the app
 * is not locked (or about to be: the assistant would open on top of the lock).
 * Until then the tap waits with the native side, which drops it after five
 * minutes.
 */
export function useAssistantLaunch(
  signedIn: boolean,
  onLaunch: (launch: AssistantLaunch) => void,
): void {
  const handler = useRef(onLaunch);
  handler.current = onLaunch;

  useEffect(() => {
    if (!signedIn || !hasAssistantWidgets()) return undefined;
    let active = true;
    const take = async () => {
      if (!isAppLockClear()) return;
      const launch = (await takeAssistantLaunch()) || takeHeld();
      if (!launch) return;
      if (active && isAppLockClear()) handler.current(launch);
      else held = { launch, since: Date.now() };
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
