import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

/**
 * Ludo's own line icons (24 px grid), so the game needs nothing from the
 * app's icon set.
 */
export type LudoIconName =
  | 'back'
  | 'next'
  | 'close'
  | 'pause'
  | 'play'
  | 'soundOn'
  | 'soundOff'
  | 'refresh'
  | 'restart'
  | 'nearby'
  | 'tap'
  | 'computer'
  | 'people'
  | 'globe'
  | 'crown'
  | 'trophy'
  | 'plus'
  | 'check'
  | 'exit'
  | 'share'
  | 'game-list'
  | 'phone'
  | 'edit'
  | 'dice'
  | 'star';

type Draw = (color: string, width: number) => React.ReactNode;

const line = (d: string): Draw => (color, width) => (
  <Path d={d} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" fill="none" />
);
const solid = (d: string): Draw => (color) => <Path d={d} fill={color} />;

const SPEAKER = 'M4 9.5v5h3.4l4.6 4v-13l-4.6 4H4z';

const ICONS: Record<LudoIconName, Draw> = {
  back: line('M15 5l-7 7 7 7'),
  next: line('M9 5l7 7-7 7'),
  close: line('M6 6l12 12M18 6L6 18'),
  pause: (color) => (
    <>
      <Rect x="6.5" y="5" width="4" height="14" rx="1.4" fill={color} />
      <Rect x="13.5" y="5" width="4" height="14" rx="1.4" fill={color} />
    </>
  ),
  play: solid('M8 5.2c0-.8.9-1.3 1.6-.9l10 6.8c.6.4.6 1.4 0 1.8l-10 6.8c-.7.4-1.6-.1-1.6-.9V5.2z'),
  soundOn: (color, width) => (
    <>
      <Path d={SPEAKER} fill={color} />
      <Path d="M15.5 9a4.2 4.2 0 010 6M18 6.5a8 8 0 010 11" stroke={color} strokeWidth={width} strokeLinecap="round" fill="none" />
    </>
  ),
  soundOff: (color, width) => (
    <>
      <Path d={SPEAKER} fill={color} />
      <Path d="M16 9.5l5 5M21 9.5l-5 5" stroke={color} strokeWidth={width} strokeLinecap="round" fill="none" />
    </>
  ),
  refresh: line('M19.5 12a7.5 7.5 0 11-2.2-5.3M19.5 4.5v4.2h-4.2'),
  restart: line('M4.5 12a7.5 7.5 0 102.2-5.3M4.5 4.5v4.2h4.2'),
  nearby: (color, width) => (
    <>
      <Path
        d="M3.5 9.6a12.4 12.4 0 0117 0M6.6 12.9a8 8 0 0110.8 0M9.5 16.1a3.8 3.8 0 015 0"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        fill="none"
      />
      <Circle cx="12" cy="19.3" r="1.4" fill={color} />
    </>
  ),
  // A phone with NFC waves: tap phones together.
  tap: line('M5 4.5h5.5A1.5 1.5 0 0112 6v12a1.5 1.5 0 01-1.5 1.5H5A1.5 1.5 0 013.5 18V6A1.5 1.5 0 015 4.5zM15.4 9.4a3.8 3.8 0 010 5.2M18.1 7.2a7 7 0 010 9.6'),
  computer: (color, width) => (
    <>
      <Rect x="4.5" y="8.5" width="15" height="11" rx="3" stroke={color} strokeWidth={width} fill="none" />
      <Path d="M12 8.5V5.6M2.5 13v3M21.5 13v3" stroke={color} strokeWidth={width} strokeLinecap="round" />
      <Circle cx="12" cy="4.4" r="1.4" fill={color} />
      <Circle cx="9.2" cy="13.4" r="1.4" fill={color} />
      <Circle cx="14.8" cy="13.4" r="1.4" fill={color} />
      <Path d="M9.5 16.6h5" stroke={color} strokeWidth={width} strokeLinecap="round" />
    </>
  ),
  people: (color, width) => (
    <>
      <Circle cx="9" cy="8" r="3.2" stroke={color} strokeWidth={width} fill="none" />
      <Path
        d="M3 19c.4-3.2 2.9-5 6-5s5.6 1.8 6 5M15.6 5.2a3 3 0 010 5.6M17.6 14.3c1.9.6 3.1 2.2 3.4 4.7"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        fill="none"
      />
    </>
  ),
  globe: (color, width) => (
    <>
      <Circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth={width} fill="none" />
      <Path
        d="M3.5 12h17M12 3.5c2.5 2.5 3.7 5.3 3.7 8.5s-1.2 6-3.7 8.5c-2.5-2.5-3.7-5.3-3.7-8.5s1.2-6 3.7-8.5z"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  ),
  crown: solid('M3.6 8.2c-.1-.7.7-1.2 1.3-.7l3.5 2.8 2.9-5c.3-.6 1.1-.6 1.4 0l2.9 5 3.5-2.8c.6-.5 1.4 0 1.3.7l-1.1 9c-.1.5-.5.8-1 .8H5.7c-.5 0-.9-.3-1-.8l-1.1-9z'),
  trophy: (color, width) => (
    <>
      <Path d="M8 4h8v5.2a4 4 0 01-8 0V4z" fill={color} />
      <Path
        d="M8 5.8H5.2A2.9 2.9 0 008 9.6M16 5.8h2.8A2.9 2.9 0 0116 9.6M12 13.2v3.4M8.4 20h7.2"
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Path d="M9.6 16.6h4.8V20H9.6z" fill={color} />
    </>
  ),
  plus: line('M12 5v14M5 12h14'),
  check: line('M5 12.5l4.5 4.5L19 7.5'),
  exit: line('M10 4.5H6.5A1.5 1.5 0 005 6v12a1.5 1.5 0 001.5 1.5H10M14.5 8l4 4-4 4M18.5 12H9.5'),
  share: line('M12 15V4.5M8 8l4-4 4 4M5 13v5a1.5 1.5 0 001.5 1.5h11A1.5 1.5 0 0019 18v-5'),
  'game-list': (color, width) => (
    <>
      <Path d="M9 7h10.5M9 12h10.5M9 17h10.5" stroke={color} strokeWidth={width} strokeLinecap="round" />
      <Circle cx="5" cy="7" r="1.3" fill={color} />
      <Circle cx="5" cy="12" r="1.3" fill={color} />
      <Circle cx="5" cy="17" r="1.3" fill={color} />
    </>
  ),
  phone: (color, width) => (
    <>
      <Rect x="6.5" y="3" width="11" height="18" rx="2.4" stroke={color} strokeWidth={width} fill="none" />
      <Path d="M10.6 17.8h2.8" stroke={color} strokeWidth={width} strokeLinecap="round" />
    </>
  ),
  edit: line('M5 19l1-4.2L16.4 4.4l3.2 3.2L9.2 18 5 19zM14.2 6.6l3.2 3.2'),
  dice: (color, width) => (
    <>
      <Rect x="4" y="4" width="16" height="16" rx="4" stroke={color} strokeWidth={width} fill="none" />
      <Circle cx="8.6" cy="8.6" r="1.4" fill={color} />
      <Circle cx="15.4" cy="8.6" r="1.4" fill={color} />
      <Circle cx="12" cy="12" r="1.4" fill={color} />
      <Circle cx="8.6" cy="15.4" r="1.4" fill={color} />
      <Circle cx="15.4" cy="15.4" r="1.4" fill={color} />
    </>
  ),
  star: solid('M12 3.2l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.5l6-.8L12 3.2z'),
};

export const LudoIcon: React.FC<{ name: LudoIconName; size?: number; color?: string; strokeWidth?: number }> = ({
  name,
  size = 20,
  color = '#FFFFFF',
  strokeWidth = 2,
}) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    {ICONS[name](color, strokeWidth)}
  </Svg>
);
