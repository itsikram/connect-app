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
  connects: { title: 'Connects', faIcon: 'user-friends', colors: ['#3B82F6', '#1D4ED8'] },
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
  recovery: { title: 'Recovery', faIcon: 'hand-holding-heart', colors: ['#EC4899', '#BE185D'] },
  marketplace: { title: 'Marketplace', faIcon: 'store', colors: ['#14B8A6', '#0F766E'] },
  wallet: { title: 'Wallet', faIcon: 'wallet', colors: ['#F59E0B', '#B45309'] },
  settings: { title: 'Settings', faIcon: 'cog', colors: ['#64748B', '#334155'] },
};
