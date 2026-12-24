import React from 'react';
import { Image, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { ResolvedWallpaper } from '../utils/chatThemes';

// Teal with faint chat doodles; drawn by scripts/make-chat-wallpaper.py.
const DEFAULT_WALLPAPER = require('../assets/images/chat-wallpaper.jpg');

/**
 * The chat's built-in wallpapers: a theme's gradient, and for the default
 * look the doodle picture on top of it (the gradient shows while it loads).
 * A person's own wallpaper picture is drawn by the screen itself.
 */
const ChatWallpaperFill = ({ wallpaper }: { wallpaper: ResolvedWallpaper }) => {
  if (wallpaper.type === 'image') return null;
  return (
    <>
      <LinearGradient
        colors={wallpaper.value as [string, string, ...string[]]}
        style={StyleSheet.absoluteFill}
      />
      {wallpaper.type === 'default' ? (
        <Image
          source={DEFAULT_WALLPAPER}
          style={[StyleSheet.absoluteFill, styles.picture]}
          resizeMode="cover"
          fadeDuration={0}
          accessibilityIgnoresInvertColors
        />
      ) : null}
    </>
  );
};

const styles = StyleSheet.create({
  picture: { width: '100%', height: '100%' },
});

export default React.memo(ChatWallpaperFill);
