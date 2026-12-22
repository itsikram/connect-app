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
import {
  CAN_INSET_SHADOW,
  GLASS,
  GLASS_BLUR_INTENSITY,
  GLASS_PROMINENT_SHEEN,
  glassGradient,
  glassRimShadow,
  glassShadow,
  type GlassVariant,
} from '../../theme/glass';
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
  /** Draw the hairline outline on the blur / solid fallbacks. */
  bordered?: boolean;
  /** Draw the bright top edge (and faint bottom edge) on the fallbacks. */
  highlight?: boolean;
  /**
   * The whole Liquid Glass rim on the fallbacks: hairline outline, bright
   * top edge, faint bottom edge, inner glow and the top-to-bottom sheen.
   */
  rim?: boolean;
  /** Sheen colours (top, middle, bottom); false for none. Defaults with `rim`. */
  sheen?: readonly string[] | false;
  /** Soft drop shadow under the glass (box-shadow, or elevation on old Android). */
  shadow?: 'low' | 'high';
  /**
   * Brand-tinted ("prominent") glass: a white top sheen and a light top
   * edge, without the inner glow that would grey a coloured fill.
   */
  prominent?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

type Corners = Pick<
  ViewStyle,
  | 'borderRadius'
  | 'borderTopLeftRadius'
  | 'borderTopRightRadius'
  | 'borderBottomLeftRadius'
  | 'borderBottomRightRadius'
>;

function cornersOf(style: StyleProp<ViewStyle>): Corners {
  const flat = (StyleSheet.flatten(style) || {}) as ViewStyle;
  return {
    borderRadius: flat.borderRadius,
    borderTopLeftRadius: flat.borderTopLeftRadius,
    borderTopRightRadius: flat.borderTopRightRadius,
    borderBottomLeftRadius: flat.borderBottomLeftRadius,
    borderBottomRightRadius: flat.borderBottomRightRadius,
  };
}

/** Joins box-shadow lists: a view has a single boxShadow property. */
function joinShadows(...parts: Array<string | undefined | false | null>) {
  const list = parts.filter(Boolean) as string[];
  return list.length ? list.join(', ') : undefined;
}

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
      rim = false,
      sheen,
      shadow,
      prominent = false,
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
    const drop = shadow ? glassShadow(isDarkMode, shadow) : null;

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

    const outline = (rim || bordered) && !prominent;
    const edges = rim || highlight;
    const sheenStops =
      sheen === false
        ? null
        : sheen ?? (prominent ? GLASS_PROMINENT_SHEEN : rim ? palette.sheen : null);
    const rimShadow = !edges
      ? undefined
      : prominent
      ? CAN_INSET_SHADOW
        ? 'inset 0px 1px 0px 0px rgba(255, 255, 255, 0.35)'
        : undefined
      : glassRimShadow(isDarkMode);
    // Android 9 and older cannot draw the inset rim: a highlight line instead.
    const highlightLine =
      edges && !CAN_INSET_SHADOW ? (
        <GlassHighlight color={palette.highlight} style={style} />
      ) : null;
    const border = outline
      ? { borderWidth: StyleSheet.hairlineWidth, borderColor: palette.hairline }
      : null;
    const dropShadow = (drop as { boxShadow?: string } | null)?.boxShadow;

    if (mode === 'blur' && BlurView && variant !== 'listCell') {
      const corners = cornersOf(style);
      return (
        <View
          ref={ref}
          style={[
            styles.clip,
            drop,
            style,
          ]}
          {...rest}
        >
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
              corners,
              { backgroundColor: tintColor ?? palette.overlay[variant] },
              border,
              rimShadow ? ({ boxShadow: rimShadow } as ViewStyle) : null,
              sheenStops
                ? ({ backgroundImage: glassGradient(sheenStops) } as ViewStyle)
                : null,
            ]}
          />
          {highlightLine}
          {children}
        </View>
      );
    }

    // Solid: one view carries the fill, sheen, outline, rim and shadow.
    return (
      <View
        ref={ref}
        style={[
          { backgroundColor: fallbackColor ?? tintColor ?? palette.fallback[variant] },
          drop,
          border,
          sheenStops
            ? ({ backgroundImage: glassGradient(sheenStops) } as ViewStyle)
            : null,
          rimShadow || dropShadow
            ? ({ boxShadow: joinShadows(dropShadow, rimShadow) } as ViewStyle)
            : null,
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
 * The thin bright line along a glass surface's top edge, for Android
 * versions that cannot draw the inset rim. Inset by the corner radius so it
 * never pokes out of rounded corners.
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
