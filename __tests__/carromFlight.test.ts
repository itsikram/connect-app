/**
 * From a shot of physics.js to what the phone animates: the times and places
 * given to `interpolate`, and the aim that starts it.
 */
import { Animated } from 'react-native';
import { aimFrom, createAimSender, createAimStore, stepAlong } from '../src/lib/carrom/aim';
import { flightOf, MOST_POINTS, onScreen, pathOf } from '../src/lib/carrom/flight';
import { SIZE, isFree, openingPieces, placeAt, shotProblem, simulate } from '../src/lib/carrom/physics';
import { soundFor } from '../src/lib/carrom/sounds';

const VIEW = { unit: 0.35, turned: false };
const rises = (times: number[]) => times.every((time, i) => i === 0 || time > times[i - 1]);
const BREAK = { x: 500, dx: 137, dy: -9999, power: 1000 };

describe('a track becomes a path', () => {
  test('a track of one point works', () => {
    expect(pathOf([40, 100, 200], VIEW)).toEqual({ times: [40, 41], xs: [35, 35], ys: [70, 70] });
  });

  test('times that stand still or go back are left out', () => {
    const { times, xs } = pathOf([0, 0, 0, 10, 100, 0, 10, 300, 0, 9, 0, 0, 30, 400, 90], { unit: 1, turned: false });
    expect(times).toEqual([0, 10, 30]);
    expect(xs).toEqual([0, 100, 400]);
  });

  test('points on a straight and steady way go, corners stay', () => {
    const track: number[] = [];
    for (let i = 0; i <= 100; i += 1) track.push(i * 10, i < 50 ? i * 10 : 500, i < 50 ? 0 : (i - 50) * 10);
    const { times, xs, ys } = pathOf(track, { unit: 1, turned: false });
    expect(times.length).toBeLessThan(6);
    expect(times).toContain(500);
    expect([xs[0], ys[0]]).toEqual([0, 0]);
    expect([xs[xs.length - 1], ys[ys.length - 1]]).toEqual([500, 500]);
  });

  test('a restless track is thinned out to the limit and keeps its ends', () => {
    const track: number[] = [];
    for (let i = 0; i < 900; i += 1) track.push(i * 8, 500 + (i % 2 ? 20 + (i % 37) : -20), i);
    const { times, xs, ys } = pathOf(track, { unit: 1, turned: false });
    expect(times.length).toBeLessThanOrEqual(MOST_POINTS);
    expect(rises(times)).toBe(true);
    expect(times[0]).toBe(0);
    expect(times[times.length - 1]).toBe(899 * 8);
    expect(xs).toHaveLength(times.length);
    expect(ys[ys.length - 1]).toBe(899);
  });

  test('turned for the player at the top', () => {
    expect(onScreen(200, 842, { unit: 1, turned: true })).toEqual([800, 158]);
    expect(pathOf([0, 200, 842, 10, 300, 842], { unit: 1, turned: true }).xs).toEqual([800, 700]);
  });
});

describe('the whole opening shot', () => {
  [false, true].forEach((turned) =>
    test(`every body is where the physics has it, all the time${turned ? ', turned' : ''}`, () => {
      const view = { unit: 0.35, turned };
      const sim = simulate(openingPieces(), BREAK, 0, { record: true });
      const clock = new Animated.Value(0);
      const { motions } = flightOf(sim, clock, view);
      expect(Object.keys(motions).length).toBeGreaterThan(5);
      expect(Object.keys(motions)).toEqual(Object.keys(sim.tracks));
      let worst = 0;
      for (let time = 0; time <= sim.duration; time += 16) {
        clock.setValue(time);
        Object.entries(sim.tracks).forEach(([key, track]) => {
          if (time > track[track.length - 3]) return;
          const spot = placeAt(track, time);
          const [x, y] = onScreen(spot.x, spot.y, view);
          const motion = motions[Number(key)] as any;
          worst = Math.max(worst, Math.hypot(motion.x.__getValue() - x, motion.y.__getValue() - y));
        });
      }
      expect(worst).toBeLessThan(0.6); // points on the screen
    }),
  );

  test('a pocketed piece goes to the middle of the pocket, shrinks and is gone', () => {
    const sim = { tracks: { 1: [100, 900, 100, 180, 975, 25] }, events: [{ t: 180, type: 'pocket', a: 1, b: null, speed: 400, x: 964, y: 36 }] } as any;
    const clock = new Animated.Value(0);
    const { motions, falls } = flightOf(sim, clock, { unit: 1, turned: false });
    const now = (one: any) => one.__getValue();
    expect([now(motions[1].x), now(motions[1].scale), now(motions[1].opacity)]).toEqual([900, 1, 1]);
    expect(now(falls[0].opacity)).toBe(0);
    clock.setValue(190);
    expect(now(falls[0].opacity)).toBeGreaterThan(0.5);
    clock.setValue(400);
    expect([now(motions[1].x), now(motions[1].y)]).toEqual([964, 36]);
    expect(now(motions[1].scale)).toBeCloseTo(0.3);
    expect([now(motions[1].opacity), now(falls[0].opacity)]).toEqual([0, 0]);
    expect(falls[0]).toMatchObject({ x: 964, y: 36 });
  });
});

describe('aiming', () => {
  const pull = (dx: number, dy: number, turned = false) => aimFrom({ dx, dy, width: 300, turned });

  test('the shot goes the other way, in whole numbers', () => {
    const aim = pull(30, 50)!;
    expect(aim.dx).toBeLessThan(0);
    expect(aim.dy).toBeLessThan(0);
    expect([aim.dx, aim.dy, aim.power].every(Number.isInteger)).toBe(true);
    expect(aim.dy / aim.dx).toBeCloseTo(50 / 30, 2);
    expect(shotProblem(openingPieces(), 0, { x: 500, ...aim })).toBeNull();
  });

  test('0.42 of the width is full power, and less than 6% of that no shot', () => {
    expect(pull(0, 63)!.power).toBe(500);
    expect(pull(0, 126)!.power).toBe(1000);
    expect(pull(0, 290)!.power).toBe(1000);
    expect(pull(0, 7)).toBeNull();
    expect(pull(0, 0)).toBeNull();
  });

  test('the player at the top pulls the same way on a turned board', () => {
    const aim = pull(30, 50, true)!;
    expect(aim.dx).toBeGreaterThan(0);
    expect(aim.dy).toBeGreaterThan(0);
    // Pass & play with the board standing still: the top player pulls up.
    expect(pull(0, -50)!.dy).toBeGreaterThan(0);
  });

  test('a pull forwards shoots back at a piece behind the own line', () => {
    const aim = pull(20, -50)!;
    expect(aim.dy).toBeGreaterThan(0);
    expect(aim.dx).toBeLessThan(0);
    expect(shotProblem(openingPieces(), 0, { x: 500, ...aim })).toBeNull();
    // The same for the player at the top, and along the line for both.
    expect(pull(20, -50, true)!.dy).toBeLessThan(0);
    expect(shotProblem(openingPieces(), 1, { x: 500, ...pull(20, -50, true)! })).toBeNull();
    expect(shotProblem(openingPieces(), 0, { x: 500, ...pull(60, 0)! })).toBeNull();
  });

  test('a step on the line jumps over a piece and stops at the end', () => {
    const pieces: any[] = [[500, 500], [400, 842], ...Array(17).fill(null)];
    const beside = stepAlong(pieces, 0, 340, 30);
    const over = stepAlong(pieces, 0, beside, 30);
    expect(beside).toBeLessThan(400);
    expect(over).toBeGreaterThan(400);
    expect([beside, over].every((x) => isFree(pieces, 0, x))).toBe(true);
    expect(stepAlong(pieces, 0, over, -30)).toBe(beside);
    expect(stepAlong(pieces, 0, 796, 30)).toBe(796);
    expect(stepAlong(pieces, 0, 204, -30)).toBe(204);
    expect(stepAlong(pieces, 0, 780, 30)).toBe(796);
  });

  test('the other phone gets the aim now and then, and always the last one', () => {
    jest.useFakeTimers();
    const sent: any[] = [];
    const sender = createAimSender((view) => sent.push(view.x));
    const move = (x: number) => sender.push({ x, aim: null, mine: true });
    move(1);
    move(2);
    move(3);
    expect(sent).toEqual([1]);
    jest.advanceTimersByTime(90);
    expect(sent).toEqual([1, 3]);
    // Nothing new: the last one goes once more, in case it got lost.
    jest.advanceTimersByTime(2000);
    expect(sent).toEqual([1, 3, 3]);
    move(4);
    move(5);
    sender.stop(); // the shot is off
    jest.advanceTimersByTime(500);
    expect(sent).toEqual([1, 3, 3, 4]);
    jest.useRealTimers();
  });

  test('the store tells only about changes', () => {
    const store = createAimStore();
    const told = jest.fn();
    const stop = store.subscribe(told);
    store.set({ x: SIZE / 2 });
    expect(told).not.toHaveBeenCalled();
    store.set({ x: 300 });
    expect(told).toHaveBeenCalledTimes(1);
    stop();
    store.set({ x: 400 });
    expect(told).toHaveBeenCalledTimes(1);
  });
});

test('what is heard', () => {
  const who = { me: 0, withPerson: true };
  expect(soundFor('shot', { shot: { power: 1000 } }, who)).toEqual(['strike_hard', 1]);
  expect(soundFor('shot', { shot: { power: 200 } }, who)![0]).toBe('strike');
  expect(soundFor('hit', { speed: 26 }, who)![1]).toBeCloseTo(0.17, 2);
  // Softer and harder touches are recordings of their own, and a whole rack is one crack.
  expect([100, 900, 2500].map((speed) => soundFor('hit', { speed, count: 1 }, who)![0])).toEqual(['hit_soft', 'hit', 'hit_hard']);
  expect(soundFor('hit', { speed: 2500, count: 20 }, who)![0]).toBe('break');
  expect(soundFor('wall', { speed: 9000 }, who)).toEqual(['wall', 1]);
  expect(soundFor('pocket', { kind: 'q' }, who)).toEqual(['queen', 1]);
  expect(soundFor('pocket', { kind: 's' }, who)).toEqual(['pocket', 0.74]);
  expect(soundFor('outcome', { outcome: { foul: null, queen: 'covered', winner: null } }, who)).toEqual(['cover', 1]);
  expect(soundFor('outcome', { outcome: { foul: null, queen: 'covered', winner: 0 } }, who)).toBeNull();
  expect(soundFor('outcome', { outcome: { foul: 'striker' } }, who)).toEqual(['foul', 1]);
  expect(soundFor('turn', { seat: 0, again: false }, who)).toEqual(['turn', 1]);
  expect(soundFor('turn', { seat: 0, again: false }, { ...who, withPerson: false })).toBeNull();
  expect(soundFor('rematch_offer', { seat: 0 }, who)).toBeNull();
});
