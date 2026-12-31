import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { LudoIcon, type LudoIconName } from '../ludo/LudoIcons';

/** The line icons of chess and carrom; the ones Ludo needs too come from its set. */
type OwnIcon = 'undo' | 'flag' | 'equals' | 'turn-board' | 'bell' | 'trash' | 'photo' | 'search' | 'add-person' | 'link' | 'help' | 'key' | 'lock' | 'more';
export type ChessIconName = OwnIcon | LudoIconName;

const LINES: Record<OwnIcon, string> = {
  undo: 'M8.5 5L4.5 9l4 4M5 9h9a5.2 5.2 0 010 10.4H9',
  flag: 'M6 20.5V4.2M6 5c4-2.4 7.6 2.2 12.5 0v8.6c-4.9 2.2-8.5-2.4-12.5 0',
  equals: 'M4 9.5h16M4 14.5h16',
  'turn-board': 'M8 20V5M4.5 8.5L8 5l3.5 3.5M16 4v15M12.5 15.5L16 19l3.5-3.5',
  bell: 'M6.5 16.5V11a5.5 5.5 0 0111 0v5.5l1.5 1.7H5l1.5-1.7zM10.2 20.4a2 2 0 003.6 0',
  trash: 'M5 7h14M10 7V4.8h4V7M7 7l.8 12.2h8.4L17 7M10.4 10.6v5.2M13.6 10.6v5.2',
  photo: 'M4 7.5A1.5 1.5 0 015.5 6h13A1.5 1.5 0 0120 7.5v10a1.5 1.5 0 01-1.5 1.5h-13A1.5 1.5 0 014 17.5v-10zM4.5 16.5l4.6-4.6 3.6 3.6 2.4-2.4 4.4 4.2M15.4 9.8h.1',
  search: 'M10.8 17.1a6.3 6.3 0 100-12.6 6.3 6.3 0 000 12.6zM15.5 15.5l4.2 4.2',
  'add-person': 'M10 11.6a3.6 3.6 0 100-7.2 3.6 3.6 0 000 7.2zM3.6 19.6c.5-3.4 3.1-5.2 6.4-5.2 1.5 0 2.9.4 4 1.1M18 13.6v6M15 16.6h6',
  help: 'M9 9.3a3.1 3.1 0 116 .9c0 2.1-3 2.3-3 4.4M12 18.6h.01',
  key: 'M8.5 19a4 4 0 100-8 4 4 0 000 8zM11.4 12.1L19 4.5M16 7.5l2.8 2.8M13.6 9.9l1.9 1.9',
  lock: 'M6.5 11h11a1.5 1.5 0 011.5 1.5v6a1.5 1.5 0 01-1.5 1.5h-11A1.5 1.5 0 015 18.5v-6A1.5 1.5 0 016.5 11zM8 11V8a4 4 0 018 0v3M12 14.6v2',
  more: 'M4.6 12a.7.7 0 101.4 0 .7.7 0 10-1.4 0M11.3 12a.7.7 0 101.4 0 .7.7 0 10-1.4 0M18 12a.7.7 0 101.4 0 .7.7 0 10-1.4 0',
  link: 'M10 14a3.8 3.8 0 005.4 0l3-3A3.8 3.8 0 0013 5.6l-1 1M14 10a3.8 3.8 0 00-5.4 0l-3 3A3.8 3.8 0 0011 18.4l1-1',
};

export const ChessIcon: React.FC<{ name: ChessIconName; size?: number; color?: string; strokeWidth?: number }> = ({
  name,
  size = 20,
  color = '#FFFFFF',
  strokeWidth = 2,
}) => {
  const line = LINES[name as OwnIcon];
  if (!line) return <LudoIcon name={name as LudoIconName} size={size} color={color} strokeWidth={strokeWidth} />;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={line} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
};

/** The computer's face, for its avatar. */
export const ComputerFace: React.FC<{ size: number; color: string }> = ({ size, color }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect x="4.5" y="8" width="15" height="11.5" rx="3.4" stroke={color} strokeWidth={1.9} fill="none" />
    <Path d="M12 8V5.4M2.6 12.6v3M21.4 12.6v3M9.4 16.6h5.2" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    <Circle cx="12" cy="4.2" r="1.4" fill={color} />
    <Circle cx="9.2" cy="13" r="1.4" fill={color} />
    <Circle cx="14.8" cy="13" r="1.4" fill={color} />
  </Svg>
);
