import { Dimensions, PixelRatio } from 'react-native';
import { isSavingData } from './dataSaver';

// Uploaded pictures live in Google Drive and are served by the API at
// /api/media/<account>/<file>/<name> in their full upload size. Adding ?w=
// returns a small WebP copy instead, which the CDN and the phone keep.
//
// Ask for the size a picture is shown at: sizedImage(url, 40) for a 40 dp avatar.
// Links that are not ours (Google, Cloudinary, file:, data:) come back unchanged.
// The website has the same helper in web/src/utils/imageUrl.js.

// Same list as the API (server/utils/imageVariants.js). Rounding up here too
// means one address per copy, so a picture is never downloaded twice.
const WIDTHS = [96, 192, 384, 640, 960, 1280, 1920];
const MEDIA_RE = /\/api\/media\/[a-z0-9_-]+\/[a-z0-9_-]{10,}(?:[/?#]|$)/i;
// Files that can never be resized; a name without an extension may be a picture
const NOT_A_PICTURE_RE =
  /\.(mp4|m4v|mov|webm|mkv|avi|m3u8|mp3|m4a|aac|wav|ogg|oga|opus|flac|pdf|zip|apk|docx?|xlsx?|pptx?|txt|svg)$/i;

const VIDEO_RE = /\.(mp4|m4v|mov|webm|mkv|avi)(?:[?#]|$)/i;

/** True for a link to a video file. A post can hold one where its photo goes. */
export const isVideoFileUrl = (url: unknown): boolean =>
  typeof url === 'string' && VIDEO_RE.test(url.trim());

const bucket = (pixels: number) =>
  WIDTHS.find(width => width >= pixels) || WIDTHS[WIDTHS.length - 1];

/** `url` at no less than `pixels` real pixels wide. */
export const imageAtWidth = <T extends string | null | undefined>(url: T, pixels: number): T => {
  if (typeof url !== 'string' || !(pixels > 0) || !MEDIA_RE.test(url)) return url;
  const [address] = url.split('#');
  const [path, query = ''] = address.split('?');
  if (NOT_A_PICTURE_RE.test(path)) return url;
  const rest = query.split('&').filter(part => part && !/^w=/i.test(part));
  return `${path}?${[...rest, `w=${bucket(pixels)}`].join('&')}` as T;
};

// While saving data (see dataSaver.ts) a picture is asked for a size smaller.
const SAVING_DENSITY = 1.2;
// Avatars and other pictures this small cost next to nothing.
const ALWAYS_FULL_WIDTH = 192;
// A photo opened on its own can be zoomed, so it stays larger.
const SAVING_VIEWER_WIDTH = 1280;
const VIEWER = 0;
const MAX_REMEMBERED = 3000;

// picture -> the width it would normally get -> the width it was given. Going
// on or off Wi-Fi must not change a picture already shown: it would blink and
// be downloaded a second time.
const given = new Map<string, Map<number, number>>();

const giveWidth = (url: string, normal: number, saving: number): number => {
  const picture = url.split(/[?#]/)[0];
  let widths = given.get(picture);
  const before = widths?.get(normal);
  if (before !== undefined) return before;
  let width = normal;
  if (isSavingData()) {
    // A larger copy that is on the phone already is free.
    const here = [...(widths?.values() || [])].filter(item => item >= saving);
    width = here.length ? Math.min(...here) : saving;
  }
  if (!widths) {
    if (given.size >= MAX_REMEMBERED) given.clear();
    widths = new Map();
    given.set(picture, widths);
  }
  widths.set(normal, width);
  return width;
};

/** `url` sized for a box `dp` wide on this screen (above 2x nobody can see the difference). */
export const sizedImage = <T extends string | null | undefined>(url: T, dp: number): T => {
  const density = PixelRatio.get() || 1;
  const pixels = Math.round(dp * Math.min(density, 2));
  if (typeof url !== 'string' || !(pixels > 0) || !MEDIA_RE.test(url)) return url;
  const normal = bucket(pixels);
  if (normal <= ALWAYS_FULL_WIDTH) return imageAtWidth(url, normal);
  const saving = bucket(Math.round(dp * Math.min(density, SAVING_DENSITY)));
  return imageAtWidth(url, giveWidth(url, normal, saving));
};

/** `url` sized to fill the width of the screen. */
export const screenImage = <T extends string | null | undefined>(url: T): T =>
  sizedImage(url, Dimensions.get('window').width || 400);

/**
 * A photo opened on its own: the uploaded original, which can be several MB.
 * While saving data, a copy still sharp enough to zoom into. Saving or sharing
 * the photo must keep using the original address.
 */
export const viewerImage = <T extends string | null | undefined>(url: T): T => {
  if (typeof url !== 'string' || !MEDIA_RE.test(url)) return url;
  // VIEWER stands for "the original", which has no width of its own.
  const width = giveWidth(url, VIEWER, SAVING_VIEWER_WIDTH);
  return width === VIEWER ? url : imageAtWidth(url, width);
};
