import { StackActions } from '@react-navigation/native';
import { TAB_MAIN_SCREEN } from './headerPages';

/**
 * Back for a button in the tab header. The header belongs to the tab
 * navigator, so a plain goBack() would leave the tab; this closes the page on
 * top of the tab's own stack instead.
 */
export function goBackInTab(navigation: any) {
  const tabs = navigation.getState?.();
  const tab = tabs?.routes?.[tabs.index];
  if (tab?.state?.key && tab.state.index > 0) {
    navigation.dispatch({
      ...StackActions.pop(),
      target: tab.state.key,
      // dispatch() would fill in the tab's key here, and the stack then looks
      // for a page with that key to close and finds none.
      source: undefined,
    });
    return;
  }
  // Opened straight from another tab or a link: there is nothing to pop.
  const tabName = tab?.name || 'Home';
  navigation.navigate(tabName, { screen: TAB_MAIN_SCREEN[tabName] });
}
