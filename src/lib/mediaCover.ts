/**
 * Cover art for the player in the notification bar and on the lock screen: the
 * track's thumbnail as a clean square, with Connect's logo in the corner. Drawn
 * on the phone, so it also works offline. The website draws the same cover
 * (web/src/utils/mediaCover.js).
 */
import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import type { SkImage } from '@shopify/react-native-skia';
import { COVER_BADGE_PNG } from './coverBadge';
import {
  isVideo,
  pictureOnPhone,
  savePicture,
  saveThumbnail,
  thumbnailOnPhone,
} from './mediaThumbnails';
import { keyFor } from './urlKey';

const SIZE = 512;
// Small and low enough to fall outside the wide strip that newer Android
// versions cut from the middle, instead of showing there half.
const BADGE = 108;
const BADGE_MARGIN = 20;
const GRID = 48;
const DARK = 26;

type Area = { x: number; y: number; width: number; height: number };

/**
 * Where the picture is in a thumbnail, without black bars, as fractions.
 * `pixels` is the thumbnail squeezed into GRID x GRID pixels of four bytes.
 */
export function pictureArea(pixels: ArrayLike<number>): Area {
  const isDark = (x: number, y: number) => {
    const i = (y * GRID + x) * 4;
    return Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) <= DARK;
  };
  // Bars come in pairs, so the thinner of the two sides counts.
  const bar = (lineIsDark: (line: number) => boolean) => {
    let first = 0;
    let last = 0;
    while (first < GRID && lineIsDark(first)) first += 1;
    while (last < GRID && lineIsDark(GRID - 1 - last)) last += 1;
    const size = Math.min(first, last);
    // More than this is a dark picture. One line extra for the blurred edge.
    return size === 0 || size > GRID * 0.35 ? 0 : (size + 1) / GRID;
  };
  const cells = Array.from({ length: GRID }, (_, i) => i);
  const top = bar(y => cells.every(x => isDark(x, y)));
  const left = bar(x => cells.every(y => isDark(x, y)));
  return { x: left, y: top, width: 1 - 2 * left, height: 1 - 2 * top };
}

/** The square to show: the middle, or the upper part of a tall picture. */
export function squareIn(area: Area, width: number, height: number) {
  const w = area.width * width;
  const h = area.height * height;
  const size = Math.min(w, h);
  return {
    x: area.x * width + (w - size) / 2,
    y: area.y * height + (h - size) * (h > w ? 0.35 : 0.5),
    size,
  };
}

/** The cover as a JPEG in base64. Without a picture: Connect's logo alone. */
export function drawCover(skia: typeof import('@shopify/react-native-skia'), picture: SkImage | null) {
  const { Skia, AlphaType, BlurStyle, ColorType, FilterMode, ImageFormat, MipmapMode, TileMode } = skia;
  const surface = Skia.Surface.Make(SIZE, SIZE);
  const badge = Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(COVER_BADGE_PNG));
  if (!surface || !badge) throw new Error('Could not draw the cover');
  const canvas = surface.getCanvas();
  const whole = Skia.XYWHRect(0, 0, SIZE, SIZE);
  const fade = (from: number, colors: [string, string]) => {
    const paint = Skia.Paint();
    paint.setShader(
      Skia.Shader.MakeLinearGradient(
        Skia.Point(0, from),
        Skia.Point(0, SIZE),
        colors.map(color => Skia.Color(color)),
        null,
        TileMode.Clamp,
      ),
    );
    canvas.drawRect(Skia.XYWHRect(0, from, SIZE, SIZE - from), paint);
  };
  const drawPicture = (
    image: SkImage,
    from: { x: number; y: number; width: number; height: number },
    to: { x: number; y: number; width: number; height: number },
    target = canvas,
  ) =>
    target.drawImageRectOptions(
      image,
      Skia.XYWHRect(from.x, from.y, from.width, from.height),
      Skia.XYWHRect(to.x, to.y, to.width, to.height),
      FilterMode.Linear,
      MipmapMode.Linear,
    );

  let badgeSize = BADGE;
  let corner = SIZE - BADGE - BADGE_MARGIN;
  if (picture) {
    const width = picture.width();
    const height = picture.height();
    const sample = Skia.Surface.Make(GRID, GRID);
    if (!sample) throw new Error('Could not read the picture');
    const grid = { x: 0, y: 0, width: GRID, height: GRID };
    drawPicture(picture, { x: 0, y: 0, width, height }, grid, sample.getCanvas());
    sample.flush();
    const pixels = sample.makeImageSnapshot().readPixels(0, 0, {
      width: GRID,
      height: GRID,
      colorType: ColorType.RGBA_8888,
      alphaType: AlphaType.Unpremul,
    });
    const area = pixels ? pictureArea(pixels) : { x: 0, y: 0, width: 1, height: 1 };
    const { x, y, size } = squareIn(area, width, height);
    const ground = Skia.Paint(); // behind see-through pictures
    ground.setColor(Skia.Color('#14161c'));
    canvas.drawRect(whole, ground);
    drawPicture(picture, { x, y, width: size, height: size }, { x: 0, y: 0, width: SIZE, height: SIZE });
    fade(SIZE * 0.6, ['rgba(0,0,0,0)', 'rgba(0,0,0,0.42)']);
  } else {
    fade(0, ['#24304a', '#10141f']);
    badgeSize = 196;
    corner = (SIZE - badgeSize) / 2;
  }

  const shadow = Skia.Paint();
  shadow.setColor(Skia.Color('rgba(0,0,0,0.45)'));
  shadow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 8, true));
  const radius = badgeSize * 0.28;
  canvas.drawRRect(
    Skia.RRectXY(Skia.XYWHRect(corner, corner + 4, badgeSize, badgeSize), radius, radius),
    shadow,
  );
  drawPicture(
    badge,
    { x: 0, y: 0, width: badge.width(), height: badge.height() },
    { x: corner, y: corner, width: badgeSize, height: badgeSize },
  );
  surface.flush();
  return surface.makeImageSnapshot().encodeToBase64(ImageFormat.JPEG, 90);
}

// The number changes with the design, so covers are drawn anew.
const coverName = (thumbnail: string) => `${thumbnail ? keyFor(thumbnail) : 'connect'}-cover1.jpg`;
const unusable = new Set<string>(); // not a picture, e.g. a video file

/** Draws a thumbnail's cover ahead of time and keeps it on the phone. */
export async function prepareCover(thumbnail = ''): Promise<string | null> {
  // iPhones only take a picture from a web address here (see artworkFor).
  if (Platform.OS !== 'android' || unusable.has(thumbnail)) return null;
  const ready = pictureOnPhone(coverName(thumbnail));
  if (ready) return ready;
  const file = await saveThumbnail(thumbnail);
  if (thumbnail && !file) return null;
  return savePicture(coverName(thumbnail), async to => {
    // Loaded with the first cover, not when the app starts.
    const skia: typeof import('@shopify/react-native-skia') = require('@shopify/react-native-skia');
    let picture: SkImage | null = null;
    if (file) {
      picture = skia.Skia.Image.MakeImageFromEncoded(await skia.Skia.Data.fromURI(file));
      if (!picture) {
        unusable.add(thumbnail);
        return false;
      }
    }
    await LegacyFileSystem.writeAsStringAsync(to, drawCover(skia, picture), {
      encoding: LegacyFileSystem.EncodingType.Base64,
    });
    return true;
  });
}

let round = 0;

/**
 * Draws the covers of these tracks, the first ones first. Drawing one keeps the
 * app busy for a moment, so there is a pause after each; a newer list takes over.
 */
export async function prepareCovers(thumbnails: string[]) {
  if (Platform.OS !== 'android') return;
  round += 1;
  const mine = round;
  for (const thumbnail of new Set(thumbnails)) {
    if (mine !== round) return;
    if (pictureOnPhone(coverName(thumbnail)) || unusable.has(thumbnail)) continue;
    await prepareCover(thumbnail);
    await new Promise(resolve => setTimeout(resolve, 250));
  }
}

/** The best picture there is right now for the notification. */
export function artworkFor(thumbnail = ''): string | undefined {
  const remote = /^https?:/i.test(thumbnail) && !isVideo(thumbnail) ? thumbnail : undefined;
  // expo-video ignores files on iPhone: its picture must come from the web.
  if (Platform.OS !== 'android') return remote;
  return (
    pictureOnPhone(coverName(thumbnail)) ||
    thumbnailOnPhone(thumbnail) ||
    remote ||
    pictureOnPhone(coverName('')) ||
    undefined
  );
}

export type NowPlaying = { title: string; artist: string; artwork?: string };

/** Title and picture for a player's notification; `active` once it may play. */
export function useNowPlaying(
  title: string | undefined,
  thumbnail = '',
  active = true,
): NowPlaying {
  useEffect(() => {
    if (!active) return;
    prepareCover(thumbnail)
      .then(cover => cover || prepareCover())
      .catch(() => {});
  }, [thumbnail, active]);
  return { title: title || 'Connect', artist: 'Connect', artwork: artworkFor(thumbnail) };
}
