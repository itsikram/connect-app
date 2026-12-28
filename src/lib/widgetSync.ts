import { useEffect } from 'react';
import { AppState } from 'react-native';
import { sessionIds, tellWidgetsSession } from './accountVault';
import { getAppLockEnabled, subscribeAppLock } from './appLockSettings';
import {
  hasAssistantWidgets,
  refreshAssistantWidgets,
  setAssistantWidgetPrivate,
} from './assistantWidget';
import { setHealthWidgetAccount, takeWidgetPressures } from './healthWidget';
import { setMusicWidgetSignedIn } from './musicWidget';
import { onServerUrlChange } from './serverUrl';

/**
 * Keeps the home screen widgets in step with the app: whether App Lock is on,
 * who is signed in, and the newest health readings. `user` is the session in
 * use (null when nobody is signed in); `ready` once that is known.
 */
export function useWidgetSync(user: unknown, ready: boolean): void {
  const profileId = ready && user ? sessionIds(user).profileId : '';
  const signedIn = ready && Boolean(user);

  // App Lock switched on: the widgets show nothing of the person's own.
  useEffect(() => {
    if (!hasAssistantWidgets()) return undefined;
    let waiting = true;
    getAppLockEnabled()
      .then(on => {
        if (waiting) setAssistantWidgetPrivate(on);
      })
      .catch(() => {});
    const stop = subscribeAppLock(on => {
      waiting = false;
      setAssistantWidgetPrivate(on);
    });
    return () => {
      waiting = false;
      stop();
    };
  }, []);

  // Someone signed in, another account came into use, or the last one left.
  useEffect(() => {
    if (!ready || !hasAssistantWidgets()) return;
    setHealthWidgetAccount(profileId);
    setMusicWidgetSignedIn(signedIn);
    // Android: blood pressure typed into the Health widget joins the readings
    // on this phone, then the widget gets the newest ones.
    if (profileId) takeWidgetPressures();
    // iPhone: the widgets get the session first, then load with it.
    tellWidgetsSession().then(refreshAssistantWidgets);
  }, [profileId, ready, signedIn]);

  useEffect(() => {
    if (!hasAssistantWidgets()) return undefined;
    const subscription = AppState.addEventListener('change', next => {
      // Left: the widgets show what was done in the app.
      if (next === 'background') refreshAssistantWidgets();
      // Back in front: what was typed into the Health widget meanwhile.
      else if (next === 'active' && profileId) takeWidgetPressures();
    });
    return () => subscription.remove();
  }, [profileId]);

  // iPhone: the widgets ask the server themselves, so they follow the app to another one.
  useEffect(() => {
    if (!hasAssistantWidgets()) return undefined;
    return onServerUrlChange(() => {
      tellWidgetsSession();
    });
  }, []);
}
