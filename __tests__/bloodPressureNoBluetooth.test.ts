// Expo Go, the web build and APKs built before Bluetooth was added have no
// native BleManager module; react-native-ble-manager then throws as soon as
// it is imported. The app must still start, and the Blood pressure screen
// falls back to typed-in readings.
test('without the native Bluetooth module nothing breaks at import', async () => {
  jest.doMock('react-native-ble-manager', () => {
    throw new Error('BleManagerModule not found');
  });
  const lib = require('../src/lib/bpCuffNative');
  expect(lib.isCuffBluetoothAvailable()).toBe(false);
  expect(await lib.prepareBluetooth()).toMatchObject({ ok: false, reason: 'unsupported' });
});
