import { DeviceEventEmitter } from 'react-native';

// How a link to our website (appLinks.ts) reaches what is on screen.

/** Told right before the page of a link opens: what covers it closes (SystemBarsModal). */
export const APP_LINK_OPENS = 'app-link-opens';

// Every tab keeps its own header mounted, each with a search of its own. A
// request belongs to one of them: the header of the page on screen, or the
// next one to come on screen.
const SEARCH_REQUESTED = 'search-requested';
const MAX_AGE_MS = 15_000;

let waiting: { text: string; since: number } | null = null;

/** Opens the header's search with this text in it. */
export const requestSearch = (text: string): void => {
  waiting = { text, since: Date.now() };
  DeviceEventEmitter.emit(SEARCH_REQUESTED);
};

/** The text to search for, once. */
export const takeSearchRequest = (): string | null => {
  const request = waiting;
  waiting = null;
  return request && Date.now() - request.since < MAX_AGE_MS ? request.text : null;
};

export const onSearchRequest = (listener: () => void) =>
  DeviceEventEmitter.addListener(SEARCH_REQUESTED, listener);
