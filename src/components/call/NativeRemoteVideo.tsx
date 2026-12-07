import React, { useEffect, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import {
  NativeRemoteVideo as NativeRemoteVideoState,
  getNativeRemoteVideo,
  onNativeRemoteVideo,
  remoteVideoShowing,
} from '../../lib/nativeCallEngine';

// RenderModeType (react-native-agora): Hidden fills the view (cropping),
// Fit shows the whole picture.
const RENDER_HIDDEN = 1;
const RENDER_FIT = 2;

let textureView: any;
function getTextureView(): any {
  if (textureView === undefined) {
    try {
      // Loaded only here: requiring react-native-agora where the native
      // module is missing (Expo Go) throws.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      textureView = require('react-native-agora').RtcTextureView || null;
    } catch (_) {
      textureView = null;
    }
  }
  return textureView;
}

/** The native engine's view of the other side's video (lib/nativeCallEngine). */
export function useNativeRemoteVideo(): NativeRemoteVideoState {
  const [state, setState] = useState<NativeRemoteVideoState>(getNativeRemoteVideo);
  useEffect(() => onNativeRemoteVideo(setState), []);
  return state;
}

type Props = {
  state: NativeRemoteVideoState;
  /** Their shared screen is on (the call page reported it). */
  screenOn: boolean;
};

/**
 * The other side's camera (and shared screen) drawn by Agora's native engine,
 * under the see-through call page (which still draws my own camera). Same
 * layout as the page used: their camera fills the screen; while they share
 * their screen, the screen fills it (whole picture) and their camera is a
 * small tile at the top left.
 */
export default function NativeRemoteVideo({ state, screenOn }: Props) {
  const { width, height } = useWindowDimensions();
  const TextureView = getTextureView();
  if (!TextureView || !state.channelName) return null;
  const cameraUid = state.cameraUid !== null && remoteVideoShowing(state.cameraState) ? state.cameraUid : null;
  const screenUid = screenOn && state.screenUid !== null && remoteVideoShowing(state.screenState) ? state.screenUid : null;
  if (cameraUid === null && screenUid === null) return null;
  const tileSize = {
    width: Math.min(148, Math.max(96, width * 0.28)),
    height: Math.min(198, Math.max(128, height * 0.22)),
  };
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {screenUid !== null ? (
        <TextureView
          key={`screen-${screenUid}`}
          style={StyleSheet.absoluteFill}
          canvas={{ uid: screenUid, renderMode: RENDER_FIT }}
        />
      ) : null}
      {cameraUid !== null && screenUid !== null ? (
        <View style={[styles.tile, tileSize]}>
          <TextureView
            key={`tile-${cameraUid}`}
            style={StyleSheet.absoluteFill}
            canvas={{ uid: cameraUid, renderMode: RENDER_HIDDEN }}
          />
        </View>
      ) : null}
      {cameraUid !== null && screenUid === null ? (
        <TextureView
          key={`camera-${cameraUid}`}
          style={StyleSheet.absoluteFill}
          canvas={{ uid: cameraUid, renderMode: RENDER_HIDDEN }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    position: 'absolute',
    top: 96,
    left: 12,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.28)',
    backgroundColor: '#000',
  },
});
