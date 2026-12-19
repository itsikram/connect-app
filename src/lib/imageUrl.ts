import { Dimensions, PixelRatio } from 'react-native';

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

/** `url` sized for a box `dp` wide on this screen (above 2x nobody can see the difference). */
export const sizedImage = <T extends string | null | undefined>(url: T, dp: number): T =>
  imageAtWidth(url, Math.round(dp * Math.min(PixelRatio.get() || 1, 2)));

/** `url` sized to fill the width of the screen. */
export const screenImage = <T extends string | null | undefined>(url: T): T =>
  sizedImage(url, Dimensions.get('window').width || 400);
