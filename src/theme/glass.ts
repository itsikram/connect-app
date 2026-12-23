import { Platform, StyleSheet, type ViewStyle } from 'react-native';

/**
 * iOS 26 "Liquid Glass" tokens, shared with the website
 * (web/src/assets/css/liquid-glass.css, `--lg-*`). The numbers come from
 * E:/Connect/liquid-glass/DESIGN.md; keep the two in step.
 *
 * On iOS 26+ the system draws the glass (expo-glass-effect); these colours
 * only tint it. Older iOS (and Android 12+ over a blur target) gets a system
 * material blur with the `overlay` wash on top. Everything else (Android
 * without a blur target, web, "Reduce Transparency") gets the solid
 * `fallback` colours, which still carry the same rim, sheen and shadow so
 * they read as the same design.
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

type Sheen = [string, string, string];

type GlassPalette = {
  /** Solid colour used when no blur is available. */
  fallback: Record<GlassVariant, string>;
  /** Wash layered over a material blur, per variant. */
  overlay: Record<GlassVariant, string>;
  /** expo-blur tint for the blur fallback. */
  blurTint:
    | 'systemChromeMaterialDark'
    | 'systemChromeMaterialLight'
    | 'systemThinMaterialDark'
    | 'systemThinMaterialLight';
  /** Glass fills from the spec (translucent; for blurred / web surfaces). */
  fill: { regular: string; strong: string; clear: string; lite: string };
  /** Hairline outline around glass (the spec's "rim, outline"). */
  hairline: string;
  /** Bright top edge of the rim (1 px specular highlight). */
  highlight: string;
  /** Faint bottom edge of the rim. */
  rimBottom: string;
  /** Soft inner glow along the whole rim. */
  innerGlow: string;
  /** Top-to-bottom light over solid / blurred glass (never over real glass). */
  sheen: Sheen;
  /** Selected-tab "lens" and pressed header buttons. */
  activeLens: string;
  /** Pressed-state wash laid over a surface while it is held. */
  pressedWash: string;
  /** Shadow colour for the soft, wide glass shadow (iOS shadow props). */
  shadow: string;
  /** The spec's CSS box-shadow for raised glass (tab bar, sheets, alerts). */
  boxShadowHigh: string;
  /** A lighter box-shadow for controls and content cards. */
  boxShadowLow: string;
  /** Dimmed scrim behind sheets and modals. */
  scrim: string;
  /** Text-field / segmented-track fill. */
  field: string;
  /** Switch track when off. */
  switchOff: string;
  /** Sheet grabber. */
  grabber: string;
  /** Destructive red that keeps its meaning on glass. */
  destructive: string;
  /** Muted secondary text on glass. */
  muted: string;
  /** Tint for floating bars over photos, strong enough to keep icons legible. */
  barTint: string;
  /** The same on Android, whose blur already comes with a strong tint. */
  barTintAndroid: string;
  /** Opaque floating bar (Android elevation shows through translucent fills). */
  barSolid: string;
  /** Top-to-bottom light on a floating bar where the system draws no glass. */
  barSheen: Sheen;
  /** The sheen over blurred glass, light enough to keep it see-through. */
  barSheenGlass: Sheen;
};

const isAndroid = Platform.OS === 'android';

export const GLASS: Record<'dark' | 'light', GlassPalette> = {
  dark: {
    fallback: {
      bar: '#182124',
      chip: '#1d272b',
      sheet: '#1a2427',
      card: '#182124',
      input: 'rgba(255, 255, 255, 0.08)',
      button: '#1d272b',
      toast: '#1d272b',
      fab: '#1d272b',
      // Content cards never blur: the lite tint + rim only. Opaque on
      // Android, where shadows show through a translucent fill.
      listCell: isAndroid ? '#141c1f' : 'rgba(26, 36, 40, 0.66)',
    },
    overlay: {
      bar: 'rgba(28, 38, 42, 0.46)',
      chip: 'rgba(28, 38, 42, 0.46)',
      sheet: 'rgba(24, 33, 37, 0.72)',
      card: 'rgba(28, 38, 42, 0.46)',
      input: 'rgba(255, 255, 255, 0.08)',
      button: 'rgba(28, 38, 42, 0.46)',
      toast: 'rgba(24, 33, 37, 0.72)',
      fab: 'rgba(28, 38, 42, 0.46)',
      listCell: 'rgba(26, 36, 40, 0.66)',
    },
    blurTint: 'systemChromeMaterialDark',
    fill: {
      regular: 'rgba(28, 38, 42, 0.46)',
      strong: 'rgba(24, 33, 37, 0.72)',
      clear: 'rgba(255, 255, 255, 0.10)',
      lite: 'rgba(26, 36, 40, 0.66)',
    },
    hairline: 'rgba(255, 255, 255, 0.12)',
    highlight: 'rgba(255, 255, 255, 0.30)',
    rimBottom: 'rgba(255, 255, 255, 0.07)',
    innerGlow: 'rgba(255, 255, 255, 0.035)',
    sheen: ['rgba(255, 255, 255, 0.075)', 'rgba(255, 255, 255, 0.015)', 'rgba(255, 255, 255, 0.035)'],
    activeLens: 'rgba(255, 255, 255, 0.12)',
    pressedWash: 'rgba(255, 255, 255, 0.08)',
    shadow: '#000000',
    boxShadowHigh: '0px 12px 32px -10px rgba(0, 0, 0, 0.55), 0px 2px 8px 0px rgba(0, 0, 0, 0.22)',
    boxShadowLow: '0px 6px 18px -8px rgba(0, 0, 0, 0.5), 0px 1px 4px 0px rgba(0, 0, 0, 0.18)',
    scrim: 'rgba(0, 0, 0, 0.45)',
    field: 'rgba(255, 255, 255, 0.08)',
    switchOff: 'rgba(120, 120, 128, 0.36)',
    grabber: 'rgba(255, 255, 255, 0.3)',
    destructive: '#ff453a',
    muted: 'rgba(235, 245, 248, 0.62)',
    barTint: 'rgba(12, 17, 19, 0.62)',
    barTintAndroid: 'rgba(12, 17, 19, 0.3)',
    barSolid: '#182124',
    barSheen: ['rgba(255, 255, 255, 0.075)', 'rgba(255, 255, 255, 0.015)', 'rgba(255, 255, 255, 0.035)'],
    barSheenGlass: ['rgba(255, 255, 255, 0.12)', 'rgba(255, 255, 255, 0)', 'rgba(255, 255, 255, 0.05)'],
  },
  light: {
    fallback: {
      bar: '#ffffff',
      chip: '#ffffff',
      sheet: '#ffffff',
      card: '#ffffff',
      input: 'rgba(15, 23, 42, 0.05)',
      button: '#ffffff',
      toast: '#ffffff',
      fab: '#ffffff',
      listCell: isAndroid ? '#ffffff' : 'rgba(255, 255, 255, 0.70)',
    },
    overlay: {
      bar: 'rgba(255, 255, 255, 0.52)',
      chip: 'rgba(255, 255, 255, 0.52)',
      sheet: 'rgba(255, 255, 255, 0.74)',
      card: 'rgba(255, 255, 255, 0.52)',
      input: 'rgba(15, 23, 42, 0.05)',
      button: 'rgba(255, 255, 255, 0.52)',
      toast: 'rgba(255, 255, 255, 0.74)',
      fab: 'rgba(255, 255, 255, 0.52)',
      listCell: 'rgba(255, 255, 255, 0.70)',
    },
    blurTint: 'systemChromeMaterialLight',
    fill: {
      regular: 'rgba(255, 255, 255, 0.52)',
      strong: 'rgba(255, 255, 255, 0.74)',
      clear: 'rgba(255, 255, 255, 0.22)',
      lite: 'rgba(255, 255, 255, 0.70)',
    },
    hairline: 'rgba(15, 23, 42, 0.07)',
    highlight: 'rgba(255, 255, 255, 0.95)',
    rimBottom: 'rgba(255, 255, 255, 0.45)',
    innerGlow: 'rgba(255, 255, 255, 0.45)',
    // White glass on a white page needs a faint cool shade towards the
    // bottom to read as a raised, curved piece of glass.
    sheen: ['rgba(255, 255, 255, 0)', 'rgba(244, 248, 250, 0.35)', 'rgba(232, 239, 243, 0.55)'],
    activeLens: 'rgba(0, 0, 0, 0.06)',
    pressedWash: 'rgba(0, 0, 0, 0.05)',
    shadow: '#101828',
    boxShadowHigh: '0px 12px 32px -12px rgba(16, 24, 40, 0.18), 0px 2px 8px 0px rgba(16, 24, 40, 0.06)',
    boxShadowLow: '0px 6px 18px -10px rgba(16, 24, 40, 0.16), 0px 1px 3px 0px rgba(16, 24, 40, 0.05)',
    scrim: 'rgba(15, 20, 30, 0.25)',
    field: 'rgba(15, 23, 42, 0.05)',
    switchOff: 'rgba(120, 120, 128, 0.36)',
    grabber: 'rgba(0, 0, 0, 0.18)',
    destructive: '#e5372c',
    muted: 'rgba(15, 23, 42, 0.56)',
    barTint: 'rgba(255, 255, 255, 0.66)',
    barTintAndroid: 'rgba(255, 255, 255, 0.12)',
    barSolid: '#FFFFFF',
    barSheen: ['rgba(255, 255, 255, 0)', 'rgba(244, 248, 250, 0.35)', 'rgba(232, 239, 243, 0.55)'],
    barSheenGlass: ['rgba(255, 255, 255, 0.6)', 'rgba(255, 255, 255, 0)', 'rgba(255, 255, 255, 0.25)'],
  },
};

/** Blur strength (1-100) for the blur fallback, per variant. */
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

/** Concentric corners, capsules everywhere (DESIGN.md §3). */
export const GLASS_RADIUS = {
  pill: 999,
  chip: 999,
  /** Buttons are capsules. */
  button: 999,
  /** Single-line text fields are capsules. */
  input: 999,
  /** Multi-line text areas. */
  textArea: 20,
  /** Content cards, feed posts, list groups. */
  card: 26,
  /** The Home feed: composer, question card and posts, all the same. */
  feedCard: 20,
  listCell: 26,
  /** Images and tiles inside a card (outer radius minus padding). */
  inner: 16,
  /** Menus, popovers, dropdowns and their item highlight. */
  menu: 22,
  menuItem: 14,
  toast: 999,
  alert: 32,
  sheet: 34,
  /** Settings icon tiles. */
  tile: 8,
} as const;

/** Sizes shared by the chrome (DESIGN.md §3). */
export const GLASS_SIZE = {
  iconButton: 44,
  bar: 48,
  tabBar: 64,
  tabBarSide: 12,
  tabBarBottom: 8,
  row: 52,
  tile: 30,
  sheetInset: 8,
  button: { small: 36, regular: 44, large: 52 },
} as const;

/** Pressed-state feedback shared by every glass control. */
export const GLASS_PRESS = {
  scale: 0.96,
  opacity: 0.9,
  spring: { speed: 40, bounciness: 6 },
} as const;

/** Spring for the tab lens, segmented thumb and switch thumb. */
export const GLASS_SPRING = { speed: 18, bounciness: 8 } as const;

/** Brand gradient for settings icon tiles. */
export const GLASS_TILE_GRADIENT: [string, string] = ['#12c8ea', '#0790b0'];

/** White top sheen on prominent (brand-tinted) glass. */
export const GLASS_PROMINENT_SHEEN: Sheen = [
  'rgba(255, 255, 255, 0.28)',
  'rgba(255, 255, 255, 0)',
  'rgba(255, 255, 255, 0)',
];

export const glassPalette = (isDarkMode: boolean): GlassPalette =>
  isDarkMode ? GLASS.dark : GLASS.light;

/**
 * Android draws CSS box-shadows from 9 (API 28) and inset ones from 10
 * (API 29); older versions keep a small elevation and the highlight line.
 */
const androidApi = isAndroid ? Number(Platform.Version) || 0 : 0;
export const CAN_BOX_SHADOW = !isAndroid || androidApi >= 28;
export const CAN_INSET_SHADOW = !isAndroid || androidApi >= 29;

/**
 * Soft, wide glass shadow: the spec's two-layer CSS shadow where the
 * platform draws box-shadows (iOS, web, Android 9+), which also works on
 * translucent glass; a low elevation on older Android (large elevations
 * draw a hard, dark edge and need an opaque background).
 */
export function glassShadow(
  isDarkMode: boolean,
  level: 'low' | 'high' = 'low',
): ViewStyle {
  const palette = glassPalette(isDarkMode);
  if (CAN_BOX_SHADOW) {
    return {
      boxShadow: level === 'high' ? palette.boxShadowHigh : palette.boxShadowLow,
    } as ViewStyle;
  }
  return { elevation: level === 'high' ? 6 : 2, shadowColor: GLASS.dark.shadow };
}

/**
 * Android elevation for a glass surface on versions without box-shadows.
 * Elevation only draws on a view with a background, so put this on the
 * surface itself. Empty where glassShadow already draws the shadow.
 */
export function glassElevation(level: 'low' | 'high' = 'low'): ViewStyle {
  return isAndroid && !CAN_BOX_SHADOW ? { elevation: level === 'high' ? 6 : 2 } : {};
}

/**
 * The glass rim as box-shadows: bright top edge, faint bottom edge and a
 * soft inner glow (web: the same inset shadows). Empty where the platform
 * cannot draw inset shadows; GlassSurface then draws a highlight line.
 * `glow: false` leaves out the blurred inner glow (cheaper, for list rows).
 */
export function glassRimShadow(
  isDarkMode: boolean,
  { glow = true }: { glow?: boolean } = {},
): string | undefined {
  if (!CAN_INSET_SHADOW) return undefined;
  const p = glassPalette(isDarkMode);
  const edges = `inset 0px 1px 0px 0px ${p.highlight}, inset 0px -1px 0px 0px ${p.rimBottom}`;
  return glow ? `${edges}, inset 0px 0px 20px 0px ${p.innerGlow}` : edges;
}

/**
 * Tinted, no-blur "glass-lite" for repeated content (posts, list groups):
 * the lite fill, hairline outline and the two rim edges. No blurred inner
 * glow on any platform: on iPhone every box-shadow is its own masked layer
 * (React Native's RCTBoxShadow), drawn again for each card on each scroll
 * frame, and the glow was the largest of them.
 */
export function glassLite(
  isDarkMode: boolean,
  radius: number = GLASS_RADIUS.card,
): ViewStyle {
  const palette = glassPalette(isDarkMode);
  const rim = glassRimShadow(isDarkMode, { glow: false });
  return {
    backgroundColor: palette.fallback.listCell,
    borderRadius: radius,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.hairline,
    ...(rim ? ({ boxShadow: rim } as ViewStyle) : null),
  };
}

/**
 * glassLite plus a soft shadow. iOS and web join the drop shadow to the rim
 * (a view has one boxShadow); Android uses a low elevation on the opaque
 * lite fill, which is cheaper than a blurred box-shadow in long lists.
 * Repeated cards get only the wide, soft layer of the two-layer shadow:
 * one masked layer less per card on iPhone, and the tight 1 px layer is
 * hidden by the hairline outline anyway.
 */
export function glassLiteRaised(
  isDarkMode: boolean,
  radius: number = GLASS_RADIUS.card,
): ViewStyle {
  const lite = glassLite(isDarkMode, radius);
  if (isAndroid) return { ...lite, elevation: 2, shadowColor: GLASS.dark.shadow };
  const palette = glassPalette(isDarkMode);
  const rim = (lite as { boxShadow?: string }).boxShadow;
  // The first layer ends at its colour's closing bracket.
  const drop = palette.boxShadowLow.slice(0, palette.boxShadowLow.indexOf(')') + 1);
  return {
    ...lite,
    boxShadow: rim ? `${drop}, ${rim}` : drop,
  } as ViewStyle;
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

/** CSS linear-gradient string for RN's `backgroundImage` style (RN 0.80+). */
export function glassGradient(stops: readonly string[], angle = '180deg'): string {
  const n = stops.length - 1;
  return `linear-gradient(${angle}, ${stops
    .map((c, i) => `${c} ${Math.round((i / Math.max(n, 1)) * 100)}%`)
    .join(', ')})`;
}
