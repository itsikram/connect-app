import React from 'react';
import GoogleWebScreen from './GoogleWebScreen';

const GoogleMailScreen = () => (
  <GoogleWebScreen
    route="GoogleMail"
    title="Gmail"
    homeUrl="https://mail.google.com"
    accentColor="#EA4335"
    shortcuts={[
      {
        key: 'compose',
        label: 'Compose',
        icon: 'edit',
        url: 'https://mail.google.com/mail/?view=cm&fs=1',
      },
    ]}
  />
);

export default GoogleMailScreen;
