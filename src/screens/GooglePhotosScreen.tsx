import React from 'react';
import GoogleWebScreen from './GoogleWebScreen';

const PHOTOS = 'https://photos.google.com';

const GooglePhotosScreen = () => (
  <GoogleWebScreen
    route="GooglePhotos"
    title="Photos"
    homeUrl={PHOTOS}
    accentColor="#F4B400"
    shortcuts={[
      { key: 'albums', label: 'Albums', icon: 'photo-album', url: `${PHOTOS}/albums` },
      { key: 'sharing', label: 'Sharing', icon: 'share', url: `${PHOTOS}/sharing` },
      { key: 'archive', label: 'Archive', icon: 'archive', url: `${PHOTOS}/archive` },
      { key: 'trash', label: 'Trash', icon: 'delete', url: `${PHOTOS}/trash` },
    ]}
  />
);

export default GooglePhotosScreen;
