import React from 'react';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

// The Connect logo on a 100 x 100 grid, cut into the pieces that move on their
// own. Same drawing as docs/brand/svg/logo.svg; change both together.
export const MAIN = { x: 37.4, y: 42.2 };
export const FAR = { x: 62.2, y: 23.8 };
export const STUB = { x: 55.2, y: 54.2 };
export const BALL_R = 9;
export const LINK_WIDTH = 4.8;
const RING_WIDTH = 4.4;
const RING_R = 50 - RING_WIDTH / 2;

// "Connect" in Inter Bold (SIL Open Font License), one outline per letter.
export const LETTERS = [
  'M21.79 75.17Q20.13 75.17 18.82 74.41Q17.51 73.66 16.76 72.23Q16 70.8 16 68.77Q16 66.73 16.76 65.3Q17.53 63.86 18.84 63.11Q20.15 62.35 21.79 62.35Q22.86 62.35 23.78 62.65Q24.69 62.95 25.4 63.52Q26.12 64.09 26.57 64.91Q27.02 65.74 27.17 66.79H24.58Q24.49 66.28 24.25 65.88Q24.02 65.48 23.66 65.2Q23.3 64.91 22.84 64.77Q22.38 64.62 21.85 64.62Q20.87 64.62 20.14 65.11Q19.4 65.6 19 66.52Q18.59 67.45 18.59 68.77Q18.59 70.12 19.01 71.04Q19.42 71.96 20.15 72.43Q20.88 72.9 21.84 72.9Q22.37 72.9 22.83 72.75Q23.29 72.6 23.65 72.33Q24.01 72.05 24.25 71.64Q24.5 71.24 24.59 70.73H27.17Q27.07 71.6 26.66 72.4Q26.25 73.19 25.56 73.82Q24.87 74.44 23.92 74.81Q22.97 75.17 21.79 75.17Z',
  'M32.82 75.18Q31.41 75.18 30.38 74.58Q29.35 73.97 28.79 72.89Q28.24 71.8 28.24 70.36Q28.24 68.91 28.79 67.82Q29.35 66.73 30.38 66.13Q31.41 65.52 32.82 65.52Q34.23 65.52 35.26 66.13Q36.28 66.73 36.84 67.82Q37.4 68.91 37.4 70.36Q37.4 71.8 36.84 72.89Q36.28 73.97 35.26 74.58Q34.23 75.18 32.82 75.18ZM32.82 73.21Q33.49 73.21 33.94 72.83Q34.39 72.46 34.61 71.81Q34.84 71.17 34.84 70.35Q34.84 69.52 34.61 68.88Q34.39 68.24 33.94 67.87Q33.49 67.5 32.82 67.5Q32.15 67.5 31.7 67.87Q31.25 68.24 31.02 68.88Q30.8 69.52 30.8 70.35Q30.8 71.17 31.02 71.81Q31.25 72.46 31.7 72.83Q32.15 73.21 32.82 73.21Z',
  'M41.31 69.58V75H38.8V65.64H41.17L41.21 67.97H41.06Q41.43 66.8 42.18 66.16Q42.93 65.52 44.12 65.52Q45.09 65.52 45.82 65.94Q46.54 66.37 46.94 67.16Q47.34 67.95 47.34 69.05V75H44.83V69.48Q44.83 68.61 44.38 68.11Q43.93 67.62 43.13 67.62Q42.6 67.62 42.19 67.85Q41.78 68.08 41.55 68.52Q41.31 68.96 41.31 69.58Z',
  'M51.65 69.58V75H49.14V65.64H51.51L51.55 67.97H51.4Q51.77 66.8 52.52 66.16Q53.27 65.52 54.45 65.52Q55.43 65.52 56.15 65.94Q56.87 66.37 57.27 67.16Q57.67 67.95 57.67 69.05V75H55.16V69.48Q55.16 68.61 54.71 68.11Q54.26 67.62 53.47 67.62Q52.94 67.62 52.53 67.85Q52.11 68.08 51.88 68.52Q51.65 68.96 51.65 69.58Z',
  'M63.71 75.18Q62.27 75.18 61.23 74.6Q60.2 74.01 59.64 72.93Q59.08 71.85 59.08 70.37Q59.08 68.92 59.64 67.83Q60.19 66.74 61.2 66.13Q62.21 65.52 63.58 65.52Q64.5 65.52 65.29 65.81Q66.09 66.1 66.69 66.69Q67.29 67.28 67.63 68.17Q67.97 69.07 67.97 70.27V70.97H60.11V69.39H66.75L65.57 69.82Q65.57 69.09 65.35 68.55Q65.13 68.01 64.69 67.71Q64.25 67.41 63.6 67.41Q62.95 67.41 62.49 67.71Q62.04 68.01 61.8 68.53Q61.56 69.05 61.56 69.71V70.82Q61.56 71.63 61.84 72.18Q62.11 72.74 62.6 73.01Q63.09 73.29 63.75 73.29Q64.18 73.29 64.54 73.17Q64.9 73.04 65.16 72.8Q65.42 72.55 65.56 72.19L67.83 72.61Q67.6 73.39 67.04 73.96Q66.48 74.54 65.64 74.86Q64.79 75.18 63.71 75.18Z',
  'M73.53 75.18Q72.12 75.18 71.09 74.58Q70.07 73.97 69.51 72.89Q68.96 71.8 68.96 70.36Q68.96 68.91 69.51 67.82Q70.07 66.73 71.09 66.13Q72.12 65.52 73.53 65.52Q74.37 65.52 75.07 65.74Q75.77 65.95 76.32 66.36Q76.86 66.76 77.21 67.34Q77.56 67.91 77.69 68.63L75.36 69.07Q75.28 68.71 75.12 68.42Q74.97 68.13 74.74 67.92Q74.51 67.71 74.22 67.6Q73.92 67.5 73.56 67.5Q72.89 67.5 72.43 67.86Q71.98 68.22 71.75 68.86Q71.51 69.5 71.51 70.35Q71.51 71.19 71.75 71.83Q71.98 72.47 72.43 72.84Q72.89 73.21 73.56 73.21Q73.92 73.21 74.22 73.09Q74.52 72.98 74.76 72.77Q74.99 72.56 75.15 72.25Q75.31 71.95 75.38 71.57L77.71 72Q77.58 72.75 77.23 73.33Q76.87 73.92 76.33 74.33Q75.79 74.75 75.08 74.96Q74.37 75.18 73.53 75.18Z',
  'M83.74 65.64V67.55H78.19V65.64ZM79.48 63.41H81.99V72.26Q81.99 72.71 82.19 72.92Q82.39 73.13 82.84 73.13Q82.99 73.13 83.25 73.09Q83.51 73.06 83.64 73.03L84 74.91Q83.58 75.03 83.17 75.08Q82.75 75.13 82.38 75.13Q80.97 75.13 80.22 74.45Q79.48 73.76 79.48 72.48Z',
];

interface ArtProps {
  size: number;
}

const Badge: React.FC<ArtProps & { children: React.ReactNode }> = ({ size, children }) => (
  <Svg width={size} height={size} viewBox="0 0 100 100">
    {children}
  </Svg>
);

/** The white centre, with a soft shade under the ring. */
export const Face = React.memo<ArtProps>(({ size }) => (
  <Badge size={size}>
    <Defs>
      <RadialGradient id="connectLogoFace" cx="0.5" cy="0.36" r="0.68">
        <Stop offset="0.5" stopColor="#ffffff" />
        <Stop offset="1" stopColor="#ddf4fb" />
      </RadialGradient>
      <RadialGradient id="connectLogoFaceShade" cx="0.5" cy="0.5" r="0.5">
        <Stop offset="0.93" stopColor="#075f78" stopOpacity="0" />
        <Stop offset="1" stopColor="#075f78" stopOpacity="0.16" />
      </RadialGradient>
    </Defs>
    <Circle cx="50" cy="50" r="47" fill="url(#connectLogoFace)" />
    <Circle cx="50" cy="50" r="45.8" fill="url(#connectLogoFaceShade)" />
  </Badge>
));

export const Ring = React.memo<ArtProps>(({ size }) => (
  <Badge size={size}>
    <Defs>
      <LinearGradient id="connectLogoRing" x1="0.12" y1="0.02" x2="0.88" y2="0.98">
        <Stop offset="0" stopColor="#2bd9f9" />
        <Stop offset="0.5" stopColor="#06acce" />
        <Stop offset="1" stopColor="#057a97" />
      </LinearGradient>
    </Defs>
    {/* A filled ring, not a stroke: the light then runs across the whole badge. */}
    <Path
      d="M0 50a50 50 0 1 0 100 0a50 50 0 1 0 -100 0ZM4.4 50a45.6 45.6 0 1 0 91.2 0a45.6 45.6 0 1 0 -91.2 0Z"
      fill="url(#connectLogoRing)"
      fillRule="evenodd"
    />
  </Badge>
));

const onRing = (degrees: number) => {
  const a = (degrees * Math.PI) / 180;
  return `${(50 + RING_R * Math.cos(a)).toFixed(3)} ${(50 + RING_R * Math.sin(a)).toFixed(3)}`;
};
const roundEnd = (width: number) => {
  const r = width / 2;
  return `M${50 + RING_R - r} 49.95A${r} ${r} 0 0 0 ${50 + RING_R + r} 49.95Z`;
};

const COMET_STEPS = 36;
const cometArcs = (degrees: number, strength: number) => {
  // Every arc ends at the head and adds a little light, so there are no seams.
  let reached = 0;
  return Array.from({ length: COMET_STEPS }, (_, i) => {
    const wanted = strength * Math.pow((i + 1) / COMET_STEPS, 1.7) * 0.985;
    const opacity = 1 - (1 - wanted) / (1 - reached);
    reached = wanted;
    const length = degrees * (1 - i / COMET_STEPS);
    return { d: `M${onRing(-length)}A${RING_R} ${RING_R} 0 0 1 ${onRing(0)}`, opacity };
  });
};
const COMET = cometArcs(85, 0.92);

/** A light with a tail, for travelling round the ring. Its head points right. */
export const Comet = React.memo<ArtProps & { width?: number }>(({ size, width = RING_WIDTH }) => (
  <Badge size={size}>
    <G fill="none" stroke="#e9fbff" strokeWidth={width}>
      {COMET.map(arc => (
        <Path key={arc.d} d={arc.d} strokeOpacity={arc.opacity} />
      ))}
    </G>
    <Path d={roundEnd(width)} fill="#e9fbff" fillOpacity={0.92} />
  </Badge>
));

const TRAIL_COLORS = [
  [198, 238, 248],
  [111, 220, 241],
  [18, 200, 234],
  [7, 144, 176],
];
const TRAIL_DEGREES = 300;
const TRAIL_STEPS = 60;
const TRAIL = Array.from({ length: TRAIL_STEPS }, (_, i) => {
  const at = Math.pow((i + 1) / TRAIL_STEPS, 1.25) * (TRAIL_COLORS.length - 1);
  const low = Math.min(TRAIL_COLORS.length - 2, Math.floor(at));
  const mix = TRAIL_COLORS[low].map((v, c) =>
    Math.round(v + (TRAIL_COLORS[low + 1][c] - v) * (at - low)),
  );
  const from = -TRAIL_DEGREES + (TRAIL_DEGREES * i) / TRAIL_STEPS;
  const to = Math.min(0, from + TRAIL_DEGREES / TRAIL_STEPS + 0.8);
  return {
    d: `M${onRing(from)}A${RING_R} ${RING_R} 0 0 1 ${onRing(to)}`,
    color: `rgb(${mix.join(',')})`,
  };
});

/** The pale ring under the loading trail. */
export const PaleRing = React.memo<ArtProps>(({ size }) => (
  <Badge size={size}>
    <Circle
      cx="50"
      cy="50"
      r={RING_R}
      fill="none"
      stroke="#c6eef8"
      strokeWidth={RING_WIDTH}
    />
  </Badge>
));

/** The loading trail: pale to deep cyan, its head pointing right. */
export const Trail = React.memo<ArtProps>(({ size }) => (
  <Badge size={size}>
    <G fill="none" strokeWidth={RING_WIDTH}>
      {TRAIL.map(piece => (
        <Path key={piece.d} d={piece.d} stroke={piece.color} />
      ))}
    </G>
    <Path d={roundEnd(RING_WIDTH)} fill="#0790b0" />
  </Badge>
));

export const Word = React.memo<ArtProps & { color?: string; letter?: number }>(
  ({ size, color = '#0a465a', letter }) => (
    <Badge size={size}>
      <Path d={letter === undefined ? LETTERS.join('') : LETTERS[letter]} fill={color} />
    </Badge>
  ),
);

// Empty room around a ball, so rounding never cuts its edge off.
export const BALL_ROOM = 1.12;

/** One of the two dots, lit from the top left. */
export const Ball = React.memo<ArtProps>(({ size }) => {
  const half = BALL_R * BALL_ROOM;
  return (
    <Svg width={size} height={size} viewBox={`${-half} ${-half} ${half * 2} ${half * 2}`}>
      <Defs>
        <RadialGradient id="connectLogoBall" cx="0.34" cy="0.28" r="0.82">
          <Stop offset="0" stopColor="#7ce6fa" />
          <Stop offset="0.22" stopColor="#36cdec" />
          <Stop offset="0.5" stopColor="#0bb0d5" />
          <Stop offset="0.8" stopColor="#067c9c" />
          <Stop offset="1" stopColor="#055e79" />
        </RadialGradient>
        <RadialGradient id="connectLogoBallRim" cx="0.42" cy="0.38" r="0.62">
          <Stop offset="0.86" stopColor="#58d8f0" stopOpacity="0" />
          <Stop offset="1" stopColor="#58d8f0" stopOpacity="0.5" />
        </RadialGradient>
        <RadialGradient id="connectLogoBallShine" cx="0.5" cy="0.5" r="0.5">
          <Stop offset="0" stopColor="#ffffff" stopOpacity="0.9" />
          <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Circle cx="0" cy="0" r={BALL_R} fill="url(#connectLogoBall)" />
      <Circle cx="0" cy="0" r={BALL_R} fill="url(#connectLogoBallRim)" />
      <Ellipse
        cx="-2.97"
        cy="-4.23"
        rx="3.06"
        ry="1.8"
        transform="rotate(-32 -2.97 -4.23)"
        fill="url(#connectLogoBallShine)"
      />
    </Svg>
  );
});

/**
 * A link lying along the x axis from the centre of the main dot, `length` long,
 * shaded as a tube and darker where it meets a dot.
 */
export const LinkBar = React.memo<{ length: number; open?: boolean; unit: number }>(
  ({ length, open = false, unit }) => {
    const r = LINK_WIDTH / 2;
    const full = length + r;
    const name = open ? 'Stub' : 'Link';
    const shape = open
      ? `M0 ${-r}H${length}A${r} ${r} 0 0 1 ${length} ${r}H0Z`
      : `M0 ${-r}H${length}V${r}H0Z`;
    return (
      <Svg
        width={full * unit}
        height={LINK_WIDTH * unit}
        viewBox={`0 ${-r} ${full} ${LINK_WIDTH}`}
        preserveAspectRatio="none"
      >
        <Defs>
          <LinearGradient id={`connectLogo${name}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#2cc4e5" />
            <Stop offset="0.42" stopColor="#0a9dc0" />
            <Stop offset="1" stopColor="#056784" />
          </LinearGradient>
          <LinearGradient
            id={`connectLogo${name}Shade`}
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1="0"
            x2={length}
            y2="0"
          >
            <Stop offset={(BALL_R - 1) / length} stopColor="#033f52" stopOpacity="0.55" />
            <Stop offset={(BALL_R + 4) / length} stopColor="#033f52" stopOpacity="0" />
            <Stop offset={1 - (BALL_R + 3) / length} stopColor="#033f52" stopOpacity="0" />
            <Stop
              offset={1 - (BALL_R - 1) / length}
              stopColor="#033f52"
              stopOpacity={open ? '0' : '0.4'}
            />
          </LinearGradient>
        </Defs>
        <Path d={shape} fill={`url(#connectLogo${name})`} />
        <Path d={shape} fill={`url(#connectLogo${name}Shade)`} />
      </Svg>
    );
  },
);

export const SIGNAL = { width: 28, height: 10 };

/** The signal that runs along a link: a bright head with a streak behind it. */
export const Signal = React.memo<{ unit: number }>(({ unit }) => (
  <Svg width={SIGNAL.width * unit} height={SIGNAL.height * unit} viewBox="-14 -5 28 10">
    <Defs>
      <LinearGradient id="connectLogoStreak" x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#bdf4fe" stopOpacity="0" />
        <Stop offset="1" stopColor="#e9fcff" stopOpacity="0.95" />
      </LinearGradient>
      <RadialGradient id="connectLogoGlow" cx="0.5" cy="0.5" r="0.5">
        <Stop offset="0" stopColor="#d9faff" />
        <Stop offset="0.4" stopColor="#8cebfc" stopOpacity="0.75" />
        <Stop offset="1" stopColor="#58d8f0" stopOpacity="0" />
      </RadialGradient>
    </Defs>
    <Rect x="-13" y="-1.5" width="13" height="3" rx="1.5" fill="url(#connectLogoStreak)" />
    <Circle cx="0" cy="0" r="4.2" fill="url(#connectLogoGlow)" />
    <Circle cx="0" cy="0" r="1.7" fill="#ffffff" />
  </Svg>
));

/** The band of light that crosses the finished badge. */
export const Shine = React.memo<{ width: number; height: number }>(({ width, height }) => (
  <Svg width={width} height={height}>
    <Defs>
      <LinearGradient id="connectLogoShine" x1="0" y1="0" x2="1" y2="0">
        <Stop offset="0" stopColor="#ffffff" stopOpacity="0" />
        <Stop offset="0.5" stopColor="#ffffff" stopOpacity="0.6" />
        <Stop offset="1" stopColor="#ffffff" stopOpacity="0" />
      </LinearGradient>
    </Defs>
    <Rect x="0" y="0" width={width} height={height} fill="url(#connectLogoShine)" />
  </Svg>
));
