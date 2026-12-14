import type { WebAppShortcut } from './WebAppScreen';

/** The Google web apps that have their own Connect screen. */
const GOOGLE_APPS: Array<{
  route: string;
  label: string;
  icon: string;
  tint: string;
}> = [
  { route: 'GoogleMail', label: 'Gmail', icon: 'mail', tint: '#EA4335' },
  { route: 'GoogleCalendar', label: 'Calendar', icon: 'event', tint: '#4285F4' },
  { route: 'GoogleDrive', label: 'Drive', icon: 'add-to-drive', tint: '#0F9D58' },
  { route: 'GooglePhotos', label: 'Photos', icon: 'photo-library', tint: '#F4B400' },
  { route: 'GoogleContacts', label: 'Contacts', icon: 'contacts', tint: '#4285F4' },
  { route: 'GoogleMaps', label: 'Maps', icon: 'map', tint: '#34A853' },
];

/** Menu shortcuts that swap this Google screen for another one. */
export function googleAppSwitcher(currentRoute: string): WebAppShortcut[] {
  return GOOGLE_APPS.filter(app => app.route !== currentRoute).map(app => ({
    key: `app-${app.route}`,
    label: app.label,
    icon: app.icon,
    tint: app.tint,
    onPress: ({ navigation }) => navigation.replace(app.route),
  }));
}

export const GOOGLE_APPS_TITLE = 'Google apps';
