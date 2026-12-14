import React from 'react';
import WebAppScreen from '../components/webapp/WebAppScreen';

/** Opens a quick app (admin → Quick Apps) inside Connect. */
const QuickAppWebScreen = ({ route }: { route?: { params?: { url?: string; title?: string } } }) => {
  const url = String(route?.params?.url || '');
  const title = String(route?.params?.title || 'Quick app');
  return (
    <WebAppScreen
      key={url}
      title={title}
      homeUrl={/^https?:\/\//i.test(url) ? url : 'about:blank'}
    />
  );
};

export default QuickAppWebScreen;
