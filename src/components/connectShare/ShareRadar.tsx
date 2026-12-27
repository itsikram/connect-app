import React, { useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReduceMotion } from '../glass/motion';
import { firstName, isVouched, type NearbyDevice, type Person } from '../../lib/connectShare/model';
import { Avatar, useShareColors } from './ui';

/** More fit on the list below; the radar stays readable. */
const MAX_ON_RADAR = 6;
/** A person: avatar centre to the top of the bubble, and to the end of its two labels. */
const PERSON_UP = 26;
const PERSON_DOWN = 62;
/** Me in the middle: avatar radius, and avatar centre to the end of the labels. */
const ME_UP = 36;
const ME_DOWN = 72;

/**
 * Who is near: this phone in the middle, the people found around it. Tap a
 * person to send. A cyan ring means "same network, ready"; amber means the
 * phone is near but on another network.
 */
export default function ShareRadar({
  me,
  deviceName,
  devices,
  searching,
  onPick,
  size,
}: {
  me: Person | null;
  deviceName: string;
  devices: NearbyDevice[];
  searching: boolean;
  onPick: (device: NearbyDevice) => void;
  size: number;
}) {
  const c = useShareColors();
  const reduce = useReduceMotion();
  const pulses = [useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current];

  useEffect(() => {
    if (reduce || !searching) {
      pulses.forEach((p) => p.setValue(0));
      return;
    }
    const loops = pulses.map((value, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 1300),
          Animated.timing(value, { toValue: 1, duration: 2600, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(value, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce, searching]);

  // People sit on one oval track around me, far enough that no bubble covers mine.
  const height = size;
  const center = { x: size / 2, y: height / 2 };
  const rx = size / 2 - 44;
  const ry = Math.max(ME_UP + PERSON_DOWN, Math.min(ME_DOWN + PERSON_UP + 6, height / 2 - PERSON_DOWN));
  const rings = [0.45, 0.75, 1].map((f) => ({ x: rx * f, y: ry * f }));

  const placed = useMemo(() => {
    const shown = devices.slice(0, MAX_ON_RADAR);
    const n = shown.length;
    return shown.map((device, i) => {
      // One person: up and to the right. More: spread evenly, starting near the top.
      const angle = (n === 1 ? -50 : -70 + (360 / n) * i) * (Math.PI / 180);
      return { device, x: center.x + Math.cos(angle) * rx, y: center.y + Math.sin(angle) * ry };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devices, size]);

  return (
    <View style={[styles.box, { width: size, height }]} accessibilityLabel="People near you">
      {rings.map((r, i) => (
        <View
          key={`ring${i}`}
          pointerEvents="none"
          style={[
            styles.ring,
            {
              // A circle squeezed into an oval (a plain view's corners would make a pill).
              width: r.x * 2,
              height: r.x * 2,
              borderRadius: r.x,
              left: center.x - r.x,
              top: center.y - r.x,
              transform: [{ scaleY: r.y / r.x }],
              borderColor: c.border,
              opacity: 1 - i * 0.22,
            },
          ]}
        />
      ))}
      {pulses.map((value, i) => (
        <Animated.View
          key={`pulse${i}`}
          pointerEvents="none"
          style={[
            styles.ring,
            {
              width: rx * 2,
              height: rx * 2,
              borderRadius: rx,
              left: center.x - rx,
              top: center.y - rx,
              borderColor: c.primary,
              borderWidth: 2,
              opacity: value.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.55, 0] }),
              transform: [{ scaleY: ry / rx }, { scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1] }) }],
            },
          ]}
        />
      ))}

      <View style={[styles.me, { left: center.x - 44, top: center.y - ME_UP }]} pointerEvents="none">
        <Avatar uri={me?.profilePic} name={me?.name || 'You'} size={72} ring={c.primary} />
        <Text style={[styles.meName, { color: c.text }]} numberOfLines={1}>
          You
        </Text>
        <Text style={[styles.meDevice, { color: c.muted }]} numberOfLines={1}>
          {deviceName}
        </Text>
      </View>

      {placed.map(({ device, x, y }) => (
        <RadarPerson key={device.key} device={device} x={x} y={y} onPress={() => onPick(device)} />
      ))}
    </View>
  );
}

function RadarPerson({ device, x, y, onPress }: { device: NearbyDevice; x: number; y: number; onPress: () => void }) {
  const c = useShareColors();
  const appear = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(appear, { toValue: 1, friction: 6, tension: 80, useNativeDriver: true }).start();
  }, [appear]);
  const ring = device.reach === 'yes' ? c.primary : device.reach === 'no' ? c.warning : c.border;
  const label = device.own ? device.deviceName : firstName(device.name);
  const vouched = isVouched(device);
  const note = device.reach === 'no' ? 'Other network' : !vouched ? 'Not verified' : device.own ? 'Your device' : device.deviceName;
  return (
    <Animated.View
      style={[
        styles.person,
        { left: x - 40, top: y - PERSON_UP, opacity: appear, transform: [{ scale: appear.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] },
      ]}
    >
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.personTap, pressed && { opacity: 0.7 }]}
        accessibilityRole="button"
        accessibilityLabel={`Send to ${device.name}, ${device.deviceName}${device.reach === 'no' ? ', on another network' : ''}${vouched ? '' : ', not verified'}`}
        hitSlop={6}
      >
        <View>
          <Avatar uri={device.profilePic} name={device.name} size={52} ring={ring} />
          {device.reach === 'checking' ? (
            <View style={[styles.badge, { backgroundColor: c.elevated }]}>
              <ActivityIndicator size="small" color={c.primary} style={styles.spinner} />
            </View>
          ) : null}
        </View>
        <Text style={[styles.personName, { color: c.text }]} numberOfLines={1}>
          {label}
        </Text>
        <Text style={[styles.personNote, { color: device.reach === 'no' || !vouched ? c.warning : c.muted }]} numberOfLines={1}>
          {note}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: 'center', overflow: 'visible' },
  ring: { position: 'absolute', borderWidth: 1 },
  me: { position: 'absolute', width: 88, alignItems: 'center' },
  meName: { marginTop: 6, fontSize: 13, fontWeight: '700' },
  meDevice: { fontSize: 11, maxWidth: 120 },
  person: { position: 'absolute', width: 80, alignItems: 'center' },
  personTap: { alignItems: 'center', width: 80 },
  personName: { marginTop: 4, fontSize: 12.5, fontWeight: '700', maxWidth: 80 },
  personNote: { fontSize: 10.5, maxWidth: 80 },
  badge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spinner: { transform: [{ scale: 0.6 }] },
});
