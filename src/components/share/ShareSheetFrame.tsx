import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import KeyboardSafeView from '../KeyboardSafeView';
import Modal from '../SystemBarsModal';
import GlassSheetFill, { useGlassFillColor } from '../glass/GlassSheetFill';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS_RADIUS, glassHairline } from '../../theme/glass';

/** The glass bottom sheet both share steps are drawn in. */
export default function ShareSheetFrame({
  title,
  onClose,
  onBack,
  fill = false,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Shows an arrow; the phone's Back button does the same. */
  onBack?: () => void;
  /** As tall as it may be, for a list that is searched. */
  fill?: boolean;
  children: React.ReactNode;
}) {
  const { colors } = useTheme();
  const background = useGlassFillColor(colors.surface.primary);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onBack || onClose}>
      <KeyboardSafeView force style={styles.overlay}>
        <Pressable
          style={[StyleSheet.absoluteFill, styles.backdrop]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <View
          style={[
            styles.sheet,
            fill && styles.fill,
            { backgroundColor: background, borderColor: glassHairline(colors) },
          ]}
        >
          <GlassSheetFill />
          <View style={styles.header}>
            {onBack ? (
              <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="Back">
                <Icon name="arrow-back" size={24} color={colors.text.primary} />
              </Pressable>
            ) : null}
            <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
              {title}
            </Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Cancel">
              <Icon name="close" size={24} color={colors.text.secondary} />
            </Pressable>
          </View>
          {children}
        </View>
      </KeyboardSafeView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Also behind the phone's navigation bar, which the modal leaves free.
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: '#0008' },
  sheet: {
    maxHeight: '92%',
    borderTopLeftRadius: GLASS_RADIUS.sheet,
    borderTopRightRadius: GLASS_RADIUS.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
  },
  fill: { height: '92%' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  title: { flex: 1, fontSize: 18, fontWeight: '700' },
});
