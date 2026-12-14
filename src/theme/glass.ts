import { Platform, StyleSheet, type ViewStyle } from 'react-native';

/**
 * iOS "Liquid Glass" tokens.
 *
 * On iOS 26+ the system draws the glass (expo-glass-effect); these colours
 * only tint it. Older iOS gets a system material blur (expo-blur) with the
 * `overlay` layered on top, and Android / web / "Reduce Transparency" get the
 * solid `fallback` colours, which match the bars the app used before.
 *
 * Every variant also carries the same shape language on every platform:
 * radius (GLASS_RADIUS), hairline, top specular highlight and soft shadow
 * (glassShadow), so Android reads as the same design without blur.
 */
export type GlassVariant =
  | 'bar'
  | 'chip'
  | 'sheet'
  | 'card'
  | 'input'
  | 'button'
  | 'toast'
  | 'fab'
  | 'listCell';

type GlassPalette = {
  /** Solid colour used when no blur is available. */
  fallback: Record<GlassVariant, string>;
  /** Wash layered over the iOS < 26 material blur, per variant. */
  overlay: Record<GlassVariant, string>;
  /** expo-blur tint for iOS < 26. */
  blurTint:
    | 'systemChromeMaterialDark'
    | 'systemChromeMaterialLight'
    | 'systemThinMaterialDark'
    | 'systemThinMaterialLight';
  /** Hairline drawn around blurred / solid surfaces (glass draws its own). */
  hairline: string;
  /** Top specular highlight line on blurred / solid surfaces. */
  highlight: string;
  /** Selected-tab "lens" behind the active icon. */
  activeLens: string;
  /** Pressed-state wash laid over a surface while it is held. */
  pressedWash: string;
  /** Shadow colour for the soft, wide glass shadow. */
  shadow: string;
  /** Dimmed scrim behind sheets and modals. */
  scrim: string;
  /** Tint for floating bars over photos, strong enough to keep icons legible. */
  barTint: string;
  /** The same on Android, whose blur already comes with a strong tint. */
  barTintAndroid: string;
  /** Opaque floating bar (Android elevation shows through translucent fills). */
  barSolid: string;
  /** Top-to-bottom light on a floating bar where the system draws no glass. */
  barSheen: [string, string, string];
  /** The sheen over real glass, light enough to keep it see-through. */
  barSheenGlass: [string, string, string];
};

export const GLASS: Record<'dark' | 'light', GlassPalette> = {
  dark: {
    fallback: {
      bar: 'rgba(16, 21, 23, 0.94)',
      chip: 'rgba(37, 50, 55, 0.96)',
      sheet: 'rgba(24, 32, 35, 0.98)',
      card: 'rgba(25, 34, 37, 0.96)',
      input: 'rgba(37, 50, 55, 0.92)',
      button: 'rgba(40, 54, 60, 0.94)',
      toast: 'rgba(29, 39, 43, 0.97)',
      fab: 'rgba(34, 46, 50, 0.96)',
      // Repeated list rows never blur: a light tint + hairline only.
      // Opaque on Android, where elevation shadows show through a
      // translucent fill.
      listCell: Platform.OS === 'android' ? 'rgb(25, 34, 37)' : 'rgba(25, 34, 37, 0.92)',
    },
    overlay: {
      bar: 'rgba(10, 14, 16, 0.38)',
      chip: 'rgba(34, 46, 50, 0.35)',
      sheet: 'rgba(15, 21, 23, 0.55)',
      card: 'rgba(20, 27, 30, 0.45)',
      input: 'rgba(34, 46, 50, 0.40)',
      button: 'rgba(40, 54, 60, 0.35)',
      toast: 'rgba(20, 28, 31, 0.55)',
      fab: 'rgba(34, 46, 50, 0.35)',
      listCell: 'rgba(25, 34, 37, 0.92)',
    },
    blurTint: 'systemChromeMaterialDark',
    hairline: 'rgba(255, 255, 255, 0.12)',
    highlight: 'rgba(255, 255, 255, 0.18)',
    activeLens: 'rgba(18, 200, 234, 0.16)',
    pressedWash: 'rgba(255, 255, 255, 0.06)',
    shadow: '#000000',
    scrim: 'rgba(0, 0, 0, 0.55)',
    barTint: 'rgba(12, 17, 19, 0.62)',
    barTintAndroid: 'rgba(12, 17, 19, 0.3)',
    barSolid: '#131a1c',
    barSheen: ['rgba(255, 255, 255, 0.10)', 'rgba(255, 255, 255, 0.02)', 'rgba(255, 255, 255, 0.05)'],
    barSheenGlass: ['rgba(255, 255, 255, 0.14)', 'rgba(255, 255, 255, 0)', 'rgba(255, 255, 255, 0.06)'],
  },
  light: {
    fallback: {
      bar: 'rgba(255, 255, 255, 0.96)',
      chip: 'rgba(240, 245, 247, 0.98)',
      sheet: 'rgba(255, 255, 255, 0.98)',
      card: 'rgba(255, 255, 255, 0.97)',
      input: 'rgba(240, 245, 247, 0.97)',
      button: 'rgba(255, 255, 255, 0.97)',
      toast: 'rgba(255, 255, 255, 0.98)',
      fab: 'rgba(255, 255, 255, 0.97)',
      listCell: Platform.OS === 'android' ? 'rgb(255, 255, 255)' : 'rgba(255, 255, 255, 0.94)',
    },
    overlay: {
      bar: 'rgba(255, 255, 255, 0.45)',
      chip: 'rgba(255, 255, 255, 0.40)',
      sheet: 'rgba(255, 255, 255, 0.62)',
      card: 'rgba(255, 255, 255, 0.50)',
      input: 'rgba(255, 255, 255, 0.55)',
      button: 'rgba(255, 255, 255, 0.50)',
      toast: 'rgba(255, 255, 255, 0.65)',
      fab: 'rgba(255, 255, 255, 0.50)',
      listCell: 'rgba(255, 255, 255, 0.94)',
    },
    blurTint: 'systemChromeMaterialLight',
    hairline: 'rgba(0, 0, 0, 0.08)',
    highlight: 'rgba(255, 255, 255, 0.70)',
    activeLens: 'rgba(5, 122, 151, 0.12)',
    pressedWash: 'rgba(0, 0, 0, 0.04)',
    shadow: '#1B2433',
    scrim: 'rgba(15, 18, 24, 0.35)',
    barTint: 'rgba(255, 255, 255, 0.66)',
    barTintAndroid: 'rgba(255, 255, 255, 0.12)',
    barSolid: '#FFFFFF',
    barSheen: ['rgba(255, 255, 255, 0.9)', 'rgba(228, 236, 246, 0.45)', 'rgba(255, 255, 255, 0.6)'],
    barSheenGlass: ['rgba(255, 255, 255, 0.6)', 'rgba(255, 255, 255, 0)', 'rgba(255, 255, 255, 0.25)'],
  },
};

/** Blur strength (1-100) for the iOS < 26 fallback, per variant. */
export const GLASS_BLUR_INTENSITY: Record<GlassVariant, number> = {
  bar: 80,
  chip: 60,
  sheet: 90,
  card: 70,
  input: 60,
  button: 60,
  toast: 85,
  fab: 70,
  listCell: 0,
};

/** Corner radii: pills/chips fully rounded, cards ~20, sheets ~28. */
export const GLASS_RADIUS = {
  pill: 999,
  chip: 999,
  button: 14,
  input: 14,
  listCell: 16,
  card: 20,
  toast: 18,
  sheet: 28,
} as const;

/** Pressed-state feedback shared by every glass control. */
export const GLASS_PRESS = {
  scale: 0.97,
  opacity: 0.9,
  spring: { speed: 40, bounciness: 6 },
} as const;

export const glassPalette = (isDarkMode: boolean): GlassPalette =>
  isDarkMode ? GLASS.dark : GLASS.light;

/**
 * Soft, wide glass shadow. iOS uses a real shadow; Android uses a low
 * elevation (large elevations draw a hard, dark edge), which only shows on
 * a view that has a background colour (see glassElevation).
 */
export function glassShadow(
  isDarkMode: boolean,
  level: 'low' | 'high' = 'low',
): ViewStyle {
  const high = level === 'high';
  if (Platform.OS === 'android') {
    return { elevation: high ? 6 : 2, shadowColor: GLASS.dark.shadow };
  }
  return {
    shadowColor: glassPalette(isDarkMode).shadow,
    shadowOffset: { width: 0, height: high ? 12 : 8 },
    shadowOpacity: isDarkMode ? (high ? 0.35 : 0.25) : high ? 0.14 : 0.08,
    shadowRadius: high ? 32 : 24,
  };
}

/**
 * Android elevation for a glass surface. Android only draws elevation on a
 * view with a background, so put this on the surface itself, while the iOS
 * shadow (glassShadow) goes on an unclipped wrapper around blurred glass.
 */
export function glassElevation(level: 'low' | 'high' = 'low'): ViewStyle {
  return Platform.OS === 'android' ? { elevation: level === 'high' ? 6 : 2 } : {};
}

/** Tinted, no-blur look for repeated rows (feed posts, list items). */
export function glassLite(
  isDarkMode: boolean,
  radius: number = GLASS_RADIUS.listCell,
): ViewStyle {
  const palette = glassPalette(isDarkMode);
  return {
    backgroundColor: palette.fallback.listCell,
    borderRadius: radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.hairline,
  };
}

/** `#RRGGBB` (or `#RGB`) to `rgba()` with the given alpha; other input is returned as is. */
const alphaCache = new Map<string, string>();

export function withAlpha(color: string, alpha: number): string {
  if (typeof color !== 'string') return color;
  const key = `${color}|${alpha}`;
  const cached = alphaCache.get(key);
  if (cached) return cached;
  const result = toRgba(color, alpha);
  if (alphaCache.size < 512) alphaCache.set(key, result);
  return result;
}

function toRgba(color: string, alpha: number): string {
  const hex = color.trim().replace('#', '');
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map(c => c + c)
          .join('')
      : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return color;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * Wash laid over a screen's own background colour so glass has something
 * to refract: clear at the top (no seam under the status bar), a faint
 * accent glow in the middle, the secondary colour near the bottom.
 */
export function glassBackdrop(
  accent: string,
  secondary: string,
  isDarkMode: boolean,
): [string, string, string] {
  return [
    withAlpha(accent, 0),
    withAlpha(accent, isDarkMode ? 0.07 : 0.05),
    withAlpha(secondary, isDarkMode ? 0.06 : 0.04),
  ];
}

/**
 * A theme surface colour as glass: slightly see-through on iOS (over the
 * screen's backdrop wash), unchanged on Android and web, where nothing is
 * blurred behind it. Keeps every theme's own surface colours.
 */
export function glassFill(color: string, alpha: number = 0.9): string {
  return Platform.OS === 'ios' ? withAlpha(color, alpha) : color;
}

/** Glass hairline derived from a theme's text colour (any theme). */
export function glassHairline(themeColors: { text: { primary: string } }): string {
  return withAlpha(themeColors.text.primary, 0.1);
}
