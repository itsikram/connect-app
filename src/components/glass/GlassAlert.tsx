import React from 'react';
import {
  Alert,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AlertButton,
  type AlertOptions,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS, glassPalette } from '../../theme/glass';
import Modal, { isAppModalVisible } from '../SystemBarsModal';
import GlassButton from './GlassButton';
import GlassSurface from './GlassSurface';
import { useReduceMotion } from './motion';

export type GlassAlertButton = AlertButton;

export type GlassAlertProps = {
  visible: boolean;
  title: string;
  message?: string;
  /** Same shape as Alert.alert's buttons; defaults to a single "OK". */
  buttons?: GlassAlertButton[];
  /** Tapping outside or Android back closes it (as with a cancel button). */
  cancelable?: boolean;
  /** Called after any button or dismissal closes the alert. */
  onClose: () => void;
  onDismiss?: () => void;
};

/**
 * iOS 26 alert (DESIGN.md §4): strong glass card, radius 32, title and
 * message left-aligned, capsule buttons 48 tall: side by side for two,
 * stacked for three or more. Cancel is glass, the preferred action is
 * prominent, destructive ones are red.
 */
export function GlassAlert({
  visible,
  title,
  message,
  buttons,
  cancelable,
  onClose,
  onDismiss,
}: GlassAlertProps) {
  const { colors, isDarkMode } = useTheme();
  const palette = glassPalette(isDarkMode);
  const reduce = useReduceMotion();
  const progress = React.useRef(new Animated.Value(0)).current;
  const list = buttons && buttons.length ? buttons : [{ text: 'OK' }];
  const cancelButton = list.find(b => b.style === 'cancel');
  const canDismiss = cancelable ?? Boolean(cancelButton);

  React.useEffect(() => {
    if (!visible) {
      progress.setValue(0);
      return;
    }
    if (reduce) {
      progress.setValue(1);
      return;
    }
    Animated.spring(progress, {
      toValue: 1,
      useNativeDriver: true,
      speed: 20,
      bounciness: 6,
    }).start();
  }, [visible, reduce, progress]);

  // Cancel first in a row (iOS puts it on the left); last when stacked.
  const stacked = list.length > 2;
  const ordered = stacked
    ? [...list.filter(b => b.style !== 'cancel'), ...list.filter(b => b.style === 'cancel')]
    : [...list.filter(b => b.style === 'cancel'), ...list.filter(b => b.style !== 'cancel')];
  // The preferred action: the last ordinary button.
  const preferred = [...ordered].reverse().find(b => !b.style || b.style === 'default');

  const press = (button?: GlassAlertButton) => {
    onClose();
    button?.onPress?.();
  };

  const dismiss = () => {
    if (!canDismiss) return;
    onClose();
    if (cancelButton) cancelButton.onPress?.();
    else onDismiss?.();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={dismiss}
    >
      <View style={styles.center}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: palette.scrim }]}
          onPress={dismiss}
          accessibilityRole="button"
          accessibilityLabel="Close"
          accessible={canDismiss}
        />
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.cardWrap,
            {
              opacity: progress.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 1, 1] }),
              transform: [
                { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
              ],
            },
          ]}
        >
          <GlassSurface variant="sheet" rim shadow="high" style={styles.card}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.text.primary }]}>
              {title}
            </Text>
            {message ? (
              <Text style={[styles.message, { color: palette.muted }]}>{message}</Text>
            ) : null}
            <View style={[styles.buttons, !stacked && styles.row]}>
              {ordered.map((button, i) => (
                <GlassButton
                  key={`${button.text}-${i}`}
                  title={button.text || 'OK'}
                  size="large"
                  variant={
                    button.style === 'destructive'
                      ? 'destructive'
                      : button === preferred
                      ? 'prominent'
                      : 'glass'
                  }
                  onPress={() => press(button)}
                  style={!stacked ? styles.flex : undefined}
                />
              ))}
            </View>
          </GlassSurface>
        </Animated.View>
      </View>
    </Modal>
  );
}

type Request = {
  id: number;
  title: string;
  message?: string;
  buttons?: GlassAlertButton[];
  options?: AlertOptions;
};

let showInHost: ((request: Request) => void) | null = null;
let nextId = 1;

/**
 * Same arguments as Alert.alert. Shows the Liquid Glass alert when a
 * GlassAlertHost is mounted, otherwise (and on iOS while another modal is
 * showing, which iOS cannot stack) the system alert.
 */
export function glassAlert(
  title: string,
  message?: string,
  buttons?: GlassAlertButton[],
  options?: AlertOptions,
) {
  if (!showInHost || (Platform.OS === 'ios' && isAppModalVisible())) {
    Alert.alert(title, message, buttons, options);
    return;
  }
  showInHost({ id: nextId++, title, message, buttons, options });
}

/** Mount once near the app root; glassAlert() then shows glass alerts. */
export function GlassAlertHost() {
  const [queue, setQueue] = React.useState<Request[]>([]);

  React.useEffect(() => {
    const show = (request: Request) => setQueue(q => [...q, request]);
    showInHost = show;
    return () => {
      if (showInHost === show) showInHost = null;
    };
  }, []);

  const current = queue[0];
  if (!current) return null;
  return (
    <GlassAlert
      key={current.id}
      visible
      title={current.title}
      message={current.message}
      buttons={current.buttons}
      cancelable={current.options?.cancelable}
      onDismiss={current.options?.onDismiss}
      onClose={() => setQueue(q => q.slice(1))}
    />
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  cardWrap: { width: '100%', maxWidth: 360 },
  card: {
    borderRadius: GLASS_RADIUS.alert,
    padding: 22,
  },
  title: { fontSize: 17, fontWeight: '700', letterSpacing: -0.2 },
  message: { fontSize: 15, lineHeight: 20, marginTop: 6 },
  buttons: { marginTop: 20, gap: 10 },
  row: { flexDirection: 'row' },
  flex: { flex: 1 },
});

export default GlassAlert;
