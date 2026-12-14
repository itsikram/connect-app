import React from 'react';
import { HeaderHeightContext } from '@react-navigation/elements';

/**
 * Height of the floating glass app header above this screen, or 0 when the
 * screen has no such header (e.g. the same screen pushed in the Message or
 * Menu stack). Pad scroll content by it so nothing starts hidden behind
 * the bar while content can still scroll under it.
 */
export default function useGlassHeaderInset(): number {
  return React.useContext(HeaderHeightContext) ?? 0;
}
