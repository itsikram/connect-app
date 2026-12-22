import React from 'react';
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  View,
  type ColorValue,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../contexts/ThemeContext';
import { GLASS, GLASS_BLUR_INTENSITY, type GlassVariant } from '../../theme/glass';
import { ANDROID_CAN_BLUR } from './GlassBlurTarget';

/**
 * A surface that renders as iOS 26 Liquid Glass where the system supports it,
 * as a system material blur on older iOS, and as a solid themed colour on
 * Android, web and when the user turned on "Reduce Transparency". A surface
 * given a `blurTarget` also blurs on Android 12+.
 *
 * The native modules are required lazily inside try/catch: expo-glass-effect
 * resolves its native view when the module is first evaluated, so a client
 * without it (an old dev client, a store build made before the module was
 * added) falls back instead of crashing.
 */

type GlassMode = 'liquid' | 'blur' | 'solid';

let resolvedMode: GlassMode | undefined;
let LiquidGlassView: React.ComponentType<any> | null = null;
let BlurView: React.ComponentType<any> | null = null;

export function getGlassMode(): GlassMode {
  if (resolvedMode) return resolvedMode;
  resolvedMode = 'solid';
  if (Platform.OS !== 'ios') return resolvedMode;

  try {
    const glass = require('expo-glass-effect');
    // isGlassEffectAPIAvailable guards the iOS 26 betas that crash on the API.
    if (glass.isGlassEffectAPIAvailable() && glass.isLiquidGlassAvailable()) {
      LiquidGlassView = glass.GlassView;
      resolvedMode = 'liquid';
      return resolvedMode;
    }
  } catch (_) {
    // Fall through to the blur fallback.
  }

  resolvedMode = loadBlurView() ? 'blur' : 'solid';
  return resolvedMode;
}

function loadBlurView() {
  if (!BlurView) {
    try {
      BlurView = require('expo-blur').BlurView;
    } catch (_) {
      // Stays solid.
    }
  }
  return BlurView;
}

// One shared "Reduce Transparency" subscription for every glass surface.
let reduceTransparency = false;
let reduceTransparencyLoaded = false;
const reduceTransparencyListeners = new Set<(value: boolean) => void>();

function subscribeReduceTransparency(listener: (value: boolean) => void) {
  reduceTransparencyListeners.add(listener);
  if (!reduceTransparencyLoaded && Platform.OS === 'ios') {
    reduceTransparencyLoaded = true;
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then(value => {
        reduceTransparency = value;
        reduceTransparencyListeners.forEach(fn => fn(value));
      })
      .catch(() => {});
    AccessibilityInfo.addEventListener('reduceTransparencyChanged', value => {
      reduceTransparency = value;
      reduceTransparencyListeners.forEach(fn => fn(value));
    });
  }
  return () => {
    reduceTransparencyListeners.delete(listener);
  };
}

export function useReduceTransparency(): boolean {
  const [value, setValue] = React.useState(reduceTransparency);
  React.useEffect(() => subscribeReduceTransparency(setValue), []);
  return value;
}

/**
 * Which look the current device gets: 'liquid', 'blur' or 'solid'. Say
 * whether the surface has a `blurTarget`, which is what Android needs to blur.
 */
export function useGlassMode(hasBlurTarget = false): GlassMode {
  const reduce = useReduceTransparency();
  const mode = getGlassMode();
  if (reduce) return 'solid';
  if (hasBlurTarget && ANDROID_CAN_BLUR && loadBlurView()) return 'blur';
  return mode;
}

export type GlassSurfaceProps = ViewProps & {
  variant?: GlassVariant;
  /** iOS 26: the glass reacts to touches (buttons, chips). */
  interactive?: boolean;
  /** iOS 26: 'clear' is more see-through, for media backgrounds. */
  glassStyle?: 'regular' | 'clear';
  /** Optional tint for the glass; also used as the solid fallback colour. */
  tintColor?: ColorValue;
  /** Overrides the solid fallback colour (Android, web, Reduce Transparency). */
  fallbackColor?: ColorValue;
  /**
   * Always the solid fallback colour, for text over a busy screen. iOS also
   * draws no glass at all on a surface that fades in from nothing.
   */
  solid?: boolean;
  /** Android 12+: the content to blur behind this surface (see useGlassBlurTarget). */
  blurTarget?: React.RefObject<React.ComponentRef<typeof View> | null>;
  /** Draw a hairline border on the blur / solid fallbacks. */
  bordered?: boolean;
  /** Draw the top specular highlight on the blur / solid fallbacks. */
  highlight?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

const GlassSurface = React.forwardRef<
  React.ComponentRef<typeof View>,
  GlassSurfaceProps
>(
  (
    {
      variant = 'bar',
      interactive = false,
      glassStyle = 'regular',
      tintColor,
      fallbackColor,
      solid = false,
      blurTarget,
      bordered = false,
      highlight = false,
      style,
      children,
      ...rest
    },
    ref,
  ) => {
    const { isDarkMode } = useTheme();
    const glassMode = useGlassMode(Boolean(blurTarget));
    const mode = solid ? 'solid' : glassMode;
    const palette = isDarkMode ? GLASS.dark : GLASS.light;

    // Repeated rows never get a real blur or glass view (too costly in lists).
    if (mode === 'liquid' && LiquidGlassView && variant !== 'listCell') {
      return (
        <LiquidGlassView
          ref={ref}
          glassEffectStyle={glassStyle}
          isInteractive={interactive}
          tintColor={tintColor}
          colorScheme={isDarkMode ? 'dark' : 'light'}
          style={style}
          {...rest}
        >
          {children}
        </LiquidGlassView>
      );
    }

    const border = bordered
      ? { borderWidth: StyleSheet.hairlineWidth, borderColor: palette.hairline }
      : null;

    const highlightLine = highlight ? (
      <GlassHighlight color={palette.highlight} style={style} />
    ) : null;

    if (mode === 'blur' && BlurView && variant !== 'listCell') {
      return (
        <View ref={ref} style={[styles.clip, border, style]} {...rest}>
          <BlurView
            pointerEvents="none"
            tint={palette.blurTint}
            intensity={GLASS_BLUR_INTENSITY[variant]}
            {...(blurTarget && ANDROID_CAN_BLUR
              ? { blurTarget, blurMethod: 'dimezisBlurViewSdk31Plus' }
              : null)}
            style={StyleSheet.absoluteFill}
          />
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: tintColor ?? palette.overlay[variant] },
            ]}
          />
          {highlightLine}
          {children}
        </View>
      );
    }

    return (
      <View
        ref={ref}
        style={[
          { backgroundColor: fallbackColor ?? tintColor ?? palette.fallback[variant] },
          border,
          style,
        ]}
        {...rest}
      >
        {highlightLine}
        {children}
      </View>
    );
  },
);

/**
 * The thin bright line along a glass surface's top edge. Inset by the corner
 * radius so it never pokes out of rounded corners.
 */
function GlassHighlight({
  color,
  style,
}: {
  color: string;
  style?: StyleProp<ViewStyle>;
}) {
  const flat = StyleSheet.flatten(style) || {};
  const radius =
    typeof flat.borderTopLeftRadius === 'number'
      ? flat.borderTopLeftRadius
      : typeof flat.borderRadius === 'number'
      ? flat.borderRadius
      : 0;
  // A 999 "pill" radius is clamped to something sensible for the inset.
  const inset = Math.min(radius, 28) * 0.7;
  return (
    <View
      pointerEvents="none"
      style={[
        styles.highlight,
        { backgroundColor: color, left: inset, right: inset },
      ]}
    />
  );
}

GlassSurface.displayName = 'GlassSurface';

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  highlight: {
    position: 'absolute',
    top: 0,
    height: StyleSheet.hairlineWidth,
  },
});

export default GlassSurface;
