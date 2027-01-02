/** Address-bar input: a web address opens directly, anything else is searched. */
export function addressOrSearch(input: string, homeUrl: string, searchUrl: string): string {
  const text = input.trim();
  if (!text) return homeUrl;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return text;
  const looksLikeAddress =
    !/\s/.test(text) &&
    (/^localhost(:\d+)?(\/|$)/i.test(text) ||
      /^[^/?#]+\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(text) ||
      /^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#]|$)/.test(text));
  return looksLikeAddress ? `https://${text}` : `${searchUrl}${encodeURIComponent(text)}`;
}
