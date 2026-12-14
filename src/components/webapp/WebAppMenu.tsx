import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Keyboard,
  KeyboardTypeOptions,
  LayoutChangeEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type ViewInstance,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import Modal, { useRealSafeAreaInsets } from '../SystemBarsModal';
import VoiceTextInput from '../VoiceTextInput';
import { useTheme } from '../../contexts/ThemeContext';
import type { FabFrame } from './FloatingConnectButton';

const LOGO = require('../../assets/images/logo.png');

export type WebAppAction = {
  key: string;
  label: string;
  /** MaterialIcons name. */
  icon: string;
  onPress: () => void;
  disabled?: boolean;
  /** Icon colour; defaults to the menu's accent colour. */
  tint?: string;
  /** Keep the menu open after the action runs. */
  keepOpen?: boolean;
};

export type WebAppMenuSection = {
  title?: string;
  actions: WebAppAction[];
};

export type WebAppSearchConfig = {
  placeholder: string;
  onSubmit: (text: string) => void;
  /** Text the field starts with each time the menu opens. */
  initialValue?: string;
  keyboardType?: KeyboardTypeOptions;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  anchor: FabFrame | null;
  title: string;
  subtitle?: string;
  accentColor: string;
  sections: WebAppMenuSection[];
  search?: WebAppSearchConfig;
};

const GAP = 10;
const SCREEN_MARGIN = 12;
const COLUMNS = 4;

export default function WebAppMenu({
  visible,
  onClose,
  anchor,
  title,
  subtitle,
  accentColor,
  sections,
  search,
}: Props) {
  const { colors, isDarkMode } = useTheme();
  // The modal covers the whole window, while the app shell around this
  // component has already padded the bars and reports 0 for them.
  const insets = useRealSafeAreaInsets();
  const [area, setArea] = useState({ width: 0, height: 0 });
  // Where this modal's area starts in the window. The button reports its
  // frame in window coordinates; measuring both the same way keeps the menu
  // lined up even when the modal and the screen start at different heights.
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const fillRef = useRef<ViewInstance>(null);
  const [query, setQuery] = useState('');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const appear = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    setQuery(search?.initialValue ?? '');
    appear.setValue(0);
    Animated.spring(appear, {
      toValue: 1,
      useNativeDriver: true,
      friction: 8,
      tension: 90,
    }).start();
    // Only reset when the menu opens, not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(hideEvent, () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
      setKeyboardOpen(false);
    };
  }, [visible]);

  const onAreaLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setArea(prev =>
      prev.width === width && prev.height === height ? prev : { width, height },
    );
    fillRef.current?.measureInWindow((x, y) =>
      setOrigin(prev => (prev && prev.x === x && prev.y === y ? prev : { x, y })),
    );
  };

  const runAction = (action: WebAppAction) => {
    if (action.disabled) return;
    if (!action.keepOpen) onClose();
    // Let the modal start closing before alerts, sheets or navigation.
    setTimeout(action.onPress, action.keepOpen ? 0 : 60);
  };

  const submitSearch = () => {
    const text = query.trim();
    if (!text || !search) return;
    Keyboard.dismiss();
    onClose();
    setTimeout(() => search.onSubmit(text), 60);
  };

  // --- Placement: open beside the button, above it when it sits low. ---
  const cardWidth = Math.min(360, Math.max(0, area.width - SCREEN_MARGIN * 2));
  const fab =
    anchor && origin
      ? { x: anchor.x - origin.x, y: anchor.y - origin.y, size: anchor.size }
      : { x: area.width - 64, y: area.height * 0.6, size: 54 };
  const onRight = fab.x + fab.size / 2 > area.width / 2;
  const below = fab.y + fab.size / 2 < area.height / 2;
  const left = onRight
    ? Math.max(SCREEN_MARGIN, fab.x + fab.size - cardWidth)
    : Math.min(fab.x, area.width - cardWidth - SCREEN_MARGIN);
  const topLimit = insets.top + SCREEN_MARGIN;
  const bottomLimit = area.height - insets.bottom - SCREEN_MARGIN;

  let placement: { top?: number; bottom?: number; maxHeight: number };
  if (keyboardOpen) {
    // Keep the search field clear of the keyboard.
    placement = { top: topLimit, maxHeight: Math.max(160, area.height * 0.5) };
  } else if (below) {
    const top = fab.y + fab.size + GAP;
    placement = { top, maxHeight: Math.max(160, bottomLimit - top) };
  } else {
    const bottom = area.height - fab.y + GAP;
    placement = {
      bottom,
      maxHeight: Math.max(160, area.height - bottom - topLimit),
    };
  }

  const cardBg = isDarkMode ? '#1C1D1F' : '#FFFFFF';
  const tileBg = isDarkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.045)';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View
        ref={fillRef}
        style={styles.fill}
        onLayout={onAreaLayout}
        collapsable={false}
      >
        <Pressable
          style={[StyleSheet.absoluteFill, styles.backdrop]}
          onPress={onClose}
          accessibilityLabel="Close menu"
        />

        {area.width > 0 && origin ? (
          <>
            <Animated.View
              style={[
                styles.card,
                {
                  width: cardWidth,
                  left,
                  top: placement.top,
                  bottom: placement.bottom,
                  maxHeight: placement.maxHeight,
                  backgroundColor: cardBg,
                  borderColor: colors.border.primary,
                  opacity: appear,
                  transform: [
                    {
                      scale: appear.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.9, 1],
                      }),
                    },
                  ],
                },
              ]}
            >
              <View style={styles.header}>
                <View style={[styles.headerDot, { backgroundColor: accentColor }]} />
                <View style={styles.headerText}>
                  <Text
                    numberOfLines={1}
                    style={[styles.title, { color: colors.text.primary }]}
                  >
                    {title}
                  </Text>
                  {subtitle ? (
                    <Text
                      numberOfLines={1}
                      style={[styles.subtitle, { color: colors.text.secondary }]}
                    >
                      {subtitle}
                    </Text>
                  ) : null}
                </View>
                <TouchableOpacity
                  onPress={onClose}
                  hitSlop={10}
                  accessibilityLabel="Close menu"
                  style={[styles.closeBtn, { backgroundColor: tileBg }]}
                >
                  <Icon name="close" size={18} color={colors.text.secondary} />
                </TouchableOpacity>
              </View>

              {search ? (
                <View
                  style={[
                    styles.searchRow,
                    { backgroundColor: tileBg, borderColor: colors.border.primary },
                  ]}
                >
                  <Icon name="search" size={20} color={colors.text.secondary} />
                  <VoiceTextInput
                    value={query}
                    onChangeText={setQuery}
                    placeholder={search.placeholder}
                    placeholderTextColor={colors.text.secondary}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType={search.keyboardType}
                    returnKeyType="go"
                    selectTextOnFocus
                    onSubmitEditing={submitSearch}
                    wrapperStyle={styles.searchWrapper}
                    style={[styles.searchInput, { color: colors.text.primary }]}
                  />
                  <TouchableOpacity
                    onPress={submitSearch}
                    disabled={!query.trim()}
                    accessibilityLabel="Go"
                    style={[
                      styles.goBtn,
                      { backgroundColor: accentColor, opacity: query.trim() ? 1 : 0.4 },
                    ]}
                  >
                    <Icon name="arrow-forward" size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ) : null}

              <ScrollView
                bounces={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.sections}
              >
                {sections
                  .filter(section => section.actions.length > 0)
                  .map((section, index) => (
                    <View key={section.title ?? `section-${index}`}>
                      {section.title ? (
                        <Text
                          style={[styles.sectionTitle, { color: colors.text.secondary }]}
                        >
                          {section.title}
                        </Text>
                      ) : null}
                      <View style={styles.grid}>
                        {section.actions.map(action => (
                          <TouchableOpacity
                            key={action.key}
                            onPress={() => runAction(action)}
                            disabled={action.disabled}
                            accessibilityRole="button"
                            accessibilityLabel={action.label}
                            style={[
                              styles.cell,
                              { opacity: action.disabled ? 0.35 : 1 },
                            ]}
                          >
                            <View style={[styles.iconTile, { backgroundColor: tileBg }]}>
                              <Icon
                                name={action.icon}
                                size={22}
                                color={action.tint ?? accentColor}
                              />
                            </View>
                            <Text
                              numberOfLines={2}
                              style={[styles.cellLabel, { color: colors.text.primary }]}
                            >
                              {action.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  ))}
              </ScrollView>
            </Animated.View>

            {/* The card moves to the top for the keyboard, over a high button. */}
            {anchor && !keyboardOpen ? (
              <TouchableOpacity
                onPress={onClose}
                accessibilityLabel="Close menu"
                activeOpacity={0.85}
                style={[
                  styles.fabMirror,
                  {
                    left: fab.x,
                    top: fab.y,
                    width: fab.size,
                    height: fab.size,
                    borderRadius: fab.size / 2,
                    borderColor: accentColor,
                  },
                ]}
              >
                <Image
                  source={LOGO}
                  style={{
                    width: fab.size - 8,
                    height: fab.size - 8,
                    borderRadius: (fab.size - 8) / 2,
                  }}
                  resizeMode="contain"
                />
                <View style={[styles.mirrorClose, { backgroundColor: accentColor }]}>
                  <Icon name="close" size={12} color="#FFFFFF" />
                </View>
              </TouchableOpacity>
            ) : null}
          </>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  backdrop: {
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  card: {
    position: 'absolute',
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
    paddingBottom: 6,
    overflow: 'hidden',
    elevation: 16,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  headerDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 10,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 1,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    marginBottom: 6,
    paddingLeft: 10,
    paddingRight: 4,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 44,
  },
  searchWrapper: {
    flex: 1,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 8,
    // Right padding comes from VoiceTextInput (room for its mic button).
    paddingLeft: 8,
  },
  goBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  sections: {
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 8,
    marginBottom: 4,
    marginLeft: 4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    // A share of the row, so the card's border never pushes the last one out.
    width: `${100 / COLUMNS}%`,
    alignItems: 'center',
    paddingVertical: 8,
  },
  iconTile: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 5,
  },
  cellLabel: {
    fontSize: 11.5,
    fontWeight: '500',
    textAlign: 'center',
    paddingHorizontal: 2,
  },
  fabMirror: {
    position: 'absolute',
    backgroundColor: '#FFFFFF',
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 12,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  mirrorClose: {
    position: 'absolute',
    right: -3,
    top: -3,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
});
