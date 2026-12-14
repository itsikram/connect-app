/**
 * Loads react-native-agora (4.x API: createAgoraRtcEngine, RtcTextureView) for
 * the native call engine. Returns null where it cannot load: requiring it
 * where the native module is missing (Expo Go) throws. agoraNg.web.ts keeps
 * Metro from resolving the package on web at all.
 */
export function loadAgoraNg(): any | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('react-native-agora');
  } catch (_) {
    return null;
  }
}
