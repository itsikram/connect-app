import React, { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import type { RootState } from '../../store';
import { useAppLockShown } from '../../lib/appLockState';
import { onBugRequest, useReporterState, type BugRequest } from '../../lib/bugReport/reporterState';

/**
 * The bug button over every screen, while it is switched on in Menu > Bug
 * reports. Until then (or until that screen asks for something) nothing of it
 * is loaded.
 */
const BugReporterHost = () => {
  const myId = useSelector((state: RootState) => String((state.profile as any)?._id || ''));
  const { on } = useReporterState();
  const locked = useAppLockShown();
  const [first, setFirst] = useState<BugRequest | null>(null);

  useEffect(() => onBugRequest(request => setFirst(now => now || request)), []);

  if (!myId || (!on && !first)) return null;
  const BugReporter = require('./BugReporter').default as typeof import('./BugReporter').default;
  // Another account starts with nothing of the one before.
  return <BugReporter key={myId} myId={myId} on={on} locked={locked} first={first} />;
};

export default BugReporterHost;
