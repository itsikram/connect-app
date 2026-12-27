/**
 * From a game back to the Menu page. Opened from the bell or the assistant, a
 * game can be the first page of the Menu tab, with no Menu page to go back to.
 */
export const leaveGame = (navigation: any) => {
  if (navigation.getState?.()?.routes?.[0]?.name === 'MenuHome') navigation.popToTop();
  else navigation.reset({ index: 0, routes: [{ name: 'MenuHome' }] });
};
