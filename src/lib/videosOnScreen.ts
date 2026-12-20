import { Dimensions } from 'react-native';

/**
 * Tells the post videos on a page which of them may have a player, and when
 * one has been scrolled away. Works in any list or scroll view: it looks at
 * where each video is, a few times a second, and only while there is one.
 *
 * A player lives only while its video is on screen. On Android a video that is
 * made ready off screen, or whose view goes away under it (scrolled off, other
 * screen open), moves to another drawing surface, and a paused video is black
 * after that. For the same reason a player gets its video only after its view
 * is there.
 */

const CHECK_MS = 250;
/** Phones can only decode a handful of videos at once, small ones fewer. */
const MAX_PLAYERS = 4;

export type WatchedVideo = {
  measure: (found: (top: number, height: number) => void) => void;
  /** Its screen is the one open. */
  focused: boolean;
  /** Someone pressed play on it. */
  started: boolean;
  fullscreen: boolean;
  setLive: (live: boolean) => void;
  leftScreen: () => void;
};

type Place = { top: number; height: number; moving: boolean };

const places = new Map<WatchedVideo, Place | null>();
let live = new Set<WatchedVideo>();
let timer: ReturnType<typeof setInterval> | null = null;

const shownHeight = ({ top, height }: Place, screen: number) =>
  Math.min(top + height, screen) - Math.max(top, 0);

/** The videos that may have a player now, the most wanted first. */
const pickLive = (screen: number) =>
  [...places]
    .filter(([video, place]) => {
      if (video.fullscreen) return true;
      if (!video.focused || !place || shownHeight(place, screen) <= 0) return false;
      // Rushing past: setting up a player now would only make the scroll stutter
      return live.has(video) || video.started || !place.moving;
    })
    .map(([video, place]) => ({
      video,
      rank: video.fullscreen ? 0 : video.started ? 1 : 2,
      shown: place ? shownHeight(place, screen) : 0,
    }))
    .sort((a, b) => a.rank - b.rank || b.shown - a.shown)
    .slice(0, MAX_PLAYERS)
    .map(({ video }) => video);

const check = () => {
  const screen = Dimensions.get('window').height;
  places.forEach((before, video) => {
    video.measure((top, height) => {
      if (!places.has(video)) return;
      const moving = !before || Math.abs(top - before.top) > screen / 2;
      places.set(video, { top, height, moving });
    });
  });

  live = new Set(pickLive(screen));
  places.forEach((place, video) => {
    video.setLive(live.has(video));
    if (video.fullscreen) return;
    const leaving = place && shownHeight(place, screen) < place.height * 0.2;
    if (!video.focused || leaving) video.leftScreen();
  });
};

/** Returns a function that stops watching. */
export const watchVideo = (video: WatchedVideo) => {
  places.set(video, null);
  if (!timer) timer = setInterval(check, CHECK_MS);
  return () => {
    places.delete(video);
    live.delete(video);
    if (!places.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
};
