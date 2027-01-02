/** The Settings list, in the same order and words as the website. */
export const SETTINGS_SECTIONS = [
  { id: 'profile', title: 'Profile', hint: 'Name, username, work', icon: 'person' },
  { id: 'account', title: 'Account', hint: 'Email, password, locks', icon: 'lock' },
  { id: 'privacy', title: 'Privacy', hint: 'Who sees what', icon: 'security' },
  { id: 'feed', title: 'Feed', hint: 'Topics, order, snoozed people', icon: 'dynamic-feed' },
  { id: 'notification', title: 'Notifications', hint: 'Alerts and emails', icon: 'notifications' },
  { id: 'message', title: 'Chats', hint: 'Typing, face mode, background', icon: 'chat' },
  { id: 'preference', title: 'Display and sound', hint: 'Theme, language, ringtone', icon: 'tune' },
  { id: 'permissions', title: 'Permissions', hint: 'Microphone, camera, notifications', icon: 'vpn-key' },
  // Only for people who have it: see useSettingsSections in Settings.tsx.
  { id: 'assistant', title: 'Personal AI', hint: 'Name, memory, voice', icon: 'auto-awesome' },
  { id: 'storage', title: 'Storage', hint: 'Google Drive, temporary files', icon: 'storage' },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

/** Sections that now live inside another one; older links still use them. */
const MOVED: Record<string, SettingsSectionId> = {
  sound: 'preference',
  cache: 'storage',
};

/** The section a link asks for, or null for the list. */
export const findSettingsSection = (tab?: unknown) => {
  const id = MOVED[String(tab)] || tab;
  return SETTINGS_SECTIONS.find(section => section.id === id) || null;
};
