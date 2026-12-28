import React from 'react';
import { ParlorScreen } from '../lib/parlor/ParlorScreen';
import { PoliceTable } from '../lib/parlor/PoliceTable';

const ChorPoliceGameScreen = () => <ParlorScreen game="police" Table={PoliceTable} />;

export default ChorPoliceGameScreen;
