// The Google Play version cannot download from Facebook, so a shared Facebook
// link is never offered as a Watch video there. What is left are the answers
// the shared code asks for.
type Original = typeof import('./fbDownload');

export const isFacebookPageUrl: Original['isFacebookPageUrl'] = () => false;
