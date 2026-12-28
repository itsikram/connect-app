import React from 'react';
import { ParlorScreen } from '../lib/parlor/ParlorScreen';
import { PoolTable } from '../lib/parlor/PoolTable';

const PoolGameScreen = () => <ParlorScreen game="pool" Table={PoolTable} />;

export default PoolGameScreen;
