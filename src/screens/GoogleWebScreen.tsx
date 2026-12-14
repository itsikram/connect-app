import React from 'react';
import WebAppScreen, { WebAppScreenProps } from '../components/webapp/WebAppScreen';
import { googleAppSwitcher, GOOGLE_APPS_TITLE } from '../components/webapp/googleApps';

export type GoogleWebScreenProps = Omit<
  WebAppScreenProps,
  'moreShortcuts' | 'moreShortcutsTitle'
> & {
  /** This screen's route, left out of the Google apps switcher. */
  route: string;
};

/** A Google web app with a switcher to the other Google screens. */
const GoogleWebScreen = ({ route, ...props }: GoogleWebScreenProps) => (
  <WebAppScreen
    accentColor="#4285F4"
    {...props}
    moreShortcuts={googleAppSwitcher(route)}
    moreShortcutsTitle={GOOGLE_APPS_TITLE}
  />
);

export default GoogleWebScreen;
