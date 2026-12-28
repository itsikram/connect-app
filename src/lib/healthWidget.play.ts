// The Google Play version has no Blood pressure and no Heart rate page, so
// there are no readings for the Health widget: nothing here reads or sends any.
type Original = typeof import('./healthWidget');

export const onWidgetPressures: Original['onWidgetPressures'] = () => () => {};
export const mirrorHealth: Original['mirrorHealth'] = async () => {};
export const takeWidgetPressures: Original['takeWidgetPressures'] = async () => {};
export const setHealthWidgetAccount: Original['setHealthWidgetAccount'] = () => {};
