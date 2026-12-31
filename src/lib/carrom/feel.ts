import * as Haptics from 'expo-haptics';

/** The lightest touch the phone can give, as from a dial. Nothing where there is no vibrator. */
export const tick = () => {
  Haptics.selectionAsync().catch(() => {});
};
