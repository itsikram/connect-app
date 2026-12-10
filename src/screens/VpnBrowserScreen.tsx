import React from 'react';
import WebAppScreen, { WebAppShortcut } from '../components/webapp/WebAppScreen';

const DEFAULT_URL = 'https://www.google.com';
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 10; SM-G973F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Mobile Safari/537.36';

/** Address-bar input: a web address opens directly, anything else is searched. */
export function browserInputToUrl(input: string): string {
  const text = input.trim();
  if (!text) return DEFAULT_URL;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return text;
  const looksLikeAddress =
    !/\s/.test(text) &&
    (/^localhost(:\d+)?(\/|$)/i.test(text) ||
      /^[^/?#]+\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(text) ||
      /^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#]|$)/.test(text));
  return looksLikeAddress
    ? `https://${text}`
    : `https://www.google.com/search?q=${encodeURIComponent(text)}`;
}

const SHORTCUTS: WebAppShortcut[] = [
  { key: 'google', label: 'Google', icon: 'search', url: DEFAULT_URL },
  { key: 'news', label: 'News', icon: 'newspaper', url: 'https://news.google.com' },
  { key: 'wikipedia', label: 'Wikipedia', icon: 'menu-book', url: 'https://www.wikipedia.org' },
  { key: 'translate', label: 'Translate', icon: 'translate', url: 'https://translate.google.com' },
];

const VpnBrowserScreen = () => (
  <WebAppScreen
    title="Browser"
    homeUrl={DEFAULT_URL}
    userAgent={BROWSER_USER_AGENT}
    shortcuts={SHORTCUTS}
    shortcutsTitle="Quick links"
    search={{
      placeholder: 'Search or type a web address',
      toUrl: browserInputToUrl,
      prefillCurrentUrl: true,
    }}
    webViewProps={{ geolocationEnabled: true }}
  />
);

export default VpnBrowserScreen;
