/**
 * Reads a Facebook video or reel from its desktop page: the MP4 with sound, the
 * caption and the picture. Facebook's mobile page often plays a video as a
 * stream (a blob: address) and then has no file to give; the desktop page has.
 *
 * The phone asks itself: first as anybody, then with the person's own Facebook
 * sign-in from the Facebook screen, for posts that are not public.
 *
 * The server does the same: services/facebookPage.js.
 */
export type FacebookPageInfo = {
  id: string;
  videoUrl: string;
  title: string;
  description: string;
  thumbnail: string;
};

const PAGE_TIMEOUT_MS = 20000;
// Without these Facebook answers with an error or its log-in page.
const PAGE_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Sec-Fetch-Mode': 'navigate',
};

// Best first. The value is a JSON string; null when that quality does not exist.
const FILE_KEYS = ['browser_native_hd_url', 'playable_url_quality_hd', 'browser_native_sd_url', 'playable_url'];
// A page also holds the next reels. Right before a video's links stands its
// number: "dash_manifest_url":"https:\/\/www.facebook.com\/dash_mpd_debug.mpd?v=<number>&...".
const NEAR = 4000;

function positionsOf(text: string, word: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + word.length)) found.push(at);
  return found;
}

/** Is what stands at `at` about this video? */
function belongsTo(html: string, at: number, videoId: string): boolean {
  const before = html.slice(Math.max(0, at - NEAR), at);
  const owner = (before.match(/\.mpd\?v=\d+/g) || []).pop();
  return owner ? owner === `.mpd?v=${videoId}` : new RegExp(`(^|\\D)${videoId}(\\D|$)`).test(before);
}

/** VP9 in an MP4: iPhones can't keep it in Photos, and not all play it. H.264 plays everywhere. */
function isVp9(url: string): boolean {
  const efg = /[?&]efg=([^&]+)/.exec(url);
  if (!efg) return false;
  try {
    const tag = JSON.parse(atob(decodeURIComponent(efg[1]).replace(/-/g, '+').replace(/_/g, '/'))).vencode_tag;
    return /compressed_source|vp9|av1/i.test(tag);
  } catch (_) {
    return false;
  }
}

/** The MP4 of the video with this number, or ''. */
function fileOf(html: string, videoId: string): string {
  const files: string[] = [];
  for (const key of FILE_KEYS) {
    const name = `"${key}":"`;
    for (const at of positionsOf(html, name)) {
      if (!belongsTo(html, at, videoId)) continue;
      const start = at + name.length;
      const end = html.indexOf('"', start);
      if (end === -1) continue;
      try {
        const url = JSON.parse(`"${html.slice(start, end)}"`);
        if (/^https:\/\/([a-z0-9-]+\.)*fbcdn\.net\//i.test(url)) files.push(url);
      } catch (_) {}
    }
  }
  return files.find(url => !isVp9(url)) || files[0] || '';
}

const NAMED: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };

function decodeEntities(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|quot|apos|lt|gt));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = parseInt(hex || dec, hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

function metaOf(html: string, property: string): string {
  const start = `<meta property="${property}" content="`;
  const at = html.indexOf(start);
  if (at === -1) return '';
  const end = html.indexOf('"', at + start.length);
  return end === -1 ? '' : decodeEntities(html.slice(at + start.length, end));
}

function numberIn(url: string): string {
  const m = /[?&](?:v|video_id)=(\d{5,})/.exec(url) || /\/(?:reels?|videos?)\/(?:[^/?#]+\/)*?(\d{5,})/i.exec(url);
  return m ? m[1] : '';
}

/** `pageUrl`: where the page really came from, after redirects. */
export function parseFacebookPage(html: string, { videoId = '', pageUrl = '' } = {}): FacebookPageInfo {
  const id = videoId || numberIn(pageUrl) || numberIn(metaOf(html, 'og:url'));
  return {
    id,
    videoUrl: id ? fileOf(html, id) : '',
    title: metaOf(html, 'og:title'),
    description: metaOf(html, 'og:description').trim(),
    thumbnail: metaOf(html, 'og:image'),
  };
}

/** The desktop address of a post on any of Facebook's own hosts, or ''. */
export function desktopFacebookUrl(url: string): string {
  const m = /^https?:\/\/([^/?#]+)([^#]*)/i.exec(url || '');
  if (!m) return '';
  if (/^(www\.)?fb\.watch$/i.test(m[1])) return `https://fb.watch${m[2]}`;
  return /(^|\.)facebook\.com$/i.test(m[1]) ? `https://www.facebook.com${m[2]}` : '';
}

async function load(url: string, videoId: string, credentials: 'omit' | 'include'): Promise<FacebookPageInfo> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PAGE_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: PAGE_HEADERS, credentials, signal: abort.signal });
    if (!res.ok) throw new Error(`Facebook answered HTTP ${res.status}`);
    return parseFacebookPage(await res.text(), { videoId, pageUrl: res.url });
  } finally {
    clearTimeout(timer);
  }
}

/** Never throws: null when neither way gave a file. */
export async function readFacebookPage(pageUrl: string, videoId = ''): Promise<FacebookPageInfo | null> {
  const url = desktopFacebookUrl(pageUrl);
  if (!url) return null;
  const id = videoId || numberIn(url);
  let best: FacebookPageInfo | null = null;
  for (const credentials of ['omit', 'include'] as const) {
    try {
      const page = await load(url, id, credentials);
      if (page.videoUrl) return page;
      if (page.description && !best) best = page;
    } catch (error: any) {
      console.warn('Facebook page not read:', error?.message);
    }
  }
  return best;
}
