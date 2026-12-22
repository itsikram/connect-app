import React, { useMemo, useRef } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  Vibration,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';

/** How far a message must be pulled to reply, and how far it can go. */
export const REPLY_THRESHOLD = 56;
const MAX_PULL = 84;

type Props = {
  children: React.ReactNode;
  onReply: () => void;
  /** Colour of the reply arrow and its ring. */
  accent: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Pull a message to the right to reply to it, like iMessage and WhatsApp.
 * The bubble follows the finger with resistance, a reply arrow grows in from
 * the left, the phone ticks once at the point where letting go replies, and
 * the bubble springs back either way.
 *
 * Only clearly sideways moves are taken, so scrolling the chat and long
 * presses keep working.
 */
export default function SwipeToReply({ children, onReply, accent, disabled, style }: Props) {
  const pull = useRef(new Animated.Value(0)).current;
  const armed = useRef(false);
  const onReplyRef = useRef(onReply);
  onReplyRef.current = onReply;

  const responder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_e, g) =>
          !disabled && g.dx > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8,
        onMoveShouldSetPanResponder: (_e, g) =>
          !disabled && g.dx > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          armed.current = false;
        },
        onPanResponderMove: (_e, g) => {
          const dx = Math.max(0, g.dx);
          // Follows the finger, then slows down past the threshold.
          const value = dx <= REPLY_THRESHOLD
            ? dx
            : Math.min(MAX_PULL, REPLY_THRESHOLD + (dx - REPLY_THRESHOLD) * 0.35);
          pull.setValue(value);
          const nowArmed = dx >= REPLY_THRESHOLD;
          if (nowArmed && !armed.current) {
            try {
              Vibration.vibrate(8);
            } catch {
              // No vibrator: the arrow still shows it.
            }
          }
          armed.current = nowArmed;
        },
        onPanResponderRelease: () => {
          const reply = armed.current;
          armed.current = false;
          Animated.spring(pull, {
            toValue: 0,
            useNativeDriver: true,
            speed: 18,
            bounciness: 6,
          }).start();
          if (reply) onReplyRef.current();
        },
        onPanResponderTerminate: () => {
          armed.current = false;
          Animated.spring(pull, { toValue: 0, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
        },
      }),
    [disabled, pull],
  );

  const iconOpacity = pull.interpolate({
    inputRange: [8, REPLY_THRESHOLD],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const iconScale = pull.interpolate({
    inputRange: [0, REPLY_THRESHOLD, MAX_PULL],
    outputRange: [0.4, 1, 1.12],
    extrapolate: 'clamp',
  });

  return (
    <View style={style} {...responder.panHandlers}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.icon,
          {
            borderColor: accent,
            opacity: iconOpacity,
            transform: [{ scale: iconScale }],
          },
        ]}
      >
        <Icon name="reply" size={18} color={accent} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: pull }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  icon: {
    position: 'absolute',
    left: 14,
    top: '50%',
    marginTop: -16,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
});
