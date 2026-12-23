import React from 'react';
import { StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  APP_NAMES,
  COMMUNITY_NAMES,
  CONNECT_ICONS,
  FA_NAMES,
  STROKE,
  TINT,
  type ConnectGlyph,
} from './connectIcons';

/**
 * Connect's own icons as SVG. The drawings come from connect-web
 * (scripts/icons/connectIcons.js), so both show the same ones.
 *
 * Screens keep importing the icon packs they always did; metro.config.js hands
 * them the sets below instead (scripts/connect-icons/resolver.js). A name that
 * has no drawing of ours, such as a brand's logo, comes from the pack itself.
 */
type GlyphProps = {
  icon: ConnectGlyph;
  size: number;
  color: any;
  /** How strongly the inside is tinted, 0 to 1. */
  tint?: number;
  style?: any;
  [prop: string]: any;
};

const sameFlat = (a: any, b: any) => {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(key => a[key] === b[key]);
};

/**
 * The icon's style arrives as a new flattened object on every render of its
 * parent, so the default comparison never held and each of the drawings (an
 * Svg with up to three paths) was built again with it. Compared by value.
 */
function sameGlyph(before: GlyphProps, after: GlyphProps) {
  const { style: styleBefore, ...restBefore } = before;
  const { style: styleAfter, ...restAfter } = after;
  return sameFlat(restBefore, restAfter) && sameFlat(styleBefore, styleAfter);
}

export const ConnectGlyphView = React.memo(
  ({ icon, size, color, tint = TINT, ...rest }: GlyphProps) => (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...rest}>
      {icon.b ? (
        <Path
          d={icon.b}
          fill={color}
          fillOpacity={tint}
          stroke={color}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
      {icon.s ? (
        <Path
          d={icon.s}
          fill="none"
          stroke={color}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
      {icon.f ? <Path d={icon.f} fill={color} /> : null}
    </Svg>
  ),
  sameGlyph,
);

export type IconProps = {
  name: any;
  size?: number;
  color?: any;
  style?: StyleProp<TextStyle>;
  [prop: string]: any;
};

// The packs draw letters, so screens may style an icon like text.
const TEXT_ONLY = [
  'color',
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'includeFontPadding',
  'letterSpacing',
  'lineHeight',
  'textAlign',
  'textAlignVertical',
  'textShadowColor',
  'textShadowOffset',
  'textShadowRadius',
] as const;

export function createConnectIconSet(
  names: Record<string, string>,
  /** The pack itself, asked for only when it is needed. */
  loadPack: () => React.ComponentType<any>,
  { scale = 1, displayName = 'ConnectIcon' }: { scale?: number; displayName?: string } = {},
) {
  const Icon = ({ name, size, color, style, solid, brand, light, regular, ...rest }: IconProps) => {
    const drawing = brand ? undefined : CONNECT_ICONS[names[name]];
    if (!drawing) {
      const Pack = loadPack();
      const weight = { solid, brand, light, regular };
      Object.keys(weight).forEach(key => (weight as any)[key] === undefined && delete (weight as any)[key]);
      return <Pack name={name} size={size} color={color} style={style} {...weight} {...rest} />;
    }
    const { color: styleColor, fontSize, ...box } = (StyleSheet.flatten(style) || {}) as any;
    TEXT_ONLY.forEach(key => delete box[key]);
    return (
      <ConnectGlyphView
        icon={drawing}
        size={Math.round((size ?? fontSize ?? 12) * scale)}
        color={color ?? styleColor ?? '#000000'}
        style={box}
        {...rest}
      />
    );
  };
  Icon.displayName = displayName;
  return Icon;
}

export const MaterialIcons = createConnectIconSet(
  APP_NAMES,
  () => require('@expo/vector-icons/MaterialIcons').default,
  { displayName: 'MaterialIcons' },
);
export const Ionicons = createConnectIconSet(
  APP_NAMES,
  () => require('@expo/vector-icons/Ionicons').default,
  { displayName: 'Ionicons' },
);
export const MaterialCommunityIcons = createConnectIconSet(
  COMMUNITY_NAMES,
  () => require('@expo/vector-icons/MaterialCommunityIcons').default,
  { displayName: 'MaterialCommunityIcons' },
);
// Font Awesome fills its box; the others leave a margin around the drawing.
export const FontAwesome5 = createConnectIconSet(
  FA_NAMES,
  () => require('@expo/vector-icons/FontAwesome5').default,
  { displayName: 'FontAwesome5', scale: 1.2 },
);
