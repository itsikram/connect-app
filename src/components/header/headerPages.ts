/** The first page of each tab that can show the app header. */
export const TAB_MAIN_SCREEN: Record<string, string> = {
  Home: 'HomeMain',
  Connects: 'ConnectsMain',
  Videos: 'VideosMain',
  Menu: 'MenuHome',
};

/** Inner pages that show the app header with a back button and this title. */
const PAGE_TITLES: Record<string, string> = {
  SinglePost: 'Post',
  ConnectProfile: 'Profile',
  Settings: 'Settings',
};

export type HeaderPage = {
  show: boolean;
  /** Set on inner pages: the header shows a back button and this title. */
  title?: string;
};

/**
 * What the app header shows for a tab and the page open inside it. Pages
 * that aren't listed (camera, gallery, a single video, the post editor, the
 * Menu tools) draw their own top row, so the app header stays away.
 */
export function getHeaderPage(tab: string, screen?: string): HeaderPage {
  const main = TAB_MAIN_SCREEN[tab];
  if (!main) return { show: false };
  const current = screen || main;
  if (current === main) return { show: tab !== 'Menu' };
  // The Menu tab opens posts and profiles with their own top row.
  if (tab === 'Menu' && current !== 'Settings') return { show: false };
  const title = PAGE_TITLES[current];
  return title ? { show: true, title } : { show: false };
}
