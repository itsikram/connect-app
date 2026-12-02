/**
 * iOS "Liquid Glass" tokens.
 *
 * On iOS 26+ the system draws the glass (expo-glass-effect); these colours
 * only tint it. Older iOS gets a system material blur (expo-blur) with the
 * `overlay` layered on top, and Android / web / "Reduce Transparency" get the
 * solid `fallback` colours, which match the bars the app used before.
 */
export type GlassVariant = 'bar' | 'chip' | 'sheet' | 'card';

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
  /** Selected-tab "lens" behind the active icon. */
  activeLens: string;
};

export const GLASS: Record<'dark' | 'light', GlassPalette> = {
  dark: {
    fallback: {
      bar: 'rgba(18, 19, 21, 0.94)',
      chip: 'rgba(44, 45, 48, 0.96)',
      sheet: 'rgba(28, 29, 31, 0.98)',
      card: 'rgba(30, 31, 32, 0.96)',
    },
    overlay: {
      bar: 'rgba(12, 12, 14, 0.38)',
      chip: 'rgba(40, 41, 44, 0.35)',
      sheet: 'rgba(18, 18, 20, 0.55)',
      card: 'rgba(24, 25, 26, 0.45)',
    },
    blurTint: 'systemChromeMaterialDark',
    hairline: 'rgba(255, 255, 255, 0.10)',
    activeLens: 'rgba(0, 212, 255, 0.16)',
  },
  light: {
    fallback: {
      bar: 'rgba(255, 255, 255, 0.96)',
      chip: 'rgba(242, 243, 245, 0.98)',
      sheet: 'rgba(255, 255, 255, 0.98)',
      card: 'rgba(255, 255, 255, 0.97)',
    },
    overlay: {
      bar: 'rgba(255, 255, 255, 0.45)',
      chip: 'rgba(255, 255, 255, 0.40)',
      sheet: 'rgba(255, 255, 255, 0.62)',
      card: 'rgba(255, 255, 255, 0.50)',
    },
    blurTint: 'systemChromeMaterialLight',
    hairline: 'rgba(0, 0, 0, 0.08)',
    activeLens: 'rgba(0, 119, 168, 0.12)',
  },
};

/** Blur strength (1-100) for the iOS < 26 fallback, per variant. */
export const GLASS_BLUR_INTENSITY: Record<GlassVariant, number> = {
  bar: 80,
  chip: 60,
  sheet: 90,
  card: 70,
};
