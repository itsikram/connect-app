import React from 'react';
import GoogleWebScreen from './GoogleWebScreen';

const DRIVE = 'https://drive.google.com/drive';

const GoogleDriveScreen = () => (
  <GoogleWebScreen
    route="GoogleDrive"
    title="Drive"
    homeUrl="https://drive.google.com"
    accentColor="#0F9D58"
    shortcuts={[
      { key: 'recent', label: 'Recent', icon: 'history', url: `${DRIVE}/recent` },
      { key: 'starred', label: 'Starred', icon: 'star', url: `${DRIVE}/starred` },
      { key: 'shared', label: 'Shared with me', icon: 'folder-shared', url: `${DRIVE}/shared-with-me` },
      { key: 'trash', label: 'Trash', icon: 'delete', url: `${DRIVE}/trash` },
    ]}
  />
);

export default GoogleDriveScreen;
