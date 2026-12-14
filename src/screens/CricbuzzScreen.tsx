import React from 'react';
import WebAppScreen, { WebAppShortcut } from '../components/webapp/WebAppScreen';

const CB = 'https://www.cricbuzz.com';

const SHORTCUTS: WebAppShortcut[] = [
  { key: 'live', label: 'Live scores', icon: 'live-tv', url: `${CB}/cricket-match/live-scores` },
  { key: 'recent', label: 'Results', icon: 'done-all', url: `${CB}/cricket-match/live-scores/recent-matches` },
  { key: 'upcoming', label: 'Upcoming', icon: 'upcoming', url: `${CB}/cricket-match/live-scores/upcoming-matches` },
  { key: 'schedule', label: 'Schedule', icon: 'event-note', url: `${CB}/cricket-schedule/upcoming-series/international` },
  { key: 'series', label: 'Series', icon: 'sports-cricket', url: `${CB}/cricket-schedule/series/all` },
  { key: 'news', label: 'News', icon: 'newspaper', url: `${CB}/cricket-news` },
  { key: 'videos', label: 'Videos', icon: 'play-circle-outline', url: `${CB}/cricket-videos` },
  { key: 'rankings', label: 'Rankings', icon: 'leaderboard', url: `${CB}/cricket-stats/icc-rankings/men/batting` },
];

const CricbuzzScreen = () => (
  <WebAppScreen
    title="Cricbuzz"
    homeUrl={`${CB}/`}
    accentColor="#009270"
    shortcuts={SHORTCUTS}
  />
);

export default CricbuzzScreen;
