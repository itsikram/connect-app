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

/** Tile gradients in the Connect colours. Other companies' apps keep their own. */
export const BRAND_TILES: Record<'mid' | 'deep' | 'dark', [string, string]> = {
  mid: ['#06ACCE', '#075F78'],
  deep: ['#0790B0', '#0A465A'],
  dark: ['#057A97', '#062D3B'],
};

export const WEB_MENU_STYLE: Record<string, MenuAppStyle> = {
  messages: { title: 'Messages', faIcon: 'comment-dots', colors: BRAND_TILES.mid },
  connects: { title: 'Connects', faIcon: 'user-friends', colors: BRAND_TILES.deep },
  // Font Awesome 5 Free (the app's set) has no walkie-talkie; the web uses fa-walkie-talkie.
  'walkie-talkie': { title: 'Walkie-talkie', faIcon: 'broadcast-tower', colors: BRAND_TILES.dark },
  // The Connect icon set draws 'phone-record' (a phone with a record dot), as on the web.
  'call-recordings': { title: 'Call recordings', faIcon: 'phone-record', colors: BRAND_TILES.mid },
  'find-friends': { title: 'Find friends', faIcon: 'user-plus', colors: BRAND_TILES.deep },
  videos: { title: 'Videos', faIcon: 'play', colors: BRAND_TILES.mid },
  'media-player': { title: 'Media Player', faIcon: 'music', colors: BRAND_TILES.deep },
  'saved-videos': { title: 'Saved videos', faIcon: 'film', colors: BRAND_TILES.dark },
  camera: { title: 'Camera', faIcon: 'camera', colors: BRAND_TILES.deep },
  ludo: { title: 'Ludo', faIcon: 'dice', colors: BRAND_TILES.dark },
  chess: { title: 'Chess', faIcon: 'chess-knight', colors: BRAND_TILES.mid },
  carrom: { title: 'Carrom', faIcon: 'carrom', colors: BRAND_TILES.deep },
  chorpolice: { title: 'Chor Police', faIcon: 'shield-alt', colors: BRAND_TILES.dark },
  callbreak: { title: 'Call Break', faIcon: 'clone', colors: BRAND_TILES.mid },
  pool: { title: '8 Ball Pool', faIcon: 'dot-circle', colors: BRAND_TILES.deep },
  youtube: { title: 'YouTube', faIcon: 'youtube', brand: true, colors: ['#EF4444', '#B91C1C'] },
  notes: { title: 'Notes', faIcon: 'sticky-note', colors: BRAND_TILES.mid },
  tasks: { title: 'Tasks', faIcon: 'clipboard-check', colors: BRAND_TILES.deep },
  timer: { title: 'Timer', faIcon: 'stopwatch', colors: BRAND_TILES.dark },
  calendar: { title: 'Calendar', faIcon: 'calendar-alt', colors: BRAND_TILES.deep },
  habits: { title: 'Habits', faIcon: 'chart-line', colors: BRAND_TILES.dark },
  flashcards: { title: 'Flashcards', faIcon: 'clone', colors: BRAND_TILES.mid },
  health: { title: 'Health', faIcon: 'heartbeat', colors: BRAND_TILES.mid },
  'heart-rate': { title: 'Heart rate', faIcon: 'heart', colors: BRAND_TILES.dark },
  'blood-pressure': { title: 'Blood pressure', faIcon: 'stethoscope', colors: BRAND_TILES.deep },
  'emotion-detector': { title: 'Emotions', faIcon: 'smile', colors: BRAND_TILES.deep },
  recovery: { title: 'Recovery', faIcon: 'hand-holding-heart', colors: BRAND_TILES.dark },
  marketplace: { title: 'Marketplace', faIcon: 'store', colors: BRAND_TILES.mid },
  wallet: { title: 'Wallet', faIcon: 'wallet', colors: BRAND_TILES.dark },
  'personal-ai': { title: 'Personal AI', faIcon: 'magic', colors: BRAND_TILES.deep },
  settings: { title: 'Settings', faIcon: 'cog', colors: BRAND_TILES.deep },
};

/**
 * Tiles only the phone app has (no web /menu tile). Same look as above so
 * the whole grid matches: Font Awesome glyph on a two-tone gradient.
 */
export const APP_ONLY_MENU_STYLE: Record<string, MenuAppStyle> = {
  gallery: { title: 'Gallery', faIcon: 'images', colors: BRAND_TILES.mid },
  cricbuzz: { title: 'Cricket', faIcon: 'trophy', colors: ['#22C55E', '#15803D'] },
  facebook: { title: 'Facebook', faIcon: 'facebook-f', brand: true, colors: ['#3B82F6', '#1D4ED8'] },
  privateBrowser: { title: 'Private Browser', faIcon: 'eye-slash', colors: BRAND_TILES.dark },
  vpnBrowser: { title: 'VPN Browser', faIcon: 'globe', colors: BRAND_TILES.deep },
  adBlocker: { title: 'Ad blocker', faIcon: 'ban', colors: BRAND_TILES.dark },
  maps: { title: 'Maps', faIcon: 'map-marked-alt', colors: ['#10B981', '#047857'] },
  contacts: { title: 'Contacts', faIcon: 'address-book', colors: ['#3B82F6', '#1D4ED8'] },
  gmail: { title: 'Gmail', faIcon: 'envelope', colors: ['#EF4444', '#B91C1C'] },
  // "Calendar" is the planner tile (as on the web), so Google's gets its full name.
  calendar: { title: 'Google Calendar', faIcon: 'calendar-day', colors: ['#0EA5E9', '#0369A1'] },
  drive: { title: 'Drive', faIcon: 'google-drive', brand: true, colors: ['#F59E0B', '#B45309'] },
  photos: { title: 'Photos', faIcon: 'camera-retro', colors: ['#A855F7', '#7E22CE'] },
  permissions: { title: 'Permissions', faIcon: 'shield-alt', colors: BRAND_TILES.mid },
  about: { title: 'About', faIcon: 'info-circle', colors: BRAND_TILES.deep },
  // Not built yet: shown under "Coming soon" only.
  whatsapp: { title: 'WhatsApp', faIcon: 'whatsapp', brand: true, colors: ['#22C55E', '#15803D'] },
  instagram: { title: 'Instagram', faIcon: 'instagram', brand: true, colors: ['#EC4899', '#BE185D'] },
  twitter: { title: 'Twitter', faIcon: 'twitter', brand: true, colors: ['#0EA5E9', '#0369A1'] },
  music: { title: 'Music', faIcon: 'music', colors: BRAND_TILES.mid },
  calculator: { title: 'Calculator', faIcon: 'calculator', colors: BRAND_TILES.deep },
  weather: { title: 'Weather', faIcon: 'sun', colors: BRAND_TILES.dark },
  phone: { title: 'Phone', faIcon: 'phone', colors: BRAND_TILES.deep },
  files: { title: 'Files', faIcon: 'folder', colors: BRAND_TILES.dark },
  clock: { title: 'Clock', faIcon: 'clock', colors: BRAND_TILES.mid },
  'connect-share': { title: 'Connect Share', faIcon: 'share-alt', colors: BRAND_TILES.mid },
};

/**
 * Other words people type for a tile, by Menu tile id, so search finds
 * "pulse", "bp" or "todo" and not only the exact tile name.
 */
export const MENU_SEARCH_WORDS: Record<string, string> = {
  messages: 'chat inbox sms call',
  connects: 'friends people find requests suggestions',
  'walkie-talkie': 'push to talk ptt radio voice',
  'connect-share': 'share send files transfer nearby nfc tap wifi hotspot airdrop quick share',
  'call-recordings': 'recorded calls recording record saved calls রেকর্ড',
  videos: 'watch reels clips',
  mediaPlayer: 'music song audio play',
  downloads: 'downloads offline movies',
  camera: 'photo picture selfie',
  Ludu: 'ludu game dice board',
  Chess: 'game board',
  carrom: 'carom karom caram striker game board ক্যারম ক্যারাম',
  chorpolice: 'chor police babu dakat chit thief game চোর পুলিশ',
  callbreak: 'call brake callbridge cards card game spades taash তাস কল ব্রেক',
  pool: '8 ball pool billiards snooker cue game পুল',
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
  'personal-ai': 'assistant agent memory remember voice clone সহকারী স্মৃতি কণ্ঠ',
  settings: 'privacy account theme dark mode language notifications password',
  gallery: 'photos pictures images',
  cricbuzz: 'cricbuzz score sports live',
  facebook: 'fb social',
  privateBrowser: 'incognito identity anonymous hide device web internet',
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
