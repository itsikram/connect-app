import React from 'react';
import { Animated, AppState, Easing, StyleSheet, View } from 'react-native';
import { useReduceMotion } from './glass/motion';
import {
  BALL_R,
  BALL_ROOM,
  Ball,
  Comet,
  FAR,
  Face,
  LETTERS,
  LINK_WIDTH,
  LinkBar,
  MAIN,
  PaleRing,
  Ring,
  SIGNAL,
  STUB,
  Shine,
  Signal,
  Trail,
  Word,
} from './logo/logoArt';
import {
  BUSY_INTRO_S,
  BUSY_LOOP,
  BUSY_LOOP_S,
  INTRO,
  INTRO_S,
  LOOP,
  LOOP_S,
  SWEEP_FROM,
  TO_FAR,
  TO_STUB,
  type Track,
} from './logo/logoMotion';

interface AnimatedLogoProps {
  size?: number;
  /** False while the logo is out of view, so the loop does not use battery. */
  active?: boolean;
  /** Plays the entrance every time this logo appears, not once per app start. */
  replay?: boolean;
  /** Loading screens: the ring spins and the movement repeats without a rest. */
  busy?: boolean;
}

const REST_MS = 1200;

// Every tab has its own header; their entrance plays once per app start.
let introPlayed = false;

const follow = (value: Animated.Value, track: Track, unit = 1) =>
  value.interpolate({
    inputRange: track.inputRange,
    outputRange: unit === 1 ? track.outputRange : track.outputRange.map(v => v * unit),
    extrapolate: 'clamp',
  });

const turn = (value: Animated.Value, track: Track, toDegrees = (v: number) => v) =>
  value.interpolate({
    inputRange: track.inputRange,
    outputRange: track.outputRange.map(v => `${toDegrees(v)}deg`),
    extrapolate: 'clamp',
  });

/** Everything that only moves during the entrance. */
const introStyles = (intro: Animated.Value, u: number) => ({
  face: {
    opacity: follow(intro, INTRO.faceOpacity),
    transform: [{ scale: follow(intro, INTRO.faceScale) }],
  },
  ring: { opacity: follow(intro, INTRO.ringOpacity) },
  // The loading ring fades in while its trail spins up.
  busyRing: {
    opacity: follow(intro, INTRO.faceOpacity),
    transform: [
      { rotate: intro.interpolate({ inputRange: [0, 1], outputRange: ['-360deg', '0deg'] }) },
    ],
  },
  comet: {
    opacity: follow(intro, INTRO.cometOpacity),
    transform: [{ rotate: turn(intro, INTRO.cometRotate) }],
  },
  recoilX: follow(intro, INTRO.recoilX, u),
  recoilY: follow(intro, INTRO.recoilY, u),
  mainOpacity: follow(intro, INTRO.mainOpacity),
  mainScale: follow(intro, INTRO.mainScale),
  farOpacity: follow(intro, INTRO.farOpacity),
  farX: follow(intro, INTRO.farX, u),
  farY: follow(intro, INTRO.farY, u),
  farScale: follow(intro, INTRO.farScale),
  link: {
    opacity: follow(intro, INTRO.linkOpacity),
    transform: [{ scaleX: follow(intro, INTRO.linkScale) }],
  },
  stub: {
    opacity: follow(intro, INTRO.stubOpacity),
    transform: [{ scaleX: follow(intro, INTRO.stubScale) }],
  },
  ripple: {
    opacity: follow(intro, INTRO.rippleOpacity),
    transform: [{ scale: follow(intro, INTRO.rippleScale) }],
  },
  letters: INTRO.letters.map(letter => ({
    opacity: follow(intro, letter.opacity),
    transform: [{ translateY: follow(intro, letter.y, u) }],
  })),
  shineX: follow(intro, INTRO.shine, u),
});

/** The movement that repeats: signals between the dots, ripples, light. */
const loopStyles = (loop: Animated.Value, u: number, busy: boolean) => {
  const track = busy ? BUSY_LOOP : LOOP;
  const run = (signal: { x: Track; opacity: Track }) => ({
    opacity: follow(loop, signal.opacity),
    transform: [{ translateX: follow(loop, signal.x, u) }],
  });
  const ripple = (r: { scale: Track; opacity: Track }) => ({
    opacity: follow(loop, r.opacity),
    transform: [{ scale: follow(loop, r.scale) }],
  });
  return {
    mainBeat: follow(loop, track.mainBeat),
    farBeat: follow(loop, track.farBeat),
    signalOut: run(track.signalOut),
    signalBack: run(track.signalBack),
    signalStub: run(track.signalStub),
    farRipple: ripple(track.farRipple),
    mainRipple: ripple(track.mainRipple),
    stubRipple: ripple(track.stubRipple),
    float: follow(loop, track.float, u),
    sway: turn(loop, track.sway),
    shimmer: track.shimmer,
    trail: { transform: [{ rotate: turn(loop, track.trail) }] },
    comet: {
      opacity: follow(loop, track.cometOpacity),
      transform: [{ rotate: turn(loop, track.cometRotate) }],
    },
  };
};

/**
 * The animated Connect logo. Entrance: light draws the ring, the first dot pops
 * in and throws out the second, the name rises letter by letter. Then the dots
 * keep sending each other signals; while loading, the ring spins as well.
 *
 * Only transforms and opacity move, all on the native driver, so it stays
 * smooth while the app itself is busy.
 */
const AnimatedLogo: React.FC<AnimatedLogoProps> = ({
  size = 40,
  active = true,
  replay = false,
  busy = false,
}) => {
  const reduceMotion = useReduceMotion();
  const ownIntro = replay || busy;
  const ownIntroPlayed = React.useRef(false);
  const [hasIntro] = React.useState(!introPlayed || ownIntro);
  const intro = React.useRef(new Animated.Value(hasIntro ? 0 : 1)).current;
  const loop = React.useRef(new Animated.Value(0)).current;
  const [foreground, setForeground] = React.useState(
    AppState.currentState !== 'background',
  );

  React.useEffect(() => {
    const subscription = AppState.addEventListener('change', state =>
      setForeground(state === 'active'),
    );
    return () => subscription?.remove?.();
  }, []);

  React.useEffect(() => {
    const rest = busy ? 0 : REST_MS;
    const introDone = () =>
      ownIntro ? ownIntroPlayed.current : introPlayed;
    const markIntroDone = () => {
      if (ownIntro) ownIntroPlayed.current = true;
      else introPlayed = true;
    };

    if (reduceMotion) {
      markIntroDone();
      intro.setValue(1);
      loop.setValue(0);
      return undefined;
    }
    if (!active || !foreground) return undefined;

    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const runLoop = () => {
      loop.setValue(0);
      const turnOnce = {
        toValue: 1,
        duration: (busy ? BUSY_LOOP_S : LOOP_S) * 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      };
      // While loading, the native side repeats by itself: a busy app cannot make
      // the spinner stutter. Without the native driver it ends after one turn
      // and starts again below.
      Animated.timing(
        loop,
        busy ? { ...turnOnce, iterations: -1 } : turnOnce,
      ).start(({ finished }) => {
        if (finished && !stopped) timer = setTimeout(runLoop, rest);
      });
    };

    if (introDone()) {
      intro.setValue(1);
      timer = setTimeout(runLoop, rest);
    } else {
      markIntroDone();
      Animated.timing(intro, {
        toValue: 1,
        duration: (busy ? BUSY_INTRO_S : INTRO_S) * 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && !stopped) timer = setTimeout(runLoop, busy ? 0 : 400);
      });
    }

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      intro.stopAnimation();
      loop.stopAnimation();
      // Never leave a half-drawn logo behind.
      intro.setValue(1);
      loop.setValue(0);
    };
  }, [active, busy, foreground, intro, loop, ownIntro, reduceMotion]);

  const u = size / 100;
  const enter = React.useMemo(() => introStyles(intro, u), [intro, u]);
  const live = React.useMemo(() => loopStyles(loop, u, busy), [loop, u, busy]);

  const full = [styles.piece, { width: size, height: size }];

  const circle = (at: { x: number; y: number }, r: number) => ({
    left: (at.x - r) * u,
    top: (at.y - r) * u,
    width: r * 2 * u,
    height: r * 2 * u,
    borderRadius: r * u,
  });

  // The ring as light draws it: a half window turns while the ring inside it is
  // turned back, so its colours stay still. Two of them make the whole circle;
  // the second is a pixel wider, or a hairline would show where they meet.
  const sweepHalf = (side: 'right' | 'left') => {
    const track = side === 'right' ? INTRO.firstHalf : INTRO.secondHalf;
    const half = {
      left: side === 'right' ? size / 2 : 0,
      width: side === 'right' ? size / 2 : size / 2 + 1,
      height: size,
    };
    const back = { left: side === 'right' ? -size / 2 : 0 };
    return (
      <Animated.View
        style={[
          styles.piece,
          styles.window,
          half,
          side === 'left' && { opacity: follow(intro, INTRO.secondOpacity) },
        ]}
      >
        <Animated.View
          style={[full, back, { transform: [{ rotate: turn(intro, track) }] }]}
        >
          <View style={[styles.piece, styles.window, half]}>
            <Animated.View
              style={[
                full,
                back,
                { transform: [{ rotate: turn(intro, track, a => -a - SWEEP_FROM) }] },
              ]}
            >
              <Ring size={size} />
            </Animated.View>
          </View>
        </Animated.View>
      </Animated.View>
    );
  };

  // Twice as long as the line and centred on the main dot, with only the outer
  // half painted: scaling it then grows the line outwards from that dot.
  const link = (
    to: typeof TO_FAR,
    grow: typeof enter.link,
    signals: Array<{ style: typeof live.signalOut; reverse?: boolean }>,
    open = false,
  ) => {
    const reach = (to.length + LINK_WIDTH / 2) * u;
    const half = { left: reach, width: reach, height: LINK_WIDTH * u };
    return (
      <View
        style={[
          styles.piece,
          {
            left: MAIN.x * u - reach,
            top: (MAIN.y - LINK_WIDTH / 2) * u,
            width: reach * 2,
            height: LINK_WIDTH * u,
            transform: [{ rotate: `${to.angle}deg` }],
          },
        ]}
      >
        <Animated.View style={[StyleSheet.absoluteFill, grow]}>
          <View style={[styles.piece, half]}>
            <LinkBar length={to.length} open={open} unit={u} />
          </View>
        </Animated.View>
        <View
          style={[styles.piece, styles.window, half, { borderRadius: (LINK_WIDTH / 2) * u }]}
        >
          {signals.map(({ style, reverse }, i) => (
            <Animated.View
              key={i}
              style={[
                styles.piece,
                {
                  left: (-SIGNAL.width / 2) * u,
                  top: ((LINK_WIDTH - SIGNAL.height) / 2) * u,
                },
                style,
              ]}
            >
              <View style={reverse && styles.reverse}>
                <Signal unit={u} />
              </View>
            </Animated.View>
          ))}
        </View>
      </View>
    );
  };

  // The light in the name: windows that slide over a brighter copy, which slides
  // the other way and so stays in place. The narrow one adds a bright middle.
  const shimmer = (width: number, opacity: number) => {
    const at = {
      inputRange: live.shimmer.inputRange,
      outputRange: live.shimmer.outputRange.map(x => x - width / 2),
    };
    return (
      <Animated.View
        style={[
          styles.piece,
          styles.window,
          {
            top: 56 * u,
            width: width * u,
            height: 24 * u,
            opacity,
            transform: [{ translateX: follow(loop, at, u) }],
          },
        ]}
      >
        <Animated.View
          style={[full, { top: -56 * u, transform: [{ translateX: follow(loop, at, -u) }] }]}
        >
          <Word size={size} color="#58d8f0" />
        </Animated.View>
      </Animated.View>
    );
  };

  return (
    <View
      testID="animated-logo"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.window, { width: size, height: size, borderRadius: size / 2 }]}
    >
      <Animated.View style={[full, enter.face]}>
        <Face size={size} />
      </Animated.View>

      {busy ? (
        <Animated.View style={[full, enter.busyRing]}>
          <PaleRing size={size} />
          <Animated.View style={[full, live.trail]}>
            <Trail size={size} />
          </Animated.View>
        </Animated.View>
      ) : (
        <>
          {hasIntro ? (
            <Animated.View
              style={[
                full,
                {
                  opacity: follow(intro, INTRO.sweepOpacity),
                  transform: [{ rotate: `${SWEEP_FROM}deg` }],
                },
              ]}
            >
              {sweepHalf('right')}
              {sweepHalf('left')}
            </Animated.View>
          ) : null}
          <Animated.View style={[full, enter.ring]}>
            <Ring size={size} />
          </Animated.View>
          {hasIntro ? (
            <Animated.View style={[full, enter.comet]}>
              <Comet size={size} />
            </Animated.View>
          ) : null}
          <Animated.View style={[full, live.comet]}>
            <Comet size={size} width={3} />
          </Animated.View>
        </>
      )}

      <Animated.View
        style={[
          full,
          {
            transform: [
              { translateX: enter.recoilX },
              { translateY: Animated.add(enter.recoilY, live.float) },
              { rotate: live.sway },
            ],
          },
        ]}
      >
        {busy ? null : (
          <Animated.View
            style={[styles.piece, styles.ripple, circle(STUB, 2.4), live.stubRipple]}
          />
        )}
        <Animated.View style={[styles.piece, styles.ripple, circle(FAR, BALL_R), live.farRipple]} />
        <Animated.View style={[styles.piece, styles.ripple, circle(MAIN, BALL_R), live.mainRipple]} />
        {hasIntro ? (
          <Animated.View style={[styles.piece, styles.ripple, circle(FAR, BALL_R), enter.ripple]} />
        ) : null}
        {link(TO_STUB, enter.stub, busy ? [] : [{ style: live.signalStub }], true)}
        {link(TO_FAR, enter.link, [
          { style: live.signalOut },
          { style: live.signalBack, reverse: true },
        ])}
        <Animated.View
          style={[
            styles.piece,
            circle(FAR, BALL_R * BALL_ROOM),
            {
              opacity: enter.farOpacity,
              transform: [
                { translateX: enter.farX },
                { translateY: enter.farY },
                { scale: Animated.multiply(enter.farScale, live.farBeat) },
              ],
            },
          ]}
        >
          <Ball size={BALL_R * BALL_ROOM * 2 * u} />
        </Animated.View>
        <Animated.View
          style={[
            styles.piece,
            circle(MAIN, BALL_R * BALL_ROOM),
            {
              opacity: enter.mainOpacity,
              transform: [{ scale: Animated.multiply(enter.mainScale, live.mainBeat) }],
            },
          ]}
        >
          <Ball size={BALL_R * BALL_ROOM * 2 * u} />
        </Animated.View>
      </Animated.View>

      {hasIntro ? (
        // Cut off just under the name, so the letters rise from behind its line.
        <View style={[styles.piece, styles.window, { width: size, height: 75.6 * u }]}>
          {LETTERS.map((_, i) => (
            <Animated.View key={i} style={[full, enter.letters[i]]}>
              <Word size={size} letter={i} />
            </Animated.View>
          ))}
        </View>
      ) : (
        <View style={full}>
          <Word size={size} />
        </View>
      )}
      {shimmer(26, 0.45)}
      {shimmer(12, 1)}

      {hasIntro ? (
        <Animated.View
          style={[
            styles.piece,
            {
              top: -20 * u,
              width: 30 * u,
              height: 140 * u,
              transform: [{ translateX: enter.shineX }, { rotate: '20deg' }],
            },
          ]}
        >
          <Shine width={30 * u} height={140 * u} />
        </Animated.View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  piece: { position: 'absolute', left: 0, top: 0 },
  window: { overflow: 'hidden' },
  ripple: { borderWidth: 1, borderColor: '#12C8EA' },
  reverse: { transform: [{ scaleX: -1 }] },
});

export default AnimatedLogo;
