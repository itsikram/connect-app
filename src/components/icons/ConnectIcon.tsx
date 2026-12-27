import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, StyleSheet, type StyleProp, type TextStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  APP_NAMES,
  COMMUNITY_NAMES,
  CONNECT_ICONS,
  FA_NAMES,
  ICON_MOTIONS,
  ICON_MOTION_OF,
  STROKE,
  TINT,
  type ConnectGlyph,
} from './connectIcons';
import { motionStyle, play, useReduceMotion } from '../../lib/motion';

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

/** The motion of a drawing (scripts/icons/motions.js in connect-web), or null. */
export const iconMotionOf = (drawing?: string) => {
  const name = drawing && drawing in ICON_MOTION_OF ? ICON_MOTION_OF[drawing] : 'pop';
  return name ? ICON_MOTIONS[name] : null;
};

/**
 * A Connect icon that moves once, in its own way (a bell rings, a heart beats),
 * each time `trigger` goes up; 0 is still. The motion runs on the native driver.
 * Used by the tab bar and by every icon whose name changes (a toggle).
 */
export const MovingGlyph = ({
  drawing,
  trigger,
  size,
  color,
  style,
  ...glyph
}: Omit<GlyphProps, 'icon'> & { drawing: string; trigger: number; size: number; color: any }) => {
  const reduce = useReduceMotion();
  const motion = iconMotionOf(drawing);
  const progress = useRef(new Animated.Value(1)).current;
  const moved = useMemo(
    () =>
      motion
        ? [
            motion.origin && {
              transformOrigin: `${(motion.origin[0] / 24) * 100}% ${(motion.origin[1] / 24) * 100}%`,
            },
            motionStyle(progress, motion.frames, { unit: size / 24 }),
          ]
        : null,
    [motion, progress, size],
  );
  useEffect(() => {
    if (!trigger || reduce || !motion) return undefined;
    return play(progress, motion.dur);
  }, [trigger, reduce, motion, progress]);
  const icon = CONNECT_ICONS[drawing];
  if (!icon) return null;
  const box = StyleSheet.flatten(style) || {};
  const art = <ConnectGlyphView icon={icon} size={size} color={color} {...glyph} />;
  // A screen's own transform (a turned chevron) stays on the outside.
  if (box.transform) {
    return (
      <Animated.View style={box}>
        <Animated.View style={moved}>{art}</Animated.View>
      </Animated.View>
    );
  }
  return <Animated.View style={[box, moved]}>{art}</Animated.View>;
};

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
    // An icon that changes (outline to filled, mute to sound...) moves once, in
    // its own way. Icons that never change stay a plain drawing.
    const last = useRef(name);
    const changes = useRef(0);
    if (last.current !== name) {
      last.current = name;
      changes.current += 1;
    }
    const drawing = brand ? undefined : CONNECT_ICONS[names[name]];
    if (!drawing) {
      const Pack = loadPack();
      const weight = { solid, brand, light, regular };
      Object.keys(weight).forEach(key => (weight as any)[key] === undefined && delete (weight as any)[key]);
      return <Pack name={name} size={size} color={color} style={style} {...weight} {...rest} />;
    }
    const { color: styleColor, fontSize, ...box } = (StyleSheet.flatten(style) || {}) as any;
    TEXT_ONLY.forEach(key => delete box[key]);
    const px = Math.round((size ?? fontSize ?? 12) * scale);
    const tone = color ?? styleColor ?? '#000000';
    if (changes.current) {
      return <MovingGlyph drawing={names[name]} trigger={changes.current} size={px} color={tone} style={box} {...rest} />;
    }
    return <ConnectGlyphView icon={drawing} size={px} color={tone} style={box} {...rest} />;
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
