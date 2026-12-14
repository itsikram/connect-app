import api from './api';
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

/** Caption / thumbnail for a public Facebook post, read on the server. */
export async function fetchFacebookVideoInfo(url: string): Promise<FacebookVideoInfo> {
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
  var NOISE_RE = /^(like|comment|share|send|follow|following|reply|more|see more|see less|reels?|watch|original audio|sponsored|\\d[\\d.,]*\\s*[kmb]?\\s*(views?|likes?|comments?|shares?|reactions?|plays?)?)$/i;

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
    return el || document.body;
  }
  function dataStoreOf(video) {
    var el = video;
    for (var i = 0; i < 6 && el; i++, el = el.parentElement) {
      var raw = el.getAttribute && el.getAttribute('data-store');
      if (raw) { try { return JSON.parse(raw); } catch (e) {} }
    }
    return null;
  }
  function permalinkFor(video, box, store) {
    var here = location.href;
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
      .replace(/(\\s*[.…]{1,3})?\\s*(see more|… more|\\.\\.\\. more|more)\\s*$/i, '')
      .replace(/[ \\t]+\\n/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
  }
  function captionFrom(box, video) {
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
    if (!best && LINK_RE.test(location.href)) {
      var og = document.querySelector('meta[property="og:description"], meta[name="description"]');
      if (og) best = cleanText(og.getAttribute('content'));
    }
    return best.slice(0, 5000);
  }
  function authorFrom(box) {
    var a = box.querySelector('h2 a, h3 a, strong a, a[href*="/profile.php"], [data-sigil*="actor"] a');
    return a ? cleanText(a.innerText || a.textContent).slice(0, 80) : '';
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
      if (ogi && LINK_RE.test(location.href)) poster = ogi.getAttribute('content') || '';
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
    var visible = !!mainVideo();
    if (visible !== lastVisible) { lastVisible = visible; post({ type: 'fb-video', visible: visible }); }
  }
  setInterval(tick, 1200);
  document.addEventListener('play', tick, true);
  tick();
})();
true;
`;
