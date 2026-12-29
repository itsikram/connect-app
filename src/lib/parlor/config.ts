// What differs between the three games in the shared screens.
import type { ParlorKey } from './types';

export interface ParlorConfig {
  key: ParlorKey;
  title: string;
  /** Its route in the Menu stack. */
  screen: string;
  /** Path of its page on the website, for shared links. */
  path: string;
  /** Start of a nearby game's id. */
  lanPrefix: string;
  seats: number;
  onlineText: string;
  localText: string;
  nearbyText: string;
}

export const CONFIG: Record<ParlorKey, ParlorConfig> = {
  police: {
    key: 'police',
    title: 'Chor Police',
    screen: 'ChorPoliceGame',
    path: 'chor-police-game',
    lanPrefix: 'lanpo-',
    seats: 4,
    onlineText: 'Invite or share an ID',
    localText: 'Pass the phone',
    nearbyText: '4 phones, no internet',
  },
  callbreak: {
    key: 'callbreak',
    title: 'Call Break',
    screen: 'CallBreakGame',
    path: 'call-break-game',
    lanPrefix: 'lancb-',
    seats: 4,
    onlineText: 'Invite or share an ID',
    localText: 'Pass the phone',
    nearbyText: '4 phones, no internet',
  },
  pool: {
    key: 'pool',
    title: '8 Ball Pool',
    screen: 'PoolGame',
    path: 'pool-game',
    lanPrefix: 'lanpl-',
    seats: 2,
    onlineText: 'Invite or share an ID',
    localText: 'Two on this phone',
    nearbyText: '2 phones, no internet',
  },
};
