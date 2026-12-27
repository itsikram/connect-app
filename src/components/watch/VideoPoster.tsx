import React from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { isVideoFileUrl, sizedImage } from '../../lib/imageUrl';

/**
 * A video's picture with a play mark, in place of a player: nothing of the
 * video itself is downloaded. Touches go to whatever is around it.
 */
const VideoPoster = ({
  thumbnail,
  width,
  badge = true,
  style,
}: {
  thumbnail?: string | null;
  /** How wide it is shown, for the size of the picture. */
  width: number;
  badge?: boolean;
  style?: StyleProp<ViewStyle>;
}) => (
  <View pointerEvents="none" style={[styles.box, style]}>
    {/* Some old videos have the video itself in the place of the picture. */}
    {thumbnail && !isVideoFileUrl(thumbnail) ? (
      <Image
        source={{ uri: sizedImage(thumbnail, width) }}
        style={StyleSheet.absoluteFill}
        resizeMode="contain"
      />
    ) : null}
    {badge ? (
      <View style={styles.badge}>
        <Icon name="play-arrow" size={38} color="#fff" />
      </View>
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  badge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
});

export default VideoPoster;
