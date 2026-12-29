import api from './api';
import { readFacebookPage } from './facebookPage';
import { createStallGuard } from './ytDownload';
import type { YtDownloadProgress } from './ytDownload';

/** What the Facebook page script found for the video on screen. */
export type FacebookPageVideo = {
  /** Post / reel permalink (https://m.facebook.com/reel/123...). */
  pageUrl: string;
  /** Direct fbcdn MP4 with sound, when the page exposed one. */
  videoUrl: string;
  caption: string;
  thumbnail: string;
  videoId: string;
  author: string;
};

export type FacebookVideoInfo = {
  id?: string | null;
  caption?: string;
  title?: string;
  uploader?: string;
  thumbnail?: string;
  videoUrl?: string | null;
};

const FB_PAGE_HOST = /(^|\.)(facebook\.com|fb\.watch|fb\.com)$/i;
const FB_MEDIA_HOST = /(^|\.)fbcdn\.net$/i;

function hostOf(url: string): string {
  const match = /^https?:\/\/([^/?#]+)/i.exec(url || '');
  return match ? match[1].toLowerCase() : '';
}

export function isFacebookPageUrl(url: string): boolean {
  return FB_PAGE_HOST.test(hostOf(url));
}

export function isFacebookMediaUrl(url: string): boolean {
  return /^https:/i.test(url || '') && FB_MEDIA_HOST.test(hostOf(url));
}

export function extractFacebookVideoId(url: string): string | null {
  const s = String(url || '');
  const q = s.match(/[?&](?:v|video_id)=(\d{5,})/);
  if (q) return q[1];
  const m = s.match(/\/(?:reels?|videos?|watch|share\/[rv])\/(?:[^/?#]+\/)*?(\d{5,})/i);
  return m ? m[1] : null;
}

/** First line of the caption, trimmed for titles and file names. */
export function captionTitle(caption: string, fallback = 'Facebook video'): string {
  const line = String(caption || '')
    .split('\n')
    .map(l => l.trim())
    .find(Boolean);
  if (!line) return fallback;
  return line.length > 80 ? `${line.slice(0, 77)}…` : line;
}

/** Caption / thumbnail for a Facebook post, read by the phone or else by the server. */
export async function fetchFacebookVideoInfo(url: string): Promise<FacebookVideoInfo> {
  const page = await readFacebookPage(url, extractFacebookVideoId(url) || '');
  if (page?.description) {
    return { id: page.id, caption: page.description, title: page.title, thumbnail: page.thumbnail, videoUrl: page.videoUrl || null };
  }
  const response = await api.post('/fb-download/info', { url }, { timeout: 60000 });
  return response.data as FacebookVideoInfo;
}

export async function startFacebookDownloadJob(body: {
  url: string;
  videoUrl?: string;
  caption?: string;
  postAsWatch: boolean;
}): Promise<{ status: string; progress_id?: string; error?: string }> {
  const response = await api.post('/fb-download/start', body, { timeout: 30000 });
  return response.data;
}

export async function pollFacebookDownloadProgress({
  progressId,
  onUpdate,
  shouldCancel,
  intervalMs = 1200,
}: {
  progressId: string;
  onUpdate?: (progress: YtDownloadProgress) => void;
  shouldCancel?: () => boolean;
  intervalMs?: number;
}): Promise<YtDownloadProgress> {
  let failures = 0;
  const checkStall = createStallGuard();
  while (true) {
    if (shouldCancel?.()) throw new Error('Download cancelled');
    try {
      const response = await api.get(`/fb-download/progress/${progressId}`, {
        timeout: 15000,
        params: { _ts: Date.now() },
      });
      const data = response.data as YtDownloadProgress;
      failures = 0;
      onUpdate?.(data);
      if (data.status === 'completed') return data;
      if (data.status === 'failed' || data.status === 'error') {
        const jobError = new Error(data.error || 'Download failed') as Error & { isJobFailure?: boolean };
        jobError.isJobFailure = true;
        throw jobError;
      }
      checkStall(data);
    } catch (err: any) {
      if (err?.message === 'Download cancelled' || err?.isJobFailure) throw err;
      failures += 1;
      if (failures >= 60) {
        throw new Error('Lost connection to the download. It may still finish — check Watch in a moment.');
      }
    }
    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }
}

/**
 * Injected into the Facebook WebView. Tracks whether a video is on screen and
 * exposes window.__connectFbGrab(), which posts { type: 'fb-grab' } with the
 * on-screen video's permalink, a direct MP4 link with sound (from the
 * logged-in page data), its caption and poster.
 */
export const FACEBOOK_PAGE_SCRIPT = `
(function () {
  if (window.__connectFbInstalled) return;
  window.__connectFbInstalled = true;

  var KEY_RANK = {
    browser_native_hd_url: 1, playable_url_quality_hd: 2, hd_src_no_ratelimit: 3, hd_src: 4,
    browser_native_sd_url: 5, playable_url: 6, sd_src_no_ratelimit: 7, sd_src: 8, src: 9, videoURL: 9
  };
  var URL_RE = /\\\\?"(browser_native_hd_url|browser_native_sd_url|playable_url_quality_hd|playable_url|hd_src_no_ratelimit|hd_src|sd_src_no_ratelimit|sd_src)\\\\?"\\s*:\\s*\\\\?"(https?:[^"]+?)\\\\?"/g;
  var LINK_RE = /\\/(reels?|videos?|watch|share\\/[rv])\\/|[?&](v|video_id|story_fbid)=|\\/(posts|permalink)\\//i;
  var NOISE_RE = /^(like|comment|share|send|follow|following|reply|more|see more|see less|reels?|watch|original audio|sponsored|(tap to )?(un)?mute|log in|open app|see full post|watch more reels like this|explore these popular topics\\.?|\\d[\\d.,]*\\s*[kmb]?\\s*(views?|likes?|comments?|shares?|reactions?|plays?)?)$/i;

  function post(msg) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify(msg)); } catch (e) {}
  }
  function decodeUrl(u) {
    // JSON escapes, once or twice over; a URL never holds a real backslash.
    return String(u || '')
      .replace(/\\\\+u0025/gi, '%').replace(/\\\\+u0026/gi, '&').replace(/\\\\+u003d/gi, '=')
      .replace(/\\\\/g, '').replace(/&amp;/g, '&');
  }
  function goodMedia(u) {
    return /^https:\\/\\/[^/]*fbcdn\\.net\\//i.test(u) && !/bytestart=|byteend=/i.test(u) && !/\\.(jpg|png|webp)(\\?|$)/i.test(u);
  }
  function videoIdFrom(url) {
    var s = String(url || '');
    var q = s.match(/[?&](?:v|video_id)=(\\d{5,})/);
    if (q) return q[1];
    var m = s.match(/\\/(?:reels?|videos?|watch|share\\/[rv])\\/(?:[^/?#]+\\/)*?(\\d{5,})/i);
    return m ? m[1] : '';
  }
  function visibleArea(el) {
    var r = el.getBoundingClientRect();
    var w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
    var h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    if (w <= 0 || h <= 0 || r.width < 80 || r.height < 80) return 0;
    var st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return 0;
    return w * h;
  }
  function mainVideo() {
    var best = null, bestScore = 0;
    var vids = document.querySelectorAll('video');
    for (var i = 0; i < vids.length; i++) {
      var v = vids[i];
      var score = visibleArea(v);
      if (!score) continue;
      if (!v.paused) score *= 3;
      if (score > bestScore) { best = v; bestScore = score; }
    }
    return best;
  }
  function absolute(href) {
    try { return new URL(href, location.href).href; } catch (e) { return ''; }
  }
  /** The post on Facebook's current mobile pages, which have no links or article tags to go by. */
  function postBoxOf(video) {
    var vr = video.getBoundingClientRect(), box = video;
    var limit = vr.height > innerHeight * 0.8 ? vr.height * 1.25 : vr.height + innerHeight * 0.75;
    for (var el = video.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.getBoundingClientRect().height > limit) break;
      var others = 0, vids = el.querySelectorAll('video');
      for (var i = 0; i < vids.length; i++) if (vids[i] !== video && vids[i].getBoundingClientRect().height > 80) others++;
      if (others) break;
      box = el;
    }
    return box;
  }
  /** Smallest ancestor that holds the video plus its post links / caption. */
  function containerOf(video) {
    var el = video, vr = video.getBoundingClientRect();
    for (var i = 0; i < 14 && el && el.parentElement; i++) {
      el = el.parentElement;
      if (el === document.body) break;
      if (el.matches && el.matches('article, [role="article"], [data-ft], [data-tracking-duration-id], [data-pagelet^="FeedUnit"], [data-type="vscroller"] > div')) return el;
      var r = el.getBoundingClientRect();
      if (r.height > vr.height * 1.25 && el.querySelector('a[href]')) {
        var links = el.querySelectorAll('a[href]');
        for (var j = 0; j < links.length; j++) if (LINK_RE.test(links[j].getAttribute('href') || '')) return el;
      }
    }
    return postBoxOf(video);
  }
  function dataStoreOf(video) {
    var el = video;
    for (var i = 0; i < 6 && el; i++, el = el.parentElement) {
      var raw = el.getAttribute && el.getAttribute('data-store');
      if (raw) { try { return JSON.parse(raw); } catch (e) {} }
    }
    return null;
  }
  /** Facebook's own number for the file, carried inside fbcdn links. */
  function assetOf(url) {
    try {
      var efg = new URL(url).searchParams.get('efg');
      var m = /"xpv_asset_id":"?(\\d+)/.exec(atob(efg.replace(/-/g, '+').replace(/_/g, '/')));
      return m ? m[1] : '';
    } catch (e) { return ''; }
  }
  var firstAsset = {}, firstStream = {};
  /** Swiping to another reel can leave the first reel's address in place: is it still about this video? */
  function addressFits(video) {
    var src = video.currentSrc || video.src || '';
    var id = videoIdFrom(location.href), asset = assetOf(src);
    if (id && /^blob:/.test(src)) {
      // A stream says nothing about itself: the address is about the first one seen with it.
      var first = firstStream[id] || (firstStream[id] = { el: video, src: src });
      return first.el === video || first.src === src;
    }
    if (!id || !asset) return true;
    var ogUrl = document.querySelector('meta[property="og:url"]'), ogVideo = document.querySelector('meta[property="og:video"]');
    if (ogUrl && ogVideo && videoIdFrom(ogUrl.getAttribute('content')) === id) {
      var own = assetOf(ogVideo.getAttribute('content'));
      if (own) return own === asset;
    }
    if (!firstAsset[id]) firstAsset[id] = asset;
    return firstAsset[id] === asset;
  }
  function permalinkFor(video, box, store) {
    var fits = addressFits(video);
    var here = fits ? location.href : '';
    if (LINK_RE.test(here) && videoIdFrom(here)) {
      // Reel / video page: only trust it when this is the only big video.
      var big = 0, vids = document.querySelectorAll('video');
      for (var i = 0; i < vids.length; i++) if (visibleArea(vids[i]) > 40000) big++;
      if (big <= 1 || /\\/reels?\\//.test(here)) return here;
    }
    var near = video.closest && video.closest('a[href]');
    if (near && LINK_RE.test(near.getAttribute('href') || '')) return absolute(near.getAttribute('href'));
    var best = '', bestRank = 99;
    var links = box.querySelectorAll('a[href]');
    for (var j = 0; j < links.length; j++) {
      var href = links[j].getAttribute('href') || '';
      var rank = /\\/reels?\\/\\d/.test(href) ? 1 : /\\/videos?\\/|[?&]v=|\\/watch\\//.test(href) ? 2 : /\\/share\\/[rv]\\//.test(href) ? 3 : LINK_RE.test(href) ? 4 : 99;
      if (rank < bestRank) { best = absolute(href); bestRank = rank; }
    }
    if (best) return best;
    if (store && (store.videoID || store.video_id)) return location.origin + '/watch/?v=' + (store.videoID || store.video_id);
    return LINK_RE.test(here) ? here : '';
  }
  function cleanText(t) {
    return String(t || '').replace(/\\u00a0/g, ' ')
      .replace(/^\\s*[.…]+\\s*(see more|more)?\\s*\\n/i, '')
      .replace(/(\\s*[.…]{1,3})?\\s*(see more|… more|\\.\\.\\. more|more)\\s*$/i, '')
      .replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
  }
  /** The page's own description, only while it still describes the video on screen. */
  function metaCaption(video) {
    if (!addressFits(video)) return '';
    var id = videoIdFrom(location.href);
    var url = document.querySelector('meta[property="og:url"]');
    if (!id || !url || videoIdFrom(url.getAttribute('content')) !== id) return '';
    var og = document.querySelector('meta[property="og:description"]');
    return og ? cleanText(og.getAttribute('content')) : '';
  }
  function inlineOnly(el) {
    for (var k = el.firstElementChild; k; k = k.nextElementSibling) if (!/^(inline|none|contents)/.test(getComputedStyle(k).display)) return false;
    return true;
  }
  /** Caption by position: above a feed video, or over the lower part of a full-screen reel. */
  function captionByPlace(box, video) {
    var vr = video.getBoundingClientRect(), full = vr.height > innerHeight * 0.8;
    var nodes = box.querySelectorAll('span, div, p'), best = '';
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i], own = false;
      for (var c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && c.data.trim()) own = true;
      if (!own) continue;
      // Hashtags and links split a caption into pieces: step out to the whole paragraph.
      while (n.parentElement && n.parentElement !== box && /^inline/.test(getComputedStyle(n).display) && inlineOnly(n.parentElement)) n = n.parentElement;
      if (n.contains(video) || n.closest('[role="dialog"], [role="link"], a, nav, header')) continue;
      var r = n.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (full ? r.top < vr.top + vr.height * 0.4 || r.top > vr.bottom : r.bottom > vr.top + 8) continue;
      var t = cleanText(n.innerText || n.textContent);
      if (t.length < 2 || NOISE_RE.test(t) || /^[·\\s]*$/.test(t) || /^\\d+\\s*[a-z]{1,3}$/i.test(t)) continue;
      // A label that is not the text itself says what the block is (comment, profile, buttons).
      var skip = false;
      for (var e = n; e && e !== box; e = e.parentElement) {
        var label = e.getAttribute('aria-label') || '';
        if (label && t.slice(0, 15) !== label.trim().slice(0, 15)) { skip = true; break; }
        if (/^(view comments?|profile)/i.test(label)) { skip = true; break; }
      }
      if (!skip && t.length > best.length) best = t;
    }
    return best;
  }
  function captionFrom(box, video) {
    var meta = metaCaption(video);
    if (meta) return meta.slice(0, 5000);
    // Without links to go by, the longest text is often a comment: go by position only.
    if (box === postBoxOf(video)) return captionByPlace(box, video).slice(0, 5000);
    var sel = '[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-testid="post_message"], .story_body_container p, [data-sigil*="expose"], div[dir="auto"], span[dir="auto"], h1, h2, p';
    var nodes = box.querySelectorAll(sel);
    var best = '', bestScore = 0;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.closest('button, [role="button"], [role="toolbar"], nav, header, [aria-hidden="true"]')) continue;
      if (n.contains(video)) continue;
      var t = cleanText(n.innerText || n.textContent);
      if (t.length < 2 || NOISE_RE.test(t)) continue;
      var score = t.length;
      if (/message/.test(n.getAttribute('data-ad-preview') || n.getAttribute('data-ad-comet-preview') || n.getAttribute('data-testid') || '')) score += 100000;
      if (n.closest('a[href*="/profile"], a[role="link"] strong, h2 a, h3 a, strong')) score *= 0.2;
      if (score > bestScore) { best = t; bestScore = score; }
    }
    return best.slice(0, 5000);
  }
  function authorFrom(box) {
    var a = box.querySelector('h2 a, h3 a, strong a, a[href*="/profile.php"], [data-sigil*="actor"] a');
    if (a) return cleanText(a.innerText || a.textContent).slice(0, 80);
    var pic = box.querySelector('[aria-label^="Profile picture of "]');
    return pic ? pic.getAttribute('aria-label').slice(19, 99).trim() : '';
  }
  function findUrlInText(text, videoId) {
    if (!text) return '';
    var found = [], m;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(text))) {
      var u = decodeUrl(m[2]);
      if (goodMedia(u)) found.push({ url: u, rank: KEY_RANK[m[1]] || 9, at: m.index });
      if (found.length > 400) break;
    }
    if (!found.length) return '';
    if (videoId) {
      var ids = [], idx = text.indexOf(videoId);
      while (idx !== -1 && ids.length < 200) { ids.push(idx); idx = text.indexOf(videoId, idx + 1); }
      if (!ids.length) return '';
      found.forEach(function (f) {
        var d = Infinity;
        for (var i = 0; i < ids.length; i++) d = Math.min(d, Math.abs(ids[i] - f.at));
        f.dist = d;
      });
      found = found.filter(function (f) { return f.dist < 30000; });
      found.sort(function (a, b) { return (Math.floor(a.dist / 4000) - Math.floor(b.dist / 4000)) || (a.rank - b.rank); });
      return found.length ? found[0].url : '';
    }
    // No id: only safe when every link belongs to the same video.
    var names = {};
    found.forEach(function (f) { var p = f.url.split('?')[0].split('/').pop(); names[p] = 1; });
    if (Object.keys(names).length > 2) return '';
    found.sort(function (a, b) { return a.rank - b.rank; });
    return found[0].url;
  }
  function scriptText() {
    var out = [], scripts = document.querySelectorAll('script');
    for (var i = 0; i < scripts.length; i++) {
      var t = scripts[i].textContent || '';
      if (t.indexOf('fbcdn') !== -1) out.push(t);
    }
    return out.join('\\n');
  }
  async function grab() {
    var video = mainVideo();
    if (!video) { post({ type: 'fb-grab', ok: false, error: 'no-video' }); return; }
    var store = dataStoreOf(video);
    var box = containerOf(video);
    var pageUrl = permalinkFor(video, box, store);
    var videoId = videoIdFrom(pageUrl) || (store && String(store.videoID || store.video_id || '')) || '';
    var src = video.currentSrc || video.src || '';
    var videoUrl = goodMedia(src) ? src : '';
    if (!videoUrl && store) {
      var s2 = decodeUrl(store.src || store.videoURL || store.hd_src || store.sd_src || '');
      if (goodMedia(s2)) videoUrl = s2;
    }
    if (!videoUrl) videoUrl = findUrlInText(scriptText(), videoId);
    if (!videoUrl && pageUrl) {
      try {
        var target = new URL(pageUrl);
        if (target.host !== location.host) target = new URL(target.pathname + target.search, location.origin);
        var res = await fetch(target.href, { credentials: 'include' });
        if (res.ok) videoUrl = findUrlInText(await res.text(), videoId || videoIdFrom(res.url));
      } catch (e) {}
    }
    var poster = video.poster || '';
    if (!poster) {
      var ogi = document.querySelector('meta[property="og:image"]');
      if (ogi && metaCaption(video)) poster = ogi.getAttribute('content') || '';
    }
    post({
      type: 'fb-grab', ok: true,
      data: {
        pageUrl: pageUrl, videoUrl: videoUrl, videoId: videoId,
        caption: captionFrom(box, video), author: authorFrom(box), thumbnail: poster
      }
    });
  }
  window.__connectFbGrab = function () {
    grab().catch(function (e) { post({ type: 'fb-grab', ok: false, error: String(e && e.message || e) }); });
  };

  var lastVisible = null;
  function tick() {
    var video = mainVideo(), visible = !!video;
    if (video) addressFits(video);
    // Said again while it is there: the app hides its button whenever a page load
    // starts, and Facebook starts some on a page that is already showing.
    if (visible || visible !== lastVisible) { lastVisible = visible; post({ type: 'fb-video', visible: visible }); }
  }
  setInterval(tick, 1200);
  document.addEventListener('play', tick, true);
  tick();
})();
true;
`;
