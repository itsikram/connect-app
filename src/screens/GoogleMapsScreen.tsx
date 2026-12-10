import React from 'react';
import GoogleWebScreen from './GoogleWebScreen';

const MAPS = 'https://www.google.com/maps';
const nearby = (query: string) =>
  `${MAPS}/search/?api=1&query=${encodeURIComponent(query)}`;

const GoogleMapsScreen = () => (
  <GoogleWebScreen
    route="GoogleMaps"
    title="Maps"
    homeUrl={MAPS}
    accentColor="#34A853"
    search={{ placeholder: 'Search places', toUrl: nearby }}
    shortcuts={[
      { key: 'directions', label: 'Directions', icon: 'directions', url: `${MAPS}/dir/?api=1` },
      { key: 'food', label: 'Restaurants', icon: 'restaurant', url: nearby('restaurants near me') },
      { key: 'hospital', label: 'Hospitals', icon: 'local-hospital', url: nearby('hospitals near me') },
      { key: 'fuel', label: 'Fuel', icon: 'local-gas-station', url: nearby('fuel station near me') },
      { key: 'atm', label: 'ATMs', icon: 'atm', url: nearby('atm near me') },
    ]}
    webViewProps={{ geolocationEnabled: true }}
  />
);

export default GoogleMapsScreen;
