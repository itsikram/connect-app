import React from 'react';
import { ParlorScreen } from '../lib/parlor/ParlorScreen';
import { CallBreakTable } from '../lib/parlor/CallBreakTable';

const CallBreakGameScreen = () => <ParlorScreen game="callbreak" Table={CallBreakTable} />;

export default CallBreakGameScreen;
