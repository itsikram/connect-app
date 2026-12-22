/**
 * True only in the Google Play version of the app (built with
 * EXPO_PUBLIC_STORE=play, where the bundler uses store.play.ts instead).
 * Use it for small differences; leave out whole files as described in
 * scripts/play/storeBuild.js.
 */
export const PLAY_STORE: boolean = false;
