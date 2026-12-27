import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { REACT_ART, REACT_MOTIONS, REACT_PARTS } from './reactArt';
import { motionStyle, play, takeOnce, useReduceMotion, type Frame } from '../../lib/motion';

export const REACT_TYPES = ['like', 'love', 'haha', 'wow', 'sad', 'angry'] as const;
export type ReactType = (typeof REACT_TYPES)[number];

export const REACT_LABELS: Record<string, string> = {
  like: 'Like',
  love: 'Love',
  haha: 'Haha',
  wow: 'Wow',
  sad: 'Sad',
  angry: 'Angry',
};

export const getReactLabel = (type?: string | false | null) =>
  (type && REACT_LABELS[type]) || 'Like';

export const uniquePlacedReacts = (reacts: any[] = []) =>
  REACT_TYPES.filter((key) => reacts.some((react) => react?.type === key));

type IconProps = { size?: number };

// ---- Motion -------------------------------------------------------------------
// The whole reaction: popping in (pickers), bouncing (the one just chosen).
// Same curves as the website's reaction-motion.css.
const POP_IN: Frame[] = [[0, { y: 10, s: 0.3, o: 0 }], [0.6, { y: -2, s: 1.12 }], [1, {}]];
const BOUNCE: Frame[] = [[0, {}], [0.25, { s: 1.45, r: -10 }], [0.5, { s: 0.9, r: 6 }], [0.72, { s: 1.1, r: -2 }], [1, {}]];
const POP: Frame[] = [[0, { s: 0 }], [0.6, { s: 1.25 }], [1, {}]];

/** Plays `frames` once on mount (after `delay` ms), unless motion is reduced. */
export const PopIn = ({
  children,
  delay = 0,
  frames = POP_IN,
  ms = 340,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  frames?: Frame[];
  ms?: number;
  style?: any;
}) => {
  const reduce = useReduceMotion();
  const progress = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  const moved = useMemo(() => motionStyle(progress, frames), [progress, frames]);
  useEffect(() => {
    if (reduce) {
      progress.setValue(1);
      return undefined;
    }
    return play(progress, ms, { delay });
  }, [reduce, progress, ms, delay]);
  return <Animated.View style={[style, moved]}>{children}</Animated.View>;
};

/** The reaction with its face moving: for ever with `loop`, else one round. */
const LiveReactArt = ({
  type,
  size,
  loop,
  onDone,
}: {
  type: string;
  size: number;
  loop: boolean;
  onDone?: () => void;
}) => {
  const live = REACT_PARTS[type];
  const progress = useRef(live.parts.map(() => new Animated.Value(0))).current;
  const styles = useMemo(
    () =>
      live.parts.map((part, i) => [
        StyleSheet.absoluteFill,
        { transformOrigin: `${(part.ox / 16) * 100}% ${(part.oy / 16) * 100}%` },
        motionStyle(progress[i], REACT_MOTIONS[part.motion].frames, { unit: size / 16, phase: part.phase }),
      ]),
    [live, progress, size],
  );
  useEffect(() => {
    const ms = Math.max(...live.parts.map((part) => REACT_MOTIONS[part.motion].dur * 1000));
    const stops = live.parts.map((part, i) => play(progress[i], REACT_MOTIONS[part.motion].dur * 1000, { loop }));
    const timer = loop || !onDone ? null : setTimeout(onDone, ms);
    return () => {
      stops.forEach((stop) => stop());
      if (timer) clearTimeout(timer);
    };
    // onDone is read once per round on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, progress, loop]);
  const { Base } = live;
  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      <Base size={size} />
      {live.parts.map(({ Art }, i) => (
        <Animated.View key={i} style={styles[i]}>
          <Art size={size} />
        </Animated.View>
      ))}
    </View>
  );
};

/**
 * One reaction. Still by default. `live`: its face moves while it is shown
 * (pickers). `burst`: each new number bounces it and moves its face for one
 * round (the reaction just chosen). Nothing moves when motion is reduced.
 */
export const ReactIcon = ({
  type,
  size = 28,
  live = false,
  burst = 0,
}: { type?: string | false | null; live?: boolean; burst?: number } & IconProps) => {
  const key = String(type || 'like').toLowerCase();
  const reduce = useReduceMotion();
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (burst && !reduce) setRound(burst);
  }, [burst, reduce]);
  const Art = REACT_ART[key] || REACT_ART.like;
  const canMove = !reduce && !!REACT_PARTS[key];
  if (canMove && round) {
    return (
      <PopIn key={round} frames={BOUNCE} ms={550}>
        <LiveReactArt key={key} type={key} size={size} loop={live} onDone={() => setRound(0)} />
      </PopIn>
    );
  }
  if (canMove && live) return <LiveReactArt key={key} type={key} size={size} loop />;
  return <Art size={size} />;
};

let bursts = 0;
/**
 * A number that goes up each time `chosen` changes to a reaction (0 at first),
 * for ReactIcon's `burst`. Changes in the first moments after it shows are the
 * screen loading the person's earlier reaction, so they do not count.
 */
export const useReactBurst = (chosen?: string | false | null) => {
  const shownAt = useRef(Date.now());
  const last = useRef(chosen || null);
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    const next = chosen || null;
    if (last.current === next) return;
    last.current = next;
    if (!next || Date.now() - shownAt.current < 800) return;
    bursts += 1;
    setBurst(bursts);
  }, [chosen]);
  return burst;
};

/** A reaction that bounces when it becomes the chosen one (story buttons). */
export const ChosenReactIcon = ({ type, chosen, size = 28 }: { type: string; chosen: boolean; size?: number }) => {
  const burst = useReactBurst(chosen ? type : null);
  return <ReactIcon type={type} size={size} burst={burst} />;
};

/** The like of a video: `off` while not liked; bounces when it is liked. */
export const LikeReactIcon = ({ liked, size = 26, off }: { liked: boolean; size?: number; off: React.ReactNode }) => {
  const burst = useReactBurst(liked ? 'like' : null);
  return liked ? <ReactIcon type="like" size={size} burst={burst} /> : <>{off}</>;
};

// Chat saves a message reaction as an emoji. These are the ones Connect has its
// own drawing for (same list as the website); any other emoji shows as it is.
const EMOJI_REACTS: Record<string, string> = {
  '👍': 'like',
  '❤': 'love',
  '😂': 'haha',
  '😆': 'haha',
  '😮': 'wow',
  '😲': 'wow',
  '😢': 'sad',
  '😡': 'angry',
  '😠': 'angry',
  '🥰': 'adore',
  '😍': 'inlove',
  '😘': 'kissing',
  '🔥': 'fire',
  '💋': 'lips',
};

export const reactOfEmoji = (emoji: string) => EMOJI_REACTS[String(emoji || '').replace(/\uFE0F/g, '')] || null;

/**
 * A chat reaction. `live`: the face moves while shown (the picker). `fresh`:
 * it just came, so it pops in and moves for one round.
 */
export const EmojiReact = ({
  emoji,
  size = 18,
  live = false,
  fresh = false,
  freshKey,
}: { emoji: string; live?: boolean; fresh?: boolean; freshKey?: string } & IconProps) => {
  const type = reactOfEmoji(emoji);
  // Moves only the first time it shows, even if a list draws it again.
  const [burst] = useState(() => (fresh && (!freshKey || takeOnce(freshKey)) ? (bursts += 1) : 0));
  const art = type ? (
    <ReactIcon type={type} size={size} live={live} burst={burst} />
  ) : (
    <Text style={{ fontSize: size * 0.8, lineHeight: size }}>{emoji}</Text>
  );
  return burst ? <PopIn frames={POP} ms={360}>{art}</PopIn> : art;
};

export const CurrentReactIcon = ({ reactType, size = 18 }: { reactType?: string | false | null; size?: number }) => {
  const burst = useReactBurst(reactType);
  return <ReactIcon type={reactType || 'like'} size={size} burst={burst} />;
};

/** The reactions under a post; ones added while it is on screen pop in. */
export const PlacedReactIcons = ({ placedReacts = [] }: { placedReacts?: string[] }) => {
  const first = useRef<Set<string> | null>(null);
  if (first.current === null) first.current = new Set(placedReacts);
  return (
    <View style={styles.placedRow}>
      {REACT_TYPES.filter((key) => placedReacts.includes(key)).map((key) =>
        first.current!.has(key) ? (
          <View key={key} style={styles.placedIcon}>
            <ReactIcon type={key} size={20} />
          </View>
        ) : (
          <PopIn key={key} frames={POP} ms={360} style={styles.placedIcon}>
            <ReactIcon type={key} size={20} />
          </PopIn>
        ),
      )}
    </View>
  );
};

/** The six reactions in a row; they pop in one after another, their faces moving. */
export const ReactPicker = ({
  reactType,
  onSelect,
  backgroundColor,
  borderColor,
}: {
  reactType?: string | false | null;
  onSelect: (type: string) => void;
  backgroundColor: string;
  borderColor: string;
}) => (
  <View style={[styles.picker, { backgroundColor, borderColor }]}>
    {REACT_TYPES.map((key, index) => (
      <TouchableOpacity
        key={key}
        onPress={() => onSelect(key)}
        style={[styles.pickerCell, reactType === key && styles.pickerCellActive]}
        activeOpacity={0.75}
        accessibilityLabel={REACT_LABELS[key]}
      >
        <PopIn delay={index * 35}>
          <ReactIcon type={key} size={28} live />
        </PopIn>
      </TouchableOpacity>
    ))}
  </View>
);

const styles = StyleSheet.create({
  placedRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  placedIcon: {
    width: 20,
    height: 30,
    marginRight: -3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
  },
  pickerCell: {
    width: 34,
    height: 34,
    padding: 3,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickerCellActive: {
    backgroundColor: 'rgba(7, 144, 176, 0.12)',
  },
});
