/**
 * Titles, icons and tile colours for the Menu screen, matched to the web
 * app's /menu page (web/src/pages/Menu.js + web/src/constants/menuApps.js).
 * Keep the two in step: when a web tile changes, change it here too.
 *
 * Icons are Font Awesome 5 names (the web uses `fas fa-<name>` / `fab fa-<name>`).
 */
export interface MenuAppStyle {
  title: string;
  /** Font Awesome 5 icon name. */
  faIcon: string;
  /** true for brand icons (web `fab`), e.g. youtube. */
  brand?: boolean;
  /** Gradient start and end, same as the web tile. */
  colors: [string, string];
}

export const WEB_MENU_STYLE: Record<string, MenuAppStyle> = {
  messages: { title: 'Messages', faIcon: 'comment-dots', colors: ['#22C55E', '#15803D'] },
  connects: { title: 'Connects', faIcon: 'user-friends', colors: ['#06ACCE', '#075F78'] },
  // Font Awesome 5 Free (the app's set) has no walkie-talkie; the web uses fa-walkie-talkie.
  'walkie-talkie': { title: 'Walkie-talkie', faIcon: 'broadcast-tower', colors: ['#F59E0B', '#B45309'] },
  'find-friends': { title: 'Find friends', faIcon: 'user-plus', colors: ['#14B8A6', '#0F766E'] },
  videos: { title: 'Videos', faIcon: 'play', colors: ['#F97316', '#C2410C'] },
  'media-player': { title: 'Media Player', faIcon: 'music', colors: ['#EC4899', '#BE185D'] },
  'saved-videos': { title: 'Saved videos', faIcon: 'film', colors: ['#8B5CF6', '#6D28D9'] },
  camera: { title: 'Camera', faIcon: 'camera', colors: ['#0EA5E9', '#0369A1'] },
  ludo: { title: 'Ludo', faIcon: 'dice', colors: ['#F43F5E', '#F59E0B'] },
  chess: { title: 'Chess', faIcon: 'chess-knight', colors: ['#6366F1', '#4338CA'] },
  youtube: { title: 'YouTube', faIcon: 'youtube', brand: true, colors: ['#EF4444', '#B91C1C'] },
  notes: { title: 'Notes', faIcon: 'sticky-note', colors: ['#EAB308', '#A16207'] },
  tasks: { title: 'Tasks', faIcon: 'clipboard-check', colors: ['#10B981', '#047857'] },
  timer: { title: 'Timer', faIcon: 'stopwatch', colors: ['#A855F7', '#7E22CE'] },
  calendar: { title: 'Calendar', faIcon: 'calendar-alt', colors: ['#F43F5E', '#BE123C'] },
  habits: { title: 'Habits', faIcon: 'chart-line', colors: ['#84CC16', '#4D7C0F'] },
  flashcards: { title: 'Flashcards', faIcon: 'clone', colors: ['#06B6D4', '#0E7490'] },
  health: { title: 'Health', faIcon: 'heartbeat', colors: ['#22C55E', '#15803D'] },
  'heart-rate': { title: 'Heart rate', faIcon: 'heart', colors: ['#F43F5E', '#BE123C'] },
  'blood-pressure': { title: 'Blood pressure', faIcon: 'stethoscope', colors: ['#8B5CF6', '#6D28D9'] },
  'emotion-detector': { title: 'Emotions', faIcon: 'smile', colors: ['#F59E0B', '#B45309'] },
  recovery: { title: 'Recovery', faIcon: 'hand-holding-heart', colors: ['#EC4899', '#BE185D'] },
  marketplace: { title: 'Marketplace', faIcon: 'store', colors: ['#14B8A6', '#0F766E'] },
  wallet: { title: 'Wallet', faIcon: 'wallet', colors: ['#F59E0B', '#B45309'] },
  settings: { title: 'Settings', faIcon: 'cog', colors: ['#64748B', '#334155'] },
};

/**
 * Tiles only the phone app has (no web /menu tile). Same look as above so
 * the whole grid matches: Font Awesome glyph on a two-tone gradient.
 */
export const APP_ONLY_MENU_STYLE: Record<string, MenuAppStyle> = {
  gallery: { title: 'Gallery', faIcon: 'images', colors: ['#F472B6', '#BE185D'] },
  cricbuzz: { title: 'Cricket', faIcon: 'trophy', colors: ['#22C55E', '#15803D'] },
  facebook: { title: 'Facebook', faIcon: 'facebook-f', brand: true, colors: ['#3B82F6', '#1D4ED8'] },
  vpnBrowser: { title: 'VPN Browser', faIcon: 'globe', colors: ['#06B6D4', '#0E7490'] },
  adBlocker: { title: 'Ad blocker', faIcon: 'ban', colors: ['#EF4444', '#B91C1C'] },
  maps: { title: 'Maps', faIcon: 'map-marked-alt', colors: ['#10B981', '#047857'] },
  contacts: { title: 'Contacts', faIcon: 'address-book', colors: ['#3B82F6', '#1D4ED8'] },
  gmail: { title: 'Gmail', faIcon: 'envelope', colors: ['#EF4444', '#B91C1C'] },
  // "Calendar" is the planner tile (as on the web), so Google's gets its full name.
  calendar: { title: 'Google Calendar', faIcon: 'calendar-day', colors: ['#0EA5E9', '#0369A1'] },
  drive: { title: 'Drive', faIcon: 'google-drive', brand: true, colors: ['#F59E0B', '#B45309'] },
  photos: { title: 'Photos', faIcon: 'camera-retro', colors: ['#A855F7', '#7E22CE'] },
  permissions: { title: 'Permissions', faIcon: 'shield-alt', colors: ['#0EA5E9', '#0369A1'] },
  about: { title: 'About', faIcon: 'info-circle', colors: ['#64748B', '#334155'] },
  // Not built yet: shown under "Coming soon" only.
  whatsapp: { title: 'WhatsApp', faIcon: 'whatsapp', brand: true, colors: ['#22C55E', '#15803D'] },
  instagram: { title: 'Instagram', faIcon: 'instagram', brand: true, colors: ['#EC4899', '#BE185D'] },
  twitter: { title: 'Twitter', faIcon: 'twitter', brand: true, colors: ['#0EA5E9', '#0369A1'] },
  music: { title: 'Music', faIcon: 'music', colors: ['#F97316', '#C2410C'] },
  calculator: { title: 'Calculator', faIcon: 'calculator', colors: ['#64748B', '#334155'] },
  weather: { title: 'Weather', faIcon: 'sun', colors: ['#EAB308', '#A16207'] },
  phone: { title: 'Phone', faIcon: 'phone', colors: ['#22C55E', '#15803D'] },
  files: { title: 'Files', faIcon: 'folder', colors: ['#F59E0B', '#B45309'] },
  clock: { title: 'Clock', faIcon: 'clock', colors: ['#6366F1', '#4338CA'] },
};

/**
 * Other words people type for a tile, by Menu tile id, so search finds
 * "pulse", "bp" or "todo" and not only the exact tile name.
 */
export const MENU_SEARCH_WORDS: Record<string, string> = {
  messages: 'chat inbox sms call',
  connects: 'friends people find requests suggestions',
  'walkie-talkie': 'push to talk ptt radio voice',
  videos: 'watch reels clips',
  mediaPlayer: 'music song audio play',
  downloads: 'downloads offline movies',
  camera: 'photo picture selfie',
  Ludu: 'ludu game dice board',
  Chess: 'game board',
  youtube: 'yt video music',
  notes: 'write memo ideas',
  tasks: 'todo to-do list reminders',
  timer: 'focus pomodoro clock stopwatch',
  'calendar-events': 'planner events schedule date',
  habits: 'streak routine',
  flashcards: 'study learn memorize',
  fitness: 'fitness workout gym meal weight exercise',
  'heart-rate': 'pulse bpm',
  'blood-pressure': 'bp cuff systolic diastolic',
  'emotion-detector': 'emotion detector face expression mood feeling',
  recovery: 'quit smoking drugs rehab',
  wallet: 'coins money payment',
  settings: 'privacy account theme dark mode language notifications password',
  gallery: 'photos pictures images',
  cricbuzz: 'cricbuzz score sports live',
  facebook: 'fb social',
  vpnBrowser: 'private internet web proxy',
  adBlocker: 'ads block adblock advertisement popup vpn dns xiaomi samsung',
  maps: 'google directions places location',
  contacts: 'google phone numbers',
  gmail: 'google email mail inbox',
  calendar: 'events schedule',
  drive: 'google files cloud storage',
  photos: 'google pictures images',
  permissions: 'microphone camera location allow',
  about: 'version update app info',
};
