// Sessions and phone storage for the account tests (__tests__/account*.test.*).
const encode = (value: object) => (globalThis as any).Buffer.from(JSON.stringify(value)).toString('base64url');

/** A token as the server makes them: 30 days from now unless told otherwise. */
export const makeToken = (userId: string, { days = 30, n = 0 } = {}) =>
  [
    encode({ alg: 'HS256' }),
    encode({ user_id: userId, n, exp: Math.floor(Date.now() / 1000) + days * 86400 }),
    'signature',
  ].join('.');

/** What signing in as "ann" gives: user u-ann, profile p-ann. */
export const makeSession = (name: string, options = {}) => ({
  user_id: `u-${name}`,
  firstName: name[0].toUpperCase() + name.slice(1),
  surname: 'Test',
  email: `${name}@example.com`,
  profile: { _id: `p-${name}`, fullName: `${name[0].toUpperCase()}${name.slice(1)} Test`, username: name },
  accessToken: makeToken(`u-${name}`, options),
});

export const phoneStorage = new Map<string, string>();

/** AsyncStorage on a Map. */
export const asyncStorageMock = {
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => phoneStorage.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      phoneStorage.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      phoneStorage.delete(key);
    }),
    getAllKeys: jest.fn(async () => [...phoneStorage.keys()]),
    multiGet: jest.fn(async (keys: string[]) => keys.map(key => [key, phoneStorage.get(key) ?? null])),
    multiSet: jest.fn(async (pairs: [string, string][]) => {
      pairs.forEach(([key, value]) => phoneStorage.set(key, value));
    }),
    multiRemove: jest.fn(async (keys: string[]) => {
      keys.forEach(key => phoneStorage.delete(key));
    }),
  },
};

/** Puts a session in use, as a sign-in leaves it. */
export const signInAs = (name: string, options = {}) => {
  const session = makeSession(name, options);
  phoneStorage.set('user', JSON.stringify(session));
  phoneStorage.set('authToken', session.accessToken);
  return session;
};
