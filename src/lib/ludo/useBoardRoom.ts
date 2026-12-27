import { useMemo, useState } from 'react';
import { useWindowDimensions, type LayoutChangeEvent } from 'react-native';

const HEADER = 60; // until the page is measured

/**
 * The room for a square board on a game page that never scrolls: the height of
 * the page, less what stands above and below the board. All three are measured
 * (give each `on` to its view), so a banner or large system text makes the
 * board a little smaller instead of pushing something off the screen.
 */
export const useBoardRoom = () => {
  const window = useWindowDimensions();
  const [area, setArea] = useState({ width: window.width, height: window.height - HEADER });
  const [parts, setParts] = useState<{ above?: number; below?: number }>({});
  const on = useMemo(() => {
    const part =
      (key: 'above' | 'below') =>
      ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
        const height = Math.ceil(layout.height);
        setParts((now) => (now[key] === height ? now : { ...now, [key]: height }));
      };
    return {
      page: ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
        setArea((now) => (now.width === layout.width && now.height === layout.height ? now : { width: layout.width, height: layout.height })),
      above: part('above'),
      below: part('below'),
    };
  }, []);
  /** Height left for the board. `guess` stands in for a part that isn't measured yet. */
  const heightLeft = (guess: { above: number; below: number }, spacing: number) =>
    area.height - (parts.above ?? guess.above) - (parts.below ?? guess.below) - spacing;
  return { width: area.width, height: area.height, on, heightLeft };
};
