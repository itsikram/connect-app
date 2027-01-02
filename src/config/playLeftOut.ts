import { PLAY_STORE } from './store';

/**
 * Doors to the parts the Google Play version leaves out: Menu tiles, and what
 * the AI agent can do. The parts themselves are in scripts/play/storeBuild.js.
 */

const TILES = new Set([
  'youtube',
  'cricbuzz',
  'facebook',
  'privateBrowser',
  'vpnBrowser',
  'adBlocker',
  'maps',
  'contacts',
  'gmail',
  'calendar', // Google Calendar; Connect's own planner is 'calendar-events'
  'drive',
  'photos',
  'wallet',
  'heart-rate',
  'blood-pressure',
  'recovery',
]);

const AGENT_ACTIONS = new Set([
  'SEARCH_YOUTUBE',
  'DOWNLOAD_YOUTUBE',
  'navigate_youtube',
  'navigate_facebook',
  'navigate_vpn_browser',
  'navigate_cricbuzz',
  'navigate_maps',
  'navigate_contacts',
  'navigate_calendar',
  'navigate_drive',
  'navigate_mail',
  'navigate_photos',
  'navigate_wallet',
  'navigate_subscriptions',
  'navigate_heart_rate',
  'navigate_blood_pressure',
  'navigate_video_library',
  // RECOVERY_HELP, the page with helplines, stays for people in danger.
  'RECOVERY_SUMMARY',
  'RECOVERY_CHECKIN',
  'LOG_CRAVING',
  'LOG_LAPSE',
  'ASK_RECOVERY_COACH',
  'RECOVERY_SOS',
  'navigate_recovery',
  'navigate_recovery_checkin',
  'navigate_recovery_coach',
  'navigate_recovery_plan',
  'navigate_recovery_progress',
  'navigate_recovery_settings',
]);

export const isTileLeftOut = (id: string): boolean => PLAY_STORE && TILES.has(id);

export const isAgentActionLeftOut = (name: string): boolean =>
  PLAY_STORE && AGENT_ACTIONS.has(name);
