// The Google Play version is built without location, so it has no People
// nearby: nothing here reads a position or talks to the server.
type Original = typeof import('./nearbyPeople');

export const modeOf: Original['modeOf'] = () => null;
export const requestLocationPermission: Original['requestLocationPermission'] = async () => false;
