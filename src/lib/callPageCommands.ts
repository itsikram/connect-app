import type { ComponentRef } from 'react';
import { findNodeHandle, NativeModules, Platform, type View } from 'react-native';

/**
 * Sends a command (JavaScript) to the call's web page.
 *
 * React Native keeps commands for its views in a queue that Android pauses as
 * soon as the app leaves the screen. A call that ended on a locked phone then
 * never told its page to leave, and the microphone stayed open until Connect
 * was opened again. So on Android the native side runs it in the page itself.
 *
 * `inject` is React Native's own way: on iPhone, and when the native side does
 * not know this command or cannot find the page.
 */
export function runInCallPage(holder: ComponentRef<typeof View> | null, js: string, inject: () => void): void {
  const native = Platform.OS === 'android' ? NativeModules.CallNotificationModule : null;
  const tag = native?.runInCallPage && holder ? findNodeHandle(holder) : null;
  if (!tag) {
    inject();
    return;
  }
  Promise.resolve(native.runInCallPage(tag, js)).then(
    (done: boolean) => { if (!done) inject(); },
    () => inject(),
  );
}
