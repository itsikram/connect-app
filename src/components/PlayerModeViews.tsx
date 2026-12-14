import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { PlayerMode, setPlayerMode } from '../lib/playerMode';

const MODES: { id: PlayerMode; label: string; icon: string }[] = [
  { id: 'audio', label: 'Audio', icon: 'music-note' },
  { id: 'video', label: 'Video', icon: 'videocam' },
];

/** Audio | Video switch, drawn over the player's picture. */
export function PlayerModeSwitch({ mode }: { mode: PlayerMode }) {
  return (
    <View style={styles.switch} accessibilityRole="radiogroup">
      {MODES.map(item => {
        const active = item.id === mode;
        return (
          <Pressable
            key={item.id}
            style={[styles.option, active && styles.optionActive]}
            onPress={() => setPlayerMode(item.id)}
            hitSlop={{ top: 8, bottom: 8 }}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            accessibilityLabel={`${item.label} mode`}
          >
            <Icon name={item.icon} size={13} color={active ? '#111' : '#fff'} />
            <Text style={[styles.optionText, active && styles.optionTextActive]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Cover art for audio mode. It lies on top of the video view, which must stay
 * mounted: on Android a player without a view is dropped from the playback
 * service, and the music would stop when the screen locks.
 */
export function PlayerArtwork({ thumbnail, loading }: { thumbnail?: string; loading?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [thumbnail]);
  const source = thumbnail && !failed ? { uri: thumbnail } : null;

  return (
    <View style={styles.artwork} pointerEvents="none" testID="player-artwork">
      {source ? <Image source={source} style={styles.backdrop} blurRadius={22} /> : null}
      <View style={styles.sleeve}>
        {source ? (
          <Image source={source} style={styles.cover} onError={() => setFailed(true)} />
        ) : (
          <Icon name="music-note" size={48} color="rgba(255,255,255,0.75)" />
        )}
        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color="#fff" />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  switch: {
    flexDirection: 'row',
    padding: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  optionActive: { backgroundColor: '#fff' },
  optionText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  optionTextActive: { color: '#111' },
  artwork: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: '#131a1d',
  },
  backdrop: { ...StyleSheet.absoluteFill, width: '100%', height: '100%', opacity: 0.45 },
  sleeve: {
    height: '64%',
    aspectRatio: 1,
    marginTop: 22,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#262a35',
  },
  cover: { width: '100%', height: '100%' },
  loading: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
});
