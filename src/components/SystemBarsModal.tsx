import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  DeviceEventEmitter,
  Keyboard,
  LayoutChangeEvent,
  Modal as RNModal,
  ModalProps,
  Platform,
  View,
} from 'react-native';
import {
  EdgeInsets,
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { ThemeContext } from '../contexts/ThemeContext';
import { APP_LINK_OPENS } from '../lib/appLinkSignals';

/**
 * Android system bar handling.
 *
 * The app's layouts were built for Android drawing below the status bar and
 * above the navigation bar (safe-area insets of 0). The app runs edge-to-edge
 * on every Android version (edgeToEdgeEnabled in android/gradle.properties),
 * so the app shell and every modal reserve the real bar insets themselves on
 * Android and hand their children zero insets for those edges. That gives
 * every Android device the same layout; iOS is untouched.
 */

const RealInsetsContext = createContext<EdgeInsets | null>(null);

/** Records the window's real insets before any subtree zeroes them. */
export function RealSafeAreaInsetsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <RealInsetsContext.Provider value={insets}>
      {children}
    </RealInsetsContext.Provider>
  );
}

/** The window's real safe-area insets, even inside a padded subtree. */
export function useRealSafeAreaInsets(): EdgeInsets {
  const real = useContext(RealInsetsContext);
  const nearest = useSafeAreaInsets();
  return real || nearest;
}

type Edge = 'top' | 'right' | 'bottom' | 'left';

/**
 * Tells descendants that the given edges are already padded, so hooks such
 * as useSafeAreaInsets() report 0 for them instead of padding twice.
 */
export function PaddedEdgesInsetsProvider({
  edges,
  children,
}: {
  edges: readonly Edge[];
  children: React.ReactNode;
}) {
  const insets = useRealSafeAreaInsets();
  const value = {
    top: edges.includes('top') ? 0 : insets.top,
    right: edges.includes('right') ? 0 : insets.right,
    bottom: edges.includes('bottom') ? 0 : insets.bottom,
    left: edges.includes('left') ? 0 : insets.left,
  };
  return (
    <SafeAreaInsetsContext.Provider value={value}>
      {children}
    </SafeAreaInsetsContext.Provider>
  );
}

/**
 * Android keyboard height as React Native reports it (the part above the
 * navigation bar). Always 0 on iOS, where KeyboardAvoidingView handles it.
 */
export function useAndroidKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    // RN re-emits keyboardDidShow whenever the IME height changes.
    const show = Keyboard.addListener('keyboardDidShow', e =>
      setHeight(Math.max(0, e.endCoordinates?.height ?? 0)),
    );
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/**
 * Edge-to-edge makes Android ignore adjustResize: the window keeps its full
 * height and the keyboard draws over the bottom of the app. This puts the
 * resize back. Attach onLayout to a full-window container and reserve
 * `bottomSpace` at its bottom (padding or a spacer): it is `restingBottom`
 * while the keyboard is closed and the whole keyboard area while it is open.
 * If a device does still shrink the window, only the uncovered rest is added.
 */
export function useAndroidKeyboardSpace(restingBottom: number) {
  const keyboardHeight = useAndroidKeyboardHeight();
  const insets = useRealSafeAreaInsets();
  const [restHeight, setRestHeight] = useState(0);
  const [height, setLayoutHeight] = useState(0);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    setLayoutHeight(h);
    // The app is portrait-locked: the tallest layout is the keyboard-free one.
    setRestHeight(prev => Math.max(prev, h));
  }, []);

  let bottomSpace = restingBottom;
  if (keyboardHeight > 0) {
    const shrink =
      restHeight > 0 && height > 0 ? Math.max(0, restHeight - height) : 0;
    const keyboardArea = keyboardHeight + insets.bottom - shrink;
    bottomSpace = Math.max(restingBottom, keyboardArea);
  }
  return { bottomSpace, keyboardOpen: keyboardHeight > 0, onLayout };
}

// How many of these modals are showing; lets an in-app alert fall back to
// the system one on iOS, which cannot present a second modal over another.
let visibleModals = 0;
export const isAppModalVisible = () => visibleModals > 0;

/**
 * Drop-in replacement for React Native's Modal that keeps content clear of
 * the Android status and navigation bars (statusBarTranslucent /
 * navigationBarTranslucent still opt a modal into drawing under them).
 */
export default function Modal({
  children,
  onAppLink,
  ...props
}: ModalProps & {
  /**
   * A link to our website is about to open its page (lib/appLinks.ts), which
   * would stay hidden under this modal: close it. Leave this out where closing
   * loses something, such as a half-written post or a call.
   */
  onAppLink?: () => void;
}) {
  const insets = useRealSafeAreaInsets();
  const theme = useContext(ThemeContext);

  const edges: Edge[] = ['left', 'right'];
  if (!props.statusBarTranslucent) edges.push('top');
  if (!props.navigationBarTranslucent) edges.push('bottom');
  const padded = (edge: Edge) =>
    edges.includes(edge) ? insets[edge] : 0;
  // Keep modal inputs (comment boxes, edit sheets, search) above the keyboard.
  const keyboard = useAndroidKeyboardSpace(padded('bottom'));
  const shown = props.visible !== false;
  useEffect(() => {
    if (!shown) return undefined;
    visibleModals += 1;
    return () => {
      visibleModals -= 1;
    };
  }, [shown]);
  const onAppLinkRef = useRef(onAppLink);
  onAppLinkRef.current = onAppLink;
  useEffect(() => {
    if (!shown) return undefined;
    const links = DeviceEventEmitter.addListener(APP_LINK_OPENS, () => onAppLinkRef.current?.());
    return () => links.remove();
  }, [shown]);

  if (Platform.OS !== 'android') {
    return <RNModal {...props}>{children}</RNModal>;
  }

  return (
    <RNModal {...props}>
      <View
        onLayout={keyboard.onLayout}
        style={{
          flex: 1,
          paddingTop: padded('top'),
          paddingBottom: keyboard.bottomSpace,
          paddingLeft: padded('left'),
          paddingRight: padded('right'),
          // Full-screen modals: fill the bar strips with the app background
          // instead of the window's default white.
          backgroundColor: props.transparent
            ? 'transparent'
            : theme?.colors?.background?.primary,
        }}
      >
        <PaddedEdgesInsetsProvider edges={edges}>
          {children}
        </PaddedEdgesInsetsProvider>
      </View>
    </RNModal>
  );
}
