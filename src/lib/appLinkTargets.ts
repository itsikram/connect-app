import { SITE } from '../config/legalLinks';
import { findSettingsSection } from '../components/settings/sections';
import { isTileLeftOut } from '../config/playLeftOut';
import { GAMES as ALL_GAMES } from './games';

// Which screen shows what a link to the website shows. The website's pages are
// the routes in web/src/pages/Main.js. A link may come from anybody: it only
// ever opens a screen, with nothing in it but checked ids.

/** Tabs of a profile, as the app's own profile page names them. */
export type ProfileTab = 'About' | 'Connects' | 'Images' | 'Videos';

export type AppLinkTarget =
  /** For navigate(tab, params). */
  | { kind: 'screen'; tab: string; params: { screen: string; initial?: false; params?: Record<string, unknown> } }
  /** A person, by username or id: the profile, or the chat with them. */
  | { kind: 'person'; who: string; chat: boolean; tab?: ProfileTab }
  | { kind: 'search'; text: string }
  /** Only the website has this page. */
  | { kind: 'browser' };

const HOST = SITE.replace(/^https:\/\//, '').replace(/\./g, '\\.');
// The host has to end there: connect-bd.online.evil.com is somebody else's.
const WEB_LINK = new RegExp(`^https?://(?:www\\.)?${HOST}(?::(?:80|443))?(?=[/?#]|$)([^?#]*)(?:\\?([^#]*))?`, 'i');
// connect://post/123, on the iPhone. The other connect:// links are the widgets
// (modules/connect-assistant-widget) and the share extension (lib/shareIntent.ts).
const APP_LINK = /^connect:\/\/(?!assistant\b|expo-sharing\b|expo-development-client\b|incoming_call\b)([^?#]*)(?:\?([^#]*))?/i;

const parts = (link: string) => WEB_LINK.exec(link.trim()) || APP_LINK.exec(link.trim());

/** Is this a link to our own website (or a connect:// link to one of its pages)? */
export const isAppLink = (link: string): boolean => Boolean(parts(link));

/** The same page on the website. */
export const webAddress = (link: string): string => {
  const app = APP_LINK.exec(link.trim());
  if (!app) return link.trim();
  return `${SITE}/${app[1].replace(/^\/+/, '')}${app[2] ? `?${app[2]}` : ''}`;
};

/** The same list is in android/.../links/AppLinks.kt. */
const WEB_ONLY = new Set([
  '.well-known', 'api', 'assets', 'call', 'child-safety', 'delete-account', 'download-app',
  'expo', 'face', 'forgot-password', 'groups', 'images', 'marketplace', 'portfolio', 'privacy',
  'privacy-policy', 'reset-password', 'static', 'terms', 'terms-of-service',
  'test-notifications', 'video-call', 'wallet',
]);
const FILE =
  /\.(apk|bin|css|gif|html?|ico|ipa|jpe?g|js|json|map|mjs|mobileconfig|mp3|mp4|ogg|pdf|png|svg|ttf|txt|wasm|wav|webm|webmanifest|webp|woff2?|xml)$/i;

const ID = /^[A-Za-z0-9_-]{1,80}$/;
// As the website's server has it (USERNAME_RE in web/server.js).
const PERSON = /^[A-Za-z0-9._-]{1,64}$/;

const BROWSER: AppLinkTarget = { kind: 'browser' };
const first = (tab: string, screen: string, params?: Record<string, unknown>): AppLinkTarget => ({
  kind: 'screen',
  tab,
  params: { screen, ...(params ? { params } : {}) },
});
// `initial: false` keeps the tab's first page underneath, so back works.
const inside = (tab: string, screen: string, params?: Record<string, unknown>): AppLinkTarget => ({
  kind: 'screen',
  tab,
  params: { screen, initial: false, ...(params ? { params } : {}) },
});

const HOME = first('Home', 'HomeMain');

/** Pages without anything after their name: [screen in the Menu tab, Menu tile]. */
const MENU_PAGES: Record<string, [screen: string, tile?: string]> = {
  about: ['About'],
  'blood-pressure': ['BloodPressure', 'blood-pressure'],
  'bug-reports': ['BugReports', 'bug-reports'],
  calendar: ['MyCalendar'],
  'call-recordings': ['CallRecordings'],
  downloads: ['Downloads'],
  'emotion-detector': ['EmotionDetector'],
  flashcards: ['Flashcards'],
  habits: ['Habits'],
  health: ['FitnessDashboard'],
  'heart-rate': ['HeartRate', 'heart-rate'],
  'media-player': ['MediaPlayer'],
  notes: ['Notes'],
  rehab: ['RecoveryHome', 'recovery'],
  tasks: ['Tasks'],
  timer: ['FocusTimer'],
  'video-player': ['MediaPlayer'],
  'walkie-talkie': ['WalkieTalkie'],
  youtube: ['YouTube', 'youtube'],
  'yt-download': ['YouTube', 'youtube'],
};

const GAMES: Record<string, string> = Object.fromEntries(Object.values(ALL_GAMES).map(({ path, screen }) => [path, screen]));

const PROFILE_TABS: Record<string, ProfileTab> = {
  about: 'About',
  connects: 'Connects',
  images: 'Images',
  videos: 'Videos',
};

const settingsPage = (section?: string): AppLinkTarget => {
  if (section === 'expressions') return inside('Menu', 'EmotionDetector');
  const known = findSettingsSection(section);
  return inside('Menu', 'Settings', known ? { tab: known.id } : undefined);
};

const queryValue = (query: string | undefined, name: string): string => {
  const pair = (query || '').split('&').find(part => part.startsWith(`${name}=`));
  try {
    return decodeURIComponent((pair || '').slice(name.length + 1).replace(/\+/g, ' ')).trim().slice(0, 200);
  } catch {
    return '';
  }
};

/** Where a link goes; null when it is not a link to our website. */
export function appLinkTarget(link: string): AppLinkTarget | null {
  const found = parts(link);
  if (!found) return null;

  let path: string[];
  try {
    path = found[1].split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return BROWSER;
  }
  if (!path.length) return HOME;
  const page = path[0].toLowerCase();
  const next: string | undefined = path[1];
  if (WEB_ONLY.has(page) || FILE.test(path[path.length - 1])) return BROWSER;

  if (Object.keys(GAMES).includes(page)) {
    if (next && !ID.test(next)) return BROWSER;
    return inside('Menu', GAMES[page], { gameId: next || null });
  }
  if (Object.keys(MENU_PAGES).includes(page)) {
    const [screen, tile] = MENU_PAGES[page];
    return tile && isTileLeftOut(tile) ? BROWSER : inside('Menu', screen);
  }

  switch (page) {
    // Whoever is signed in has nothing to do there; anybody else sees the
    // app's own sign-in page before a link opens.
    case 'login':
    case 'signup':
    case 'home':
      return HOME;
    case 'post':
      if (!next) return HOME;
      return ID.test(next) ? inside('Home', 'SinglePost', { postId: next }) : BROWSER;
    case 'story':
      return next && ID.test(next) ? first('Home', 'HomeMain', { storyId: next }) : HOME;
    case 'watch':
      if (!next) return first('Videos', 'VideosMain');
      return ID.test(next) ? inside('Videos', 'SingleWatch', { watchId: next }) : BROWSER;
    case 'message':
      if (!next) return first('Message', 'MessageList');
      return PERSON.test(next) ? { kind: 'person', who: next, chat: true } : BROWSER;
    case 'connects':
      return first('Connects', 'ConnectsMain');
    case 'menu':
      return first('Menu', 'MenuHome');
    case 'camera':
      return inside('Home', 'Camera');
    case 'settings':
      return settingsPage(next?.toLowerCase());
    case 'search': {
      const text = queryValue(found[2], 'input');
      return text ? { kind: 'search', text } : HOME;
    }
  }

  // connect-bd.online/username, and the tabs of that profile.
  const tab = next ? next.toLowerCase() : '';
  if (!PERSON.test(path[0]) || path.length > 2 || (tab && !Object.keys(PROFILE_TABS).includes(tab))) return BROWSER;
  return { kind: 'person', who: path[0], chat: false, ...(tab ? { tab: PROFILE_TABS[tab] } : {}) };
}
