import React, { memo, useMemo } from 'react';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  Image as SvgImage,
  LinearGradient,
  Path,
  Polygon,
  Rect,
  Stop,
} from 'react-native-svg';
import { HOME_POSITIONS, SEAT_THEME, START_CELLS, THEME, YARD_ORIGINS } from './constants';
import { getPlayerIndexForBoardSeat, yardImageFor } from './helpers';
import type { Player, ServerPlayer } from './types';

interface GameBoardProps {
  boardSize: number;
  cellSize: number;
  players: (Player | ServerPlayer)[];
  selectedPlayerCount: number;
}

// Each colour's home column: the five squares that lead to the centre, the
// square where it leaves the shared track, and which way it runs.
const LANES: { seat: number; cells: [number, number][]; arrow: [number, number]; turn: number }[] = [
  { seat: 0, cells: [1, 2, 3, 4, 5].map((x) => [x, 7] as [number, number]), arrow: [0, 7], turn: 0 },
  { seat: 1, cells: [1, 2, 3, 4, 5].map((y) => [7, y] as [number, number]), arrow: [7, 0], turn: 90 },
  { seat: 3, cells: [9, 10, 11, 12, 13].map((x) => [x, 7] as [number, number]), arrow: [14, 7], turn: 180 },
  { seat: 2, cells: [9, 10, 11, 12, 13].map((y) => [7, y] as [number, number]), arrow: [7, 14], turn: 270 },
];

const star = (cx: number, cy: number, outer: number) => {
  const points: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const radius = i % 2 === 0 ? outer : outer * 0.46;
    points.push(`${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`);
  }
  return points.join(' ');
};

interface BoardArtProps {
  boardSize: number;
  cellSize: number;
  covers: (string | null)[];
  seated: boolean[];
}

/**
 * The Ludo board: ivory tiles in a cross, a coloured yard in each corner with
 * a tray for its four tokens, and the four-colour centre. Drawn once; tokens,
 * the dice and effects are separate layers on top.
 */
const BoardArt: React.FC<BoardArtProps> = ({ boardSize, cellSize: c, covers, seated }) => {
  const gap = Math.max(0.6, c * 0.04);
  const tile = c - gap * 2;
  const round = c * 0.16;
  const elems: React.ReactNode[] = [];

  // Which squares carry a colour (home columns and start squares).
  const tint = new Map<string, number>();
  LANES.forEach((lane) => lane.cells.forEach(([x, y]) => tint.set(`${x},${y}`, lane.seat)));
  START_CELLS.forEach((cell, seat) => tint.set(`${cell.x},${cell.y}`, seat));

  const inCross = (x: number, y: number) => {
    const midX = x >= 6 && x <= 8;
    const midY = y >= 6 && y <= 8;
    return (midX || midY) && !(midX && midY);
  };

  for (let y = 0; y < 15; y += 1) {
    for (let x = 0; x < 15; x += 1) {
      if (!inCross(x, y)) continue;
      const seat = tint.get(`${x},${y}`);
      elems.push(
        <Rect
          key={`tile-${x}-${y}`}
          x={x * c + gap}
          y={y * c + gap}
          width={tile}
          height={tile}
          rx={round}
          fill={seat == null ? THEME.boardFace : `url(#lane${seat})`}
        />,
      );
    }
  }

  // Start squares carry a star: a token standing there cannot be captured.
  START_CELLS.forEach((cell, seat) => {
    elems.push(
      <Polygon
        key={`start-star-${seat}`}
        points={star((cell.x + 0.5) * c, (cell.y + 0.52) * c, c * 0.3)}
        fill="rgba(255,255,255,0.92)"
      />,
    );
  });

  // An arrow where each colour turns off the track into its home column, and
  // faint chevrons along the column pointing at the centre.
  LANES.forEach((lane) => {
    const theme = SEAT_THEME[lane.seat];
    const [ax, ay] = lane.arrow;
    const r = c * 0.24;
    elems.push(
      <Path
        key={`arrow-${lane.seat}`}
        d={`M ${-r} ${-r * 0.9} L ${r * 0.9} 0 L ${-r} ${r * 0.9} L ${-r * 0.45} 0 Z`}
        fill={theme.base}
        transform={`translate(${(ax + 0.5) * c} ${(ay + 0.5) * c}) rotate(${lane.turn})`}
      />,
    );
    const k = c * 0.15;
    lane.cells.forEach(([x, y], index) => {
      elems.push(
        <Path
          key={`chev-${lane.seat}-${index}`}
          d={`M ${-k * 0.6} ${-k} L ${k * 0.6} 0 L ${-k * 0.6} ${k}`}
          stroke="rgba(255,255,255,0.5)"
          strokeWidth={Math.max(1, c * 0.07)}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          transform={`translate(${(x + 0.5) * c} ${(y + 0.5) * c}) rotate(${lane.turn})`}
        />,
      );
    });
  });

  // The four yards.
  const trayInset = c * 0.92;
  const traySize = 6 * c - trayInset * 2;
  const trayRound = c * 0.8;
  YARD_ORIGINS.forEach((origin, seat) => {
    const theme = SEAT_THEME[seat];
    const x = origin.x * c + gap;
    const y = origin.y * c + gap;
    const size = 6 * c - gap * 2;
    const tx = origin.x * c + trayInset;
    const ty = origin.y * c + trayInset;
    const cover = covers[seat];
    elems.push(
      <G key={`yard-${seat}`} opacity={seated[seat] ? 1 : 0.42}>
        <Rect x={x} y={y} width={size} height={size} rx={c * 0.95} fill={`url(#yard${seat})`} />
        <Rect
          x={x + c * 0.12}
          y={y + c * 0.12}
          width={size - c * 0.24}
          height={size - c * 0.24}
          rx={c * 0.85}
          fill="none"
          stroke="rgba(255,255,255,0.3)"
          strokeWidth={Math.max(1, c * 0.05)}
        />
        <Rect x={tx} y={ty + c * 0.07} width={traySize} height={traySize} rx={trayRound} fill={theme.deep} opacity={0.35} />
        <Rect x={tx} y={ty} width={traySize} height={traySize} rx={trayRound} fill="#FFFDF7" />
        {cover ? (
          <SvgImage
            href={cover}
            x={tx}
            y={ty}
            width={traySize}
            height={traySize}
            preserveAspectRatio="xMidYMid slice"
            clipPath={`url(#tray${seat})`}
          />
        ) : null}
        {cover ? <Rect x={tx} y={ty} width={traySize} height={traySize} rx={trayRound} fill="rgba(8,14,26,0.4)" /> : null}
        {HOME_POSITIONS[seat].map((spot, index) => (
          <Circle
            key={`spot-${seat}-${index}`}
            cx={(spot.x + 0.5) * c}
            cy={(spot.y + 0.5) * c}
            r={c * 0.6}
            fill={cover ? 'rgba(255,255,255,0.26)' : theme.soft}
            stroke={cover ? 'rgba(255,255,255,0.85)' : theme.base}
            strokeWidth={Math.max(1, c * 0.07)}
          />
        ))}
      </G>,
    );
  });

  // Centre: one triangle per colour, where finished tokens gather.
  const mid = 7.5 * c;
  const lo = 6 * c + gap;
  const hi = 9 * c - gap;
  const wedge = (seat: number, points: string) => (
    <Polygon
      key={`wedge-${seat}`}
      points={points}
      fill={`url(#lane${seat})`}
      stroke="rgba(255,255,255,0.85)"
      strokeWidth={Math.max(1, c * 0.06)}
      strokeLinejoin="round"
    />
  );
  elems.push(wedge(0, `${lo},${lo} ${lo},${hi} ${mid},${mid}`));
  elems.push(wedge(1, `${lo},${lo} ${hi},${lo} ${mid},${mid}`));
  elems.push(wedge(3, `${hi},${lo} ${hi},${hi} ${mid},${mid}`));
  elems.push(wedge(2, `${lo},${hi} ${hi},${hi} ${mid},${mid}`));

  return (
    <Svg width={boardSize} height={boardSize} viewBox={`0 0 ${boardSize} ${boardSize}`}>
      <Defs>
        {SEAT_THEME.map((theme, seat) => (
          <LinearGradient key={`yard-grad-${seat}`} id={`yard${seat}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={theme.light} />
            <Stop offset="0.45" stopColor={theme.base} />
            <Stop offset="1" stopColor={theme.dark} />
          </LinearGradient>
        ))}
        {SEAT_THEME.map((theme, seat) => (
          <LinearGradient key={`lane-grad-${seat}`} id={`lane${seat}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={theme.light} />
            <Stop offset="1" stopColor={theme.base} />
          </LinearGradient>
        ))}
        {YARD_ORIGINS.map((origin, seat) => (
          <ClipPath key={`tray-clip-${seat}`} id={`tray${seat}`}>
            <Rect
              x={origin.x * c + trayInset}
              y={origin.y * c + trayInset}
              width={traySize}
              height={traySize}
              rx={trayRound}
            />
          </ClipPath>
        ))}
      </Defs>
      <Rect x={0} y={0} width={boardSize} height={boardSize} fill={THEME.boardBase} />
      {elems}
    </Svg>
  );
};

const MemoBoardArt = memo(BoardArt);

export const GameBoard: React.FC<GameBoardProps> = ({ boardSize, cellSize, players, selectedPlayerCount }) => {
  // The drawing only depends on each yard's photo and whether someone sits
  // there, so the board is not redrawn on every move.
  const key = [0, 1, 2, 3]
    .map((seat) => {
      const index = getPlayerIndexForBoardSeat(seat, selectedPlayerCount);
      const player: any = index == null ? null : players[index];
      const present = Boolean(player) && player.kind !== 'open';
      return `${present ? 1 : 0}\u0001${(player && yardImageFor(player)) || ''}`;
    })
    .join('\u0002');
  const { covers, seated } = useMemo(() => {
    const rows = key.split('\u0002').map((row) => row.split('\u0001'));
    return {
      covers: rows.map((row) => row[1] || null),
      seated: rows.map((row) => row[0] === '1'),
    };
  }, [key]);
  return <MemoBoardArt boardSize={boardSize} cellSize={cellSize} covers={covers} seated={seated} />;
};
