// Made by E:/Connect/brand-tools/make-reactions.py from the same drawings as the
// website's src/assets/images/reacts/*.svg. Change them there, not here.
import React from 'react';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

type ArtProps = { size?: number };

const LikeArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-like" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#06acce"/>
    <Stop offset="1" stopColor="#057a97"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-like)" stroke="#58d8f0" strokeOpacity="0.55" strokeWidth="0.6"/>
    <Rect x="3.5" y="7.1" width="2" height="4.9" rx="0.75" fill="#ffffff"/>
    <Path d="M6.4 7.7 8 4.1c.2-.45.55-.75 1-.75.85 0 1.4.65 1.4 1.45 0 .65-.2 1.3-.45 1.95h1.95c.85 0 1.4.7 1.2 1.5l-.75 2.55c-.2.75-.8 1.2-1.6 1.2H7.6c-.7 0-1.2-.5-1.2-1.2z" fill="#ffffff"/>
  </Svg>
);

const LoveArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-love" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#057a97"/>
    <Stop offset="1" stopColor="#0a465a"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-love)" stroke="#58d8f0" strokeOpacity="0.55" strokeWidth="0.6"/>
    <Path d="M8 12.43C4.78 10.29 3.27 8.56 3.27 6.63 3.27 5.12 4.35 4.05 5.74 4.05 6.71 4.05 7.57 4.48 8 5.23 8.43 4.48 9.29 4.05 10.26 4.05 11.65 4.05 12.73 5.12 12.73 6.63 12.73 8.56 11.22 10.29 8 12.43z" fill="#ffffff"/>
  </Svg>
);

const HahaArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-haha" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-haha)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
    <Path d="M3.8 4.9 6.1 6 3.8 7.1M12.2 4.9 9.9 6l2.3 1.1" fill="none" stroke="#062d3b" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M3.7 8.5h8.6c0 2.8-1.8 4.7-4.3 4.7S3.7 11.3 3.7 8.5z" fill="#062d3b"/>
    <Path d="M4.6 8.5h6.8v1H4.6z" fill="#ffffff"/>
    <Path d="M5.6 12.3c.5-.85 1.4-1.3 2.4-1.3s1.9.45 2.4 1.3c-.7.6-1.5.9-2.4.9s-1.7-.3-2.4-.9z" fill="#06acce"/>
  </Svg>
);

const WowArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-wow" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-wow)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
    <Path d="M3.7 4.3c.6-.75 1.5-1 2.4-.7M12.3 4.3c-.6-.75-1.5-1-2.4-.7" fill="none" stroke="#062d3b" strokeWidth="0.85" strokeLinecap="round" strokeLinejoin="round"/>
    <Ellipse cx="5.2" cy="7" rx="1.3" ry="1.55" fill="#062d3b"/>
    <Ellipse cx="10.8" cy="7" rx="1.3" ry="1.55" fill="#062d3b"/>
    <Circle cx="5.6" cy="6.4" r="0.45" fill="#ffffff"/>
    <Circle cx="11.2" cy="6.4" r="0.45" fill="#ffffff"/>
    <Ellipse cx="8" cy="11.7" rx="1.6" ry="1.95" fill="#062d3b"/>
  </Svg>
);

const SadArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-sad" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-sad)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
    <Path d="M3.6 5.7 6 4.6M12.4 5.7 10 4.6" fill="none" stroke="#062d3b" strokeWidth="0.85" strokeLinecap="round" strokeLinejoin="round"/>
    <Circle cx="5.2" cy="7.5" r="1.1" fill="#062d3b"/>
    <Circle cx="10.8" cy="7.5" r="1.1" fill="#062d3b"/>
    <Path d="M5 12.3c.6-1.05 1.45-1.6 2.5-1.6s1.9.55 2.5 1.6" fill="none" stroke="#062d3b" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M12.8 8.7c.85 1.2 1.3 1.95 1.3 2.65a1.3 1.3 0 0 1-2.6 0c0-.7.45-1.45 1.3-2.65z" fill="#ffffff" stroke="#057a97" strokeWidth="0.55"/>
  </Svg>
);

const AngryArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-angry" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#057a97"/>
    <Stop offset="1" stopColor="#0a465a"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-angry)" stroke="#58d8f0" strokeOpacity="0.55" strokeWidth="0.6"/>
    <Path d="M3.2 5 6.9 7M12.8 5 9.1 7" fill="none" stroke="#ffffff" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"/>
    <Circle cx="5.3" cy="8.4" r="1.1" fill="#ffffff"/>
    <Circle cx="10.7" cy="8.4" r="1.1" fill="#ffffff"/>
    <Path d="M5.3 12.4c.6-1 1.5-1.5 2.7-1.5s2.1.5 2.7 1.5" fill="none" stroke="#ffffff" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

const AdoreArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-adore" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-adore)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
    <Path d="M3.7 6.9c.3-.95.8-1.4 1.5-1.4s1.2.45 1.5 1.4M9.3 6.9c.3-.95.8-1.4 1.5-1.4s1.2.45 1.5 1.4" fill="none" stroke="#062d3b" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M6 9.5c.5.9 1.15 1.35 2 1.35s1.5-.45 2-1.35" fill="none" stroke="#062d3b" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M3.1 12.42C1.83 11.57 1.23 10.89 1.23 10.12 1.23 9.53 1.66 9.1 2.21 9.1 2.59 9.1 2.93 9.27 3.1 9.57 3.27 9.27 3.61 9.1 3.99 9.1 4.54 9.1 4.97 9.53 4.97 10.12 4.97 10.89 4.38 11.57 3.1 12.42z" fill="#075f78" stroke="#e9f9fd" strokeWidth="0.5"/>
    <Path d="M13 12.21C11.72 11.37 11.13 10.69 11.13 9.92 11.13 9.32 11.55 8.9 12.11 8.9 12.49 8.9 12.83 9.07 13 9.37 13.17 9.07 13.51 8.9 13.89 8.9 14.45 8.9 14.87 9.32 14.87 9.92 14.87 10.69 14.28 11.37 13 12.21z" fill="#075f78" stroke="#e9f9fd" strokeWidth="0.5"/>
    <Path d="M12.3 4.82C11.03 3.97 10.43 3.29 10.43 2.52 10.43 1.93 10.86 1.5 11.41 1.5 11.79 1.5 12.13 1.67 12.3 1.97 12.47 1.67 12.81 1.5 13.19 1.5 13.75 1.5 14.17 1.93 14.17 2.52 14.17 3.29 13.58 3.97 12.3 4.82z" fill="#075f78" stroke="#e9f9fd" strokeWidth="0.5"/>
  </Svg>
);

const InloveArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-inlove" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-inlove)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
    <Path d="M4.9 8.2C3.4 7.2 2.7 6.4 2.7 5.5 2.7 4.8 3.2 4.3 3.85 4.3 4.3 4.3 4.7 4.5 4.9 4.85 5.1 4.5 5.5 4.3 5.95 4.3 6.6 4.3 7.1 4.8 7.1 5.5 7.1 6.4 6.4 7.2 4.9 8.2z" fill="#075f78"/>
    <Path d="M11.1 8.2C9.6 7.2 8.9 6.4 8.9 5.5 8.9 4.8 9.4 4.3 10.05 4.3 10.5 4.3 10.9 4.5 11.1 4.85 11.3 4.5 11.7 4.3 12.15 4.3 12.8 4.3 13.3 4.8 13.3 5.5 13.3 6.4 12.6 7.2 11.1 8.2z" fill="#075f78"/>
    <Path d="M4.4 9.4h7.2c0 2.2-1.5 3.6-3.6 3.6s-3.6-1.4-3.6-3.6z" fill="#062d3b"/>
    <Path d="M5.1 9.4h5.8v.85H5.1z" fill="#ffffff"/>
  </Svg>
);

const KissingArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-kissing" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-kissing)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
    <Circle cx="5.1" cy="6.5" r="1.15" fill="#062d3b"/>
    <Path d="M9.4 6.8c.4-.7.9-1 1.5-1s1.1.3 1.5 1" fill="none" stroke="#062d3b" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M6 9c1.1-.35 1.9.05 1.9.7 0 .5-.4.8-1.1.85.8.05 1.2.4 1.2.95 0 .7-.9 1.1-2 .75" fill="none" stroke="#062d3b" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M12.1 12.89C10.52 11.85 9.79 11.01 9.79 10.06 9.79 9.32 10.31 8.8 11 8.8 11.47 8.8 11.89 9.01 12.1 9.38 12.31 9.01 12.73 8.8 13.2 8.8 13.88 8.8 14.41 9.32 14.41 10.06 14.41 11.01 13.68 11.85 12.1 12.89z" fill="#075f78" stroke="#e9f9fd" strokeWidth="0.5"/>
  </Svg>
);

const FireArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-fire" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#057a97"/>
    <Stop offset="1" stopColor="#0a465a"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-fire)" stroke="#58d8f0" strokeOpacity="0.55" strokeWidth="0.6"/>
    <Path d="M8.5 2.7c.3 1.9 3.6 3.3 3.6 6.4 0 2.4-1.8 4.1-4.1 4.1s-4.1-1.7-4.1-4c0-1.5.8-2.6 1.6-3.3.1.9.5 1.5 1.1 1.8-.2-2 .5-3.9 1.9-5z" fill="#58d8f0"/>
    <Path d="M8.2 7.7c.3 1.1 1.8 1.7 1.8 3.2 0 1.1-.9 1.9-2 1.9s-2-.8-2-1.9c0-.8.4-1.4.9-1.8.1.4.3.6.6.8 0-.8.2-1.6.7-2.2z" fill="#ffffff"/>
  </Svg>
);

const LipsArt = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-lips" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#06acce"/>
    <Stop offset="1" stopColor="#057a97"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-lips)" stroke="#58d8f0" strokeOpacity="0.55" strokeWidth="0.6"/>
    <Path d="M2.9 8.1c1.5-2.2 2.8-3.4 4-3.4.45 0 .8.2 1.1.5.3-.3.65-.5 1.1-.5 1.2 0 2.5 1.2 4 3.4-1.4 2.3-3.1 3.5-5.1 3.5S4.3 10.4 2.9 8.1z" fill="#ffffff"/>
    <Path d="M4.2 8.1c1.4.25 2.6.2 3.8-.35 1.2.55 2.4.6 3.8.35" fill="none" stroke="#057a97" strokeWidth="0.85" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

export const REACT_ART: Record<string, React.FC<ArtProps>> = {
  like: LikeArt,
  love: LoveArt,
  haha: HahaArt,
  wow: WowArt,
  sad: SadArt,
  angry: AngryArt,
  adore: AdoreArt,
  inlove: InloveArt,
  kissing: KissingArt,
  fire: FireArt,
  lips: LipsArt,
};

// The same drawings split for movement: Base stays still, each part moves
// around (ox, oy) of the 16 x 16 drawing with the motion of that name.

const LikeBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-like" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#06acce"/>
    <Stop offset="1" stopColor="#057a97"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-like)" stroke="#58d8f0" strokeOpacity="0.55" strokeWidth="0.6"/>
  </Svg>
);

const LikePart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Rect x="3.5" y="7.1" width="2" height="4.9" rx="0.75" fill="#ffffff"/>
    <Path d="M6.4 7.7 8 4.1c.2-.45.55-.75 1-.75.85 0 1.4.65 1.4 1.45 0 .65-.2 1.3-.45 1.95h1.95c.85 0 1.4.7 1.2 1.5l-.75 2.55c-.2.75-.8 1.2-1.6 1.2H7.6c-.7 0-1.2-.5-1.2-1.2z" fill="#ffffff"/>
  </Svg>
);

const LoveBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-love" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#057a97"/>
    <Stop offset="1" stopColor="#0a465a"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-love)" stroke="#58d8f0" strokeOpacity="0.55" strokeWidth="0.6"/>
  </Svg>
);

const LovePart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M8 12.43C4.78 10.29 3.27 8.56 3.27 6.63 3.27 5.12 4.35 4.05 5.74 4.05 6.71 4.05 7.57 4.48 8 5.23 8.43 4.48 9.29 4.05 10.26 4.05 11.65 4.05 12.73 5.12 12.73 6.63 12.73 8.56 11.22 10.29 8 12.43z" fill="#ffffff"/>
  </Svg>
);

const HahaBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-haha" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-haha)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
  </Svg>
);

const HahaPart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M3.8 4.9 6.1 6 3.8 7.1M12.2 4.9 9.9 6l2.3 1.1" fill="none" stroke="#062d3b" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

const HahaPart1 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M3.7 8.5h8.6c0 2.8-1.8 4.7-4.3 4.7S3.7 11.3 3.7 8.5z" fill="#062d3b"/>
    <Path d="M4.6 8.5h6.8v1H4.6z" fill="#ffffff"/>
    <Path d="M5.6 12.3c.5-.85 1.4-1.3 2.4-1.3s1.9.45 2.4 1.3c-.7.6-1.5.9-2.4.9s-1.7-.3-2.4-.9z" fill="#06acce"/>
  </Svg>
);

const WowBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-wow" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-wow)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
  </Svg>
);

const WowPart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M3.7 4.3c.6-.75 1.5-1 2.4-.7M12.3 4.3c-.6-.75-1.5-1-2.4-.7" fill="none" stroke="#062d3b" strokeWidth="0.85" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

const WowPart1 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Ellipse cx="5.2" cy="7" rx="1.3" ry="1.55" fill="#062d3b"/>
    <Ellipse cx="10.8" cy="7" rx="1.3" ry="1.55" fill="#062d3b"/>
    <Circle cx="5.6" cy="6.4" r="0.45" fill="#ffffff"/>
    <Circle cx="11.2" cy="6.4" r="0.45" fill="#ffffff"/>
  </Svg>
);

const WowPart2 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Ellipse cx="8" cy="11.7" rx="1.6" ry="1.95" fill="#062d3b"/>
  </Svg>
);

const SadBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-sad" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-sad)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
    <Path d="M3.6 5.7 6 4.6M12.4 5.7 10 4.6" fill="none" stroke="#062d3b" strokeWidth="0.85" strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M5 12.3c.6-1.05 1.45-1.6 2.5-1.6s1.9.55 2.5 1.6" fill="none" stroke="#062d3b" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

const SadPart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Circle cx="5.2" cy="7.5" r="1.1" fill="#062d3b"/>
    <Circle cx="10.8" cy="7.5" r="1.1" fill="#062d3b"/>
  </Svg>
);

const SadPart1 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M12.8 8.7c.85 1.2 1.3 1.95 1.3 2.65a1.3 1.3 0 0 1-2.6 0c0-.7.45-1.45 1.3-2.65z" fill="#ffffff" stroke="#057a97" strokeWidth="0.55"/>
  </Svg>
);

const AngryBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-angry" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#057a97"/>
    <Stop offset="1" stopColor="#0a465a"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-angry)" stroke="#58d8f0" strokeOpacity="0.55" strokeWidth="0.6"/>
  </Svg>
);

const AngryPart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M3.2 5 6.9 7M12.8 5 9.1 7" fill="none" stroke="#ffffff" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

const AngryPart1 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Circle cx="5.3" cy="8.4" r="1.1" fill="#ffffff"/>
    <Circle cx="10.7" cy="8.4" r="1.1" fill="#ffffff"/>
    <Path d="M5.3 12.4c.6-1 1.5-1.5 2.7-1.5s2.1.5 2.7 1.5" fill="none" stroke="#ffffff" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

const AdoreBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-adore" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-adore)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
  </Svg>
);

const AdorePart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M3.7 6.9c.3-.95.8-1.4 1.5-1.4s1.2.45 1.5 1.4M9.3 6.9c.3-.95.8-1.4 1.5-1.4s1.2.45 1.5 1.4" fill="none" stroke="#062d3b" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round"/>
    <Path d="M6 9.5c.5.9 1.15 1.35 2 1.35s1.5-.45 2-1.35" fill="none" stroke="#062d3b" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

const AdorePart1 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M3.1 12.42C1.83 11.57 1.23 10.89 1.23 10.12 1.23 9.53 1.66 9.1 2.21 9.1 2.59 9.1 2.93 9.27 3.1 9.57 3.27 9.27 3.61 9.1 3.99 9.1 4.54 9.1 4.97 9.53 4.97 10.12 4.97 10.89 4.38 11.57 3.1 12.42z" fill="#075f78" stroke="#e9f9fd" strokeWidth="0.5"/>
  </Svg>
);

const AdorePart2 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M13 12.21C11.72 11.37 11.13 10.69 11.13 9.92 11.13 9.32 11.55 8.9 12.11 8.9 12.49 8.9 12.83 9.07 13 9.37 13.17 9.07 13.51 8.9 13.89 8.9 14.45 8.9 14.87 9.32 14.87 9.92 14.87 10.69 14.28 11.37 13 12.21z" fill="#075f78" stroke="#e9f9fd" strokeWidth="0.5"/>
  </Svg>
);

const AdorePart3 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M12.3 4.82C11.03 3.97 10.43 3.29 10.43 2.52 10.43 1.93 10.86 1.5 11.41 1.5 11.79 1.5 12.13 1.67 12.3 1.97 12.47 1.67 12.81 1.5 13.19 1.5 13.75 1.5 14.17 1.93 14.17 2.52 14.17 3.29 13.58 3.97 12.3 4.82z" fill="#075f78" stroke="#e9f9fd" strokeWidth="0.5"/>
  </Svg>
);

const InloveBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-inlove" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-inlove)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
    <Path d="M4.4 9.4h7.2c0 2.2-1.5 3.6-3.6 3.6s-3.6-1.4-3.6-3.6z" fill="#062d3b"/>
    <Path d="M5.1 9.4h5.8v.85H5.1z" fill="#ffffff"/>
  </Svg>
);

const InlovePart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M4.9 8.2C3.4 7.2 2.7 6.4 2.7 5.5 2.7 4.8 3.2 4.3 3.85 4.3 4.3 4.3 4.7 4.5 4.9 4.85 5.1 4.5 5.5 4.3 5.95 4.3 6.6 4.3 7.1 4.8 7.1 5.5 7.1 6.4 6.4 7.2 4.9 8.2z" fill="#075f78"/>
  </Svg>
);

const InlovePart1 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M11.1 8.2C9.6 7.2 8.9 6.4 8.9 5.5 8.9 4.8 9.4 4.3 10.05 4.3 10.5 4.3 10.9 4.5 11.1 4.85 11.3 4.5 11.7 4.3 12.15 4.3 12.8 4.3 13.3 4.8 13.3 5.5 13.3 6.4 12.6 7.2 11.1 8.2z" fill="#075f78"/>
  </Svg>
);

const KissingBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-kissing" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#9be6f6"/>
    <Stop offset="1" stopColor="#12c8ea"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-kissing)" stroke="#0790b0" strokeOpacity="0.7" strokeWidth="0.6"/>
    <Circle cx="5.1" cy="6.5" r="1.15" fill="#062d3b"/>
    <Path d="M9.4 6.8c.4-.7.9-1 1.5-1s1.1.3 1.5 1" fill="none" stroke="#062d3b" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

const KissingPart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M6 9c1.1-.35 1.9.05 1.9.7 0 .5-.4.8-1.1.85.8.05 1.2.4 1.2.95 0 .7-.9 1.1-2 .75" fill="none" stroke="#062d3b" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

const KissingPart1 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M12.1 12.89C10.52 11.85 9.79 11.01 9.79 10.06 9.79 9.32 10.31 8.8 11 8.8 11.47 8.8 11.89 9.01 12.1 9.38 12.31 9.01 12.73 8.8 13.2 8.8 13.88 8.8 14.41 9.32 14.41 10.06 14.41 11.01 13.68 11.85 12.1 12.89z" fill="#075f78" stroke="#e9f9fd" strokeWidth="0.5"/>
  </Svg>
);

const FireBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-fire" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#057a97"/>
    <Stop offset="1" stopColor="#0a465a"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-fire)" stroke="#58d8f0" strokeOpacity="0.55" strokeWidth="0.6"/>
  </Svg>
);

const FirePart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M8.5 2.7c.3 1.9 3.6 3.3 3.6 6.4 0 2.4-1.8 4.1-4.1 4.1s-4.1-1.7-4.1-4c0-1.5.8-2.6 1.6-3.3.1.9.5 1.5 1.1 1.8-.2-2 .5-3.9 1.9-5z" fill="#58d8f0"/>
  </Svg>
);

const FirePart1 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M8.2 7.7c.3 1.1 1.8 1.7 1.8 3.2 0 1.1-.9 1.9-2 1.9s-2-.8-2-1.9c0-.8.4-1.4.9-1.8.1.4.3.6.6.8 0-.8.2-1.6.7-2.2z" fill="#ffffff"/>
  </Svg>
);

const LipsBase = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Defs>
    <LinearGradient id="react-lips" x1="0" y1="0" x2="0" y2="1">
    <Stop offset="0" stopColor="#06acce"/>
    <Stop offset="1" stopColor="#057a97"/>
    </LinearGradient>
    </Defs>
    <Circle cx="8" cy="8" r="7.7" fill="url(#react-lips)" stroke="#58d8f0" strokeOpacity="0.55" strokeWidth="0.6"/>
  </Svg>
);

const LipsPart0 = ({ size = 28 }: ArtProps) => (
  <Svg width={size} height={size} viewBox="0 0 16 16">
    <Path d="M2.9 8.1c1.5-2.2 2.8-3.4 4-3.4.45 0 .8.2 1.1.5.3-.3.65-.5 1.1-.5 1.2 0 2.5 1.2 4 3.4-1.4 2.3-3.1 3.5-5.1 3.5S4.3 10.4 2.9 8.1z" fill="#ffffff"/>
    <Path d="M4.2 8.1c1.4.25 2.6.2 3.8-.35 1.2.55 2.4.6 3.8.35" fill="none" stroke="#057a97" strokeWidth="0.85" strokeLinecap="round" strokeLinejoin="round"/>
  </Svg>
);

export type MotionFrame = [number, { x?: number; y?: number; r?: number; s?: number; sx?: number; sy?: number; o?: number }];
export type ReactPart = { motion: string; ox: number; oy: number; phase: number; Art: React.FC<ArtProps> };

export const REACT_PARTS: Record<string, { Base: React.FC<ArtProps>; parts: ReactPart[] }> = {
  like: { Base: LikeBase, parts: [{ motion: 'thumb', ox: 4.5, oy: 12, phase: 0, Art: LikePart0 }] },
  love: { Base: LoveBase, parts: [{ motion: 'beat', ox: 8, oy: 8.35, phase: 0, Art: LovePart0 }] },
  haha: { Base: HahaBase, parts: [{ motion: 'laugh', ox: 8, oy: 6, phase: 0, Art: HahaPart0 }, { motion: 'chuckle', ox: 8, oy: 8.5, phase: 0, Art: HahaPart1 }] },
  wow: { Base: WowBase, parts: [{ motion: 'brows-up', ox: 8, oy: 4, phase: 0, Art: WowPart0 }, { motion: 'blink', ox: 8, oy: 7, phase: 0, Art: WowPart1 }, { motion: 'gasp', ox: 8, oy: 11.7, phase: 0, Art: WowPart2 }] },
  sad: { Base: SadBase, parts: [{ motion: 'blink-slow', ox: 8, oy: 7.5, phase: 0, Art: SadPart0 }, { motion: 'tear', ox: 12.8, oy: 8.7, phase: 0, Art: SadPart1 }] },
  angry: { Base: AngryBase, parts: [{ motion: 'frown', ox: 8, oy: 6, phase: 0, Art: AngryPart0 }, { motion: 'fume', ox: 8, oy: 10, phase: 0, Art: AngryPart1 }] },
  adore: { Base: AdoreBase, parts: [{ motion: 'bob', ox: 8, oy: 8, phase: 0, Art: AdorePart0 }, { motion: 'float', ox: 3.1, oy: 10.8, phase: 0, Art: AdorePart1 }, { motion: 'float', ox: 13, oy: 10.6, phase: 0.33, Art: AdorePart2 }, { motion: 'float', ox: 12.3, oy: 3.2, phase: 0.66, Art: AdorePart3 }] },
  inlove: { Base: InloveBase, parts: [{ motion: 'beat', ox: 4.9, oy: 6.3, phase: 0, Art: InlovePart0 }, { motion: 'beat', ox: 11.1, oy: 6.3, phase: 0.06, Art: InlovePart1 }] },
  kissing: { Base: KissingBase, parts: [{ motion: 'pucker', ox: 7, oy: 10.2, phase: 0, Art: KissingPart0 }, { motion: 'kiss', ox: 12.1, oy: 10.9, phase: 0, Art: KissingPart1 }] },
  fire: { Base: FireBase, parts: [{ motion: 'flicker', ox: 8, oy: 13.2, phase: 0, Art: FirePart0 }, { motion: 'flicker-core', ox: 8, oy: 12.8, phase: 0, Art: FirePart1 }] },
  lips: { Base: LipsBase, parts: [{ motion: 'smooch', ox: 8, oy: 8.1, phase: 0, Art: LipsPart0 }] },
};

/** Seconds per loop and key frames; x and y in units of the 16 x 16 drawing. */
export const REACT_MOTIONS: Record<string, { dur: number; frames: MotionFrame[] }> = {
  'thumb': { dur: 1.5, frames: [[0, {}], [0.12, { r: -14, y: -0.6 }], [0.24, { r: 5 }], [0.34, { r: -5 }], [0.44, {}], [1, {}]] },
  'beat': { dur: 1.2, frames: [[0, {}], [0.12, { s: 1.2 }], [0.24, { s: 0.95 }], [0.36, { s: 1.12 }], [0.52, {}], [1, {}]] },
  'laugh': { dur: 0.8, frames: [[0, {}], [0.25, { y: -0.55 }], [0.5, {}], [0.75, { y: -0.55 }], [1, {}]] },
  'chuckle': { dur: 0.8, frames: [[0, {}], [0.25, { y: -0.3, sy: 0.86 }], [0.5, {}], [0.75, { y: -0.3, sy: 0.86 }], [1, {}]] },
  'brows-up': { dur: 2.4, frames: [[0, {}], [0.1, { y: -0.7 }], [0.55, { y: -0.7 }], [0.7, {}], [1, {}]] },
  'blink': { dur: 2.4, frames: [[0, {}], [0.78, {}], [0.82, { sy: 0.1 }], [0.86, {}], [1, {}]] },
  'gasp': { dur: 2.4, frames: [[0, {}], [0.1, { s: 1.22 }], [0.55, { s: 1.12 }], [0.7, {}], [1, {}]] },
  'blink-slow': { dur: 2.6, frames: [[0, {}], [0.45, {}], [0.5, { sy: 0.15 }], [0.56, {}], [1, {}]] },
  'tear': { dur: 2.6, frames: [[0, { o: 0, y: -0.4 }], [0.15, {}], [0.65, { y: 1.6 }], [0.8, { y: 2.2, o: 0 }], [1, { o: 0, y: -0.4 }]] },
  'fume': { dur: 1.8, frames: [[0, {}], [0.05, { x: -0.4 }], [0.1, { x: 0.4 }], [0.15, { x: -0.4 }], [0.2, { x: 0.4 }], [0.25, { x: -0.3 }], [0.3, {}], [1, {}]] },
  'frown': { dur: 1.8, frames: [[0, {}], [0.05, { x: -0.4, y: 0.35 }], [0.1, { x: 0.4, y: 0.35 }], [0.15, { x: -0.4, y: 0.35 }], [0.2, { x: 0.4, y: 0.35 }], [0.25, { x: -0.3, y: 0.35 }], [0.3, { y: 0.2 }], [0.5, {}], [1, {}]] },
  'bob': { dur: 1.8, frames: [[0, {}], [0.5, { y: 0.35 }], [1, {}]] },
  'float': { dur: 1.8, frames: [[0, {}], [0.3, { y: -0.6, s: 1.2 }], [0.6, { s: 0.95 }], [1, {}]] },
  'pucker': { dur: 2.2, frames: [[0, {}], [0.12, { s: 1.18 }], [0.3, {}], [1, {}]] },
  'kiss': { dur: 2.2, frames: [[0, {}], [0.1, { s: 1.15 }], [0.2, {}], [0.6, { x: 0.9, y: -2.2, s: 0.8, o: 0 }], [0.62, { s: 0.5, o: 0 }], [0.8, {}], [1, {}]] },
  'flicker': { dur: 0.9, frames: [[0, {}], [0.25, { sx: 0.95, sy: 1.08 }], [0.5, { sx: 1.03, sy: 0.96 }], [0.75, { sx: 0.97, sy: 1.05 }], [1, {}]] },
  'flicker-core': { dur: 0.9, frames: [[0, {}], [0.25, { sy: 0.9, x: 0.15 }], [0.5, { sy: 1.1 }], [0.75, { sy: 0.95, x: -0.15 }], [1, {}]] },
  'smooch': { dur: 1.4, frames: [[0, {}], [0.12, { s: 0.86 }], [0.26, { s: 1.14 }], [0.4, {}], [1, {}]] },
};
