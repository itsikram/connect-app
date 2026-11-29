// Device-lock gate in src/lib/deviceUnlock.ts, with the native module faked.

let mockHasNativeModule = true;
jest.mock('expo', () => ({
  requireOptionalNativeModule: jest.fn(() => (mockHasNativeModule ? {} : null)),
}));

const mockAuth = {
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: jest.fn(),
  authenticateAsync: jest.fn(),
};
jest.mock('expo-local-authentication', () => mockAuth);

const load = () => {
  let mod: typeof import('../src/lib/deviceUnlock');
  jest.isolateModules(() => {
    mod = require('../src/lib/deviceUnlock');
  });
  return mod!;
};

beforeEach(() => {
  // The system prompt has closed and the app is in front again.
  Object.defineProperty(require('react-native').AppState, 'currentState', {
    value: 'active',
    configurable: true,
  });
  mockHasNativeModule = true;
  mockAuth.getEnrolledLevelAsync.mockReset().mockResolvedValue(3);
  mockAuth.authenticateAsync.mockReset();
});

it('lets the action through when the phone has no lock set up', async () => {
  mockAuth.getEnrolledLevelAsync.mockResolvedValue(0);
  const { requireDeviceUnlock } = load();
  await expect(requireDeviceUnlock()).resolves.toBe(true);
  expect(mockAuth.authenticateAsync).not.toHaveBeenCalled();
});

it('lets the action through on a build without the native module', async () => {
  mockHasNativeModule = false;
  const { requireDeviceUnlock } = load();
  await expect(requireDeviceUnlock()).resolves.toBe(true);
  expect(mockAuth.authenticateAsync).not.toHaveBeenCalled();
});

it('asks for biometrics with the PIN fallback allowed', async () => {
  mockAuth.authenticateAsync.mockResolvedValue({ success: true });
  const { requireDeviceUnlock } = load();
  await expect(requireDeviceUnlock('Unlock to view')).resolves.toBe(true);
  expect(mockAuth.authenticateAsync).toHaveBeenCalledWith(
    expect.objectContaining({ promptMessage: 'Unlock to view', disableDeviceFallback: false }),
  );
});

it('works with only a device PIN set up', async () => {
  mockAuth.getEnrolledLevelAsync.mockResolvedValue(1);
  mockAuth.authenticateAsync.mockResolvedValue({ success: true });
  const { requireDeviceUnlock } = load();
  await expect(requireDeviceUnlock()).resolves.toBe(true);
  expect(mockAuth.authenticateAsync).toHaveBeenCalled();
});

it('reports a cancelled prompt and a failed check differently', async () => {
  const { requireDeviceUnlock } = load();
  mockAuth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'user_cancel' });
  await expect(requireDeviceUnlock()).rejects.toMatchObject({ code: 'cancelled' });

  mockAuth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'authentication_failed' });
  await expect(requireDeviceUnlock()).rejects.toMatchObject({ code: 'failed' });

  mockAuth.authenticateAsync.mockResolvedValueOnce({ success: false, error: 'lockout' });
  await expect(requireDeviceUnlock()).rejects.toMatchObject({ code: 'lockout' });
});

it('shares one prompt between calls made at the same time', async () => {
  mockAuth.authenticateAsync.mockResolvedValue({ success: true });
  const { requireDeviceUnlock } = load();
  await Promise.all([requireDeviceUnlock(), requireDeviceUnlock()]);
  expect(mockAuth.authenticateAsync).toHaveBeenCalledTimes(1);
});
