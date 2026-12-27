import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import api from '../lib/api';
import { isSavingData } from '../lib/dataSaver';

const REFRESH_MS = 60 * 1000;
const SAVING_REFRESH_MS = 10 * 60 * 1000;

// One answer for every header. Each tab has its own, and each used to ask the
// server once a minute, also behind another tab and with the app in the
// background, where an iPhone kept connected would go on all day.
let known = { account: '', active: false, at: 0 };
let asking: { account: string; done: Promise<void> } | null = null;
const listeners = new Set<() => void>();

const isActive = (wallet: any): boolean =>
  wallet?.connectPlusActive === true ||
  (wallet?.subscriptionStatus === 'active' &&
    Boolean(wallet.subscriptionExpiresAt) &&
    new Date(wallet.subscriptionExpiresAt).getTime() > Date.now());

function refresh(account: string): Promise<void> {
  if (asking?.account === account) return asking.done;
  const keep = (active: boolean) => {
    known = { account, active, at: Date.now() };
    listeners.forEach(listener => listener());
  };
  const done = api
    .get('/wallet')
    .then(response => keep(isActive(response.data)))
    .catch(error => {
      keep(false);
      console.warn('Unable to load Connect+ status:', error);
    })
    .finally(() => {
      if (asking?.done === done) asking = null;
    });
  asking = { account, done };
  return done;
}

const isOld = (account: string) =>
  known.account !== account ||
  Date.now() - known.at >= (isSavingData() ? SAVING_REFRESH_MS : REFRESH_MS);

/** Whether this account has Connect Plus; asked only while its header is on screen. */
export function useConnectPlus(account = ''): boolean {
  const [, redraw] = useState(0);

  useEffect(() => {
    const listener = () => redraw(count => count + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      const check = () => {
        if (AppState.currentState === 'background') return;
        if (isOld(account)) void refresh(account);
      };
      check();
      const timer = setInterval(check, REFRESH_MS);
      const subscription = AppState.addEventListener('change', state => {
        if (state === 'active') check();
      });
      return () => {
        clearInterval(timer);
        subscription?.remove?.();
      };
    }, [account]),
  );

  return known.account === account && known.active;
}

/** For tests. */
export function resetConnectPlus() {
  known = { account: '', active: false, at: 0 };
  asking = null;
}
