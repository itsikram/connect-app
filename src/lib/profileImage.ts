import { ImageURISource, Platform } from 'react-native';
import config from './config';
import { imageAtWidth } from './imageUrl';

// Shown when someone has no profile photo or no cover photo. Both are built
// into the app, so they appear at once and without a connection.
export const DEFAULT_PROFILE_ASSET = require('../assets/images/default-profile-pic.png');
export const DEFAULT_COVER_ASSET = require('../assets/images/default-cover.jpg');

// Some accounts have a default picture's address saved as if it were their
// own photo; the picture built into the app is used for those too.
export const isDefaultProfileUrl = (url?: string | null) =>
  !url || /\/default-profile/i.test(url);
export const isDefaultCoverUrl = (url?: string | null) =>
  !url || /\/default-cover/i.test(url);

export const isGoogleHostedImage = (url?: string | null) =>
  typeof url === 'string' && /googleusercontent\.com|ggpht\.com/i.test(url);

export const sanitizeProfileImageUrl = (url?: string | null, size?: number) => {
  if (!url || typeof url !== 'string') return url || '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  const absoluteUrl =
    trimmed.startsWith('/') && config.SOCKET_BASE_URL
      ? `${config.SOCKET_BASE_URL.replace(/\/$/, '')}${trimmed}`
      : trimmed;
  if (!isGoogleHostedImage(absoluteUrl)) {
    // Half as many pixels again: a landscape photo is cropped to fill the circle
    return size ? imageAtWidth(absoluteUrl, size * 1.5) : absoluteUrl;
  }

  let next = absoluteUrl.split('#')[0].split('?')[0];
  if (size) {
    if (/=s\d+/i.test(next)) {
      next = next.replace(
        /=s\d+(-[a-z]+)?/i,
        (_match, suffix) => `=s${size}${suffix || ''}`,
      );
    } else {
      next = `${next}=s${size}-c`;
    }
  }
  return next;
};

export const getProfileImageSource = (
  url?: string | null,
  size?: number,
): ImageURISource | undefined => {
  if (isDefaultProfileUrl(url)) return undefined;
  const uri = sanitizeProfileImageUrl(url, size);
  if (!uri) return undefined;

  if (isGoogleHostedImage(uri)) {
    // iOS Image does not send a Referer by default; adding one can 403 Google's CDN.
    if (Platform.OS === 'ios') {
      return { uri, cache: 'force-cache' };
    }
    if (Platform.OS === 'android') {
      return {
        uri,
        headers: {
          Referer: 'https://lh3.googleusercontent.com/',
        },
      };
    }
    return { uri };
  }

  return { uri };
};

export const googleImageWebProps =
  Platform.OS === 'web' ? ({ referrerPolicy: 'no-referrer' } as const) : {};
