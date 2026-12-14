import React from 'react';
import GoogleWebScreen from './GoogleWebScreen';

const CONTACTS = 'https://contacts.google.com';

const GoogleContactsScreen = () => (
  <GoogleWebScreen
    route="GoogleContacts"
    title="Contacts"
    homeUrl={CONTACTS}
    accentColor="#4285F4"
    shortcuts={[
      { key: 'new', label: 'New contact', icon: 'person-add', url: `${CONTACTS}/new` },
      { key: 'frequent', label: 'Frequent', icon: 'history', url: `${CONTACTS}/frequent` },
      { key: 'other', label: 'Other contacts', icon: 'contact-page', url: `${CONTACTS}/other` },
      { key: 'trash', label: 'Trash', icon: 'delete', url: `${CONTACTS}/trash` },
    ]}
  />
);

export default GoogleContactsScreen;
