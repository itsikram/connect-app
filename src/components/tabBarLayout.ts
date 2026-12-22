import { Platform } from 'react-native';
import { GLASS_SIZE } from '../theme/glass';

/**
 * Where the floating glass tab bar sits (ProfessionalTabBar). It floats over
 * the screens, so lists pad their bottom by TAB_BAR_HEIGHT (or
 * tabBarInset(insets.bottom)) to keep their last items clear of it.
 */

/** Distance from the screen bottom to the capsule. */
export function tabBarBottomOffset(safeAreaBottom: number): number {
  // iOS: just above the home indicator. Android: the app shell already
  // reserves the navigation bar (safeAreaBottom is 0 there).
  return Platform.OS === 'ios'
    ? Math.max(safeAreaBottom - 8, 10)
    : GLASS_SIZE.tabBarBottom + safeAreaBottom;
}

/** Height the tab bar covers at the bottom of a screen, including its gap. */
export function tabBarInset(safeAreaBottom: number): number {
  return tabBarBottomOffset(safeAreaBottom) + GLASS_SIZE.tabBar;
}

/** Matches ProfessionalTabBar container `bottom` so overlays can sit in the same slot. */
export const TAB_BAR_BOTTOM_OFFSET = 30;
/** What the capsule covers on a typical phone (iOS: 34 pt home-indicator inset). */
export const TAB_BAR_HEIGHT = Platform.OS === 'ios' ? tabBarInset(34) : tabBarInset(0);
