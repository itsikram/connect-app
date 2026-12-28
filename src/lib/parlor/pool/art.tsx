// The table and the balls. Both are drawn once and then only moved.
import React, { memo } from 'react';
import Svg, { Circle, Defs, G, Line, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { physics } from './engine';
import { FRAME, LONG, SHORT, type View2D } from './geometry';

const { W, H, R, POCKETS, CUSHIONS, HEAD_X } = physics;
const COLORS = ['#F4F1E8', '#F2C318', '#1D57C9', '#D5332B', '#6B2FA0', '#EE7A14', '#13854A', '#8A1F2D', '#15181D'];
export const ballColor = (id: number) => COLORS[id > 8 ? id - 8 : id];
const CUSHION_W = 36;
const SIGHTS = [1, 2, 3, 5, 6, 7];

export const BallArt = memo(({ id, size }: { id: number; size: number }) => {
  const color = ballColor(id);
  const stripe = id > 8;
  return (
    <Svg width={size} height={size} viewBox="-26 -26 52 52">
      <Circle r={25} fill={stripe || !id ? '#F4F1E8' : color} />
      {stripe && <Path d="M-21.3 -13H21.3A25 25 0 0 1 21.3 13H-21.3A25 25 0 0 1 -21.3 -13Z" fill={color} />}
      {id > 0 && (
        <>
          <Circle r={11.5} fill="#FFFFFF" />
          <SvgText y={5.5} fontSize={15.5} fontWeight="bold" textAnchor="middle" fill="#15181D">
            {String(id)}
          </SvgText>
        </>
      )}
      <Circle cx={-9} cy={-10} r={6} fill="#FFFFFF" fillOpacity={0.45} />
      <Circle r={24.5} fill="none" stroke="#000000" strokeOpacity={0.3} strokeWidth={1.5} />
    </Svg>
  );
});
BallArt.displayName = 'BallArt';

export const TableArt = memo(({ u, turned }: View2D) => {
  const width = turned ? SHORT : LONG;
  const height = turned ? LONG : SHORT;
  return (
    <Svg width={width * u} height={height * u} viewBox={`0 0 ${width} ${height}`}>
      <Defs>
        <RadialGradient id="poolCloth" cx="50%" cy="50%" r="60%">
          <Stop offset="0" stopColor="#14906F" />
          <Stop offset="1" stopColor="#0C6650" />
        </RadialGradient>
      </Defs>
      {/* The same turn as geometry.toScreen. */}
      <G transform={turned ? `translate(${FRAME} ${W + FRAME}) rotate(-90)` : `translate(${FRAME} ${FRAME})`}>
        <Rect x={-FRAME} y={-FRAME} width={LONG} height={SHORT} rx={90} fill="#5A3519" />
        <Rect x={-FRAME + 14} y={-FRAME + 14} width={LONG - 28} height={SHORT - 28} rx={78} fill="none" stroke="#8B5A2B" strokeWidth={8} />
        <Rect x={-42} y={-42} width={W + 84} height={H + 84} fill="#0A5543" />
        <Rect x={0} y={0} width={W} height={H} fill="url(#poolCloth)" />
        {CUSHIONS.map((c, i) => (
          <Path
            key={i}
            d={`M${c.ax} ${c.ay}L${c.bx} ${c.by}L${c.bx - c.nx * CUSHION_W} ${c.by - c.ny * CUSHION_W}L${c.ax - c.nx * CUSHION_W} ${c.ay - c.ny * CUSHION_W}Z`}
            fill="#10795D"
            stroke="#2BB28D"
            strokeWidth={4}
          />
        ))}
        <Line x1={HEAD_X} y1={6} x2={HEAD_X} y2={H - 6} stroke="#FFFFFF" strokeOpacity={0.22} strokeWidth={5} />
        <Circle cx={W * 0.75} cy={H / 2} r={8} fill="#FFFFFF" fillOpacity={0.35} />
        {POCKETS.map((p, i) => (
          <Circle key={i} cx={p.x} cy={p.y} r={p.r + 8} fill="#05080D" stroke="#B98C4A" strokeWidth={6} />
        ))}
        {SIGHTS.map((n) => (
          <G key={n}>
            {n !== 4 && <Circle cx={(W / 8) * n} cy={-70} r={9} fill="#F1DFB6" />}
            {n !== 4 && <Circle cx={(W / 8) * n} cy={H + 70} r={9} fill="#F1DFB6" />}
          </G>
        ))}
        {[1, 2, 3].map((n) => (
          <G key={n}>
            <Circle cx={-70} cy={(H / 4) * n} r={9} fill="#F1DFB6" />
            <Circle cx={W + 70} cy={(H / 4) * n} r={9} fill="#F1DFB6" />
          </G>
        ))}
      </G>
    </Svg>
  );
});
TableArt.displayName = 'TableArt';

export const BALL_UNITS = R * 2;
