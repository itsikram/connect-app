/**
 * Release builds: drop console.log / info / debug.
 *
 * The app logs on hot paths (renders, socket events, every message), and in a
 * release build each call still crosses to the native log. Warnings and
 * errors are kept so crash reports and logcat still show real problems.
 * Imported first in index.js so it applies before any other module runs.
 */
declare const __DEV__: boolean;

if (typeof __DEV__ !== 'undefined' && !__DEV__) {
  const noop = () => {};
  console.log = noop;
  console.info = noop;
  console.debug = noop;
}

export {};
