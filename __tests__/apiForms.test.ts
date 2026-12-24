// Forms (posts, uploads) must leave the phone labelled as multipart: Android
// refuses to send them otherwise (src/lib/api.ts).
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true, default: { getItem: jest.fn(async () => null), multiRemove: jest.fn() },
}));
jest.mock('../src/lib/config', () => ({ __esModule: true, default: { API_BASE_URL: 'https://x/api', API_TIMEOUT: 1 }, API_ENDPOINTS: { AUTH: {} } }));
jest.mock('../src/lib/serverUrl', () => ({
  canFailover: () => false, failoverFrom: () => false, getServerList: () => [], resolveApiBaseUrl: async () => 'https://x/api',
}));

// Uploads keep the app working off the screen (backgroundWork.test.ts); not looked at here.
jest.mock('../src/lib/backgroundWork', () => ({ holdBackground: () => () => {}, isBackgroundHeld: () => false }));

import api from '../src/lib/api';

const typeOf = async (data: any, config = {}) => {
  let type = '';
  await api.post('/a', data, { ...config, adapter: async (request: any) => {
    type = String(request.headers['Content-Type']);
    return { data: {}, status: 200, statusText: '', headers: {}, config: request };
  } });
  return type;
};

it('labels a form as multipart, also when the caller did', async () => {
  expect(await typeOf(new FormData())).toBe('multipart/form-data');
  expect(await typeOf(new FormData(), { headers: { 'Content-Type': 'multipart/form-data' } })).toBe('multipart/form-data');
});

it('leaves other requests alone', async () => {
  expect(await typeOf({ a: 1 })).toMatch(/application\/json/);
});
