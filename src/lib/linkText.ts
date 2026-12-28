import { Alert, Linking } from 'react-native';
import { isAppLink } from './appLinkTargets';

/** A web address inside a text. Use it before a hashtag pattern: links hold '#'. */
export const LINK_SOURCE = '(?:https?:\\/\\/|www\\.)[^\\s<>"\']+';

/** The link without the punctuation of the sentence around it. */
export const trimLink = (found: string): string => {
  const link = found.replace(/[.,;:!?'\]}]+$/, '');
  // "(see https://a.b/c)" but not "https://a.b/c_(d)"
  return link.endsWith(')') && !link.includes('(') ? link.replace(/[).,;:!?]+$/, '') : link;
};

/** Our own website opens right here in the app. False: open it as any other link. */
export const openInApp = (url: string): boolean =>
  // Loaded only when needed: it brings the accounts and the screens along.
  isAppLink(url) && require('./appLinks').openAppLink(url);

export const openLink = (link: string) => {
  const url = /^www\./i.test(link) ? `https://${link}` : link;
  if (openInApp(url)) return;
  Linking.openURL(url).catch(() => {
    Alert.alert('Link unavailable', 'Connect could not open this link.');
  });
};
