import React from 'react';
import GoogleWebScreen from './GoogleWebScreen';

/** Opens a quick app (admin → Quick Apps) inside Connect. */
const QuickAppWebScreen = ({ route }: { route?: { params?: { url?: string } } }) => {
  const url = String(route?.params?.url || '');
  return <GoogleWebScreen uri={/^https?:\/\//i.test(url) ? url : 'about:blank'} />;
};

export default QuickAppWebScreen;
