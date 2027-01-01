import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useSelector } from 'react-redux';
import type { RootState } from '../../store';
import { useAppLockShown } from '../../lib/appLockState';
import { checkBugAccess, onBugRequest, setReporterAccount, useReporterState, type BugRequest } from '../../lib/bugReport/reporterState';

/**
 * The bug button over every screen, for the people chosen in the admin panel,
 * until they hide it in Menu > Bug reports. While it is not shown (and until
 * that screen asks for something) nothing of it is loaded.
 */
const BugReporterHost = () => {
  const myId = useSelector((state: RootState) => String((state.profile as any)?._id || ''));
  const { on } = useReporterState();
  const locked = useAppLockShown();
  const [first, setFirst] = useState<BugRequest | null>(null);

  useEffect(() => {
    setReporterAccount(myId);
  }, [myId]);
  // Back in the app: the list in the admin panel may have changed.
  useEffect(() => {
    const watch = AppState.addEventListener('change', next => {
      if (next === 'active') checkBugAccess();
    });
    return () => watch.remove();
  }, []);
  useEffect(() => onBugRequest(request => setFirst(now => now || request)), []);

  if (!myId || (!on && !first)) return null;
  const BugReporter = require('./BugReporter').default as typeof import('./BugReporter').default;
  // Another account starts with nothing of the one before.
  return <BugReporter key={myId} myId={myId} on={on} locked={locked} first={first} />;
};

export default BugReporterHost;
