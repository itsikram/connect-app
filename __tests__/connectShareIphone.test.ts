// Connect Share's JavaScript side on iPhone (src/lib/connectShare/native.ts):
// the Expo module (modules/connect-nearby-share/ios) is found, its events
// arrive, the system pickers are used, and received photos and videos go to
// the Photos app. The Swift module itself is checked by the iOS build.

const mockIosListeners: Record<string, (event: { payload?: string }) => void> = {};

const mockModule = {
  addListener: jest.fn((name: string, fn: (event: { payload?: string }) => void) => {
    mockIosListeners[name] = fn;
    return { remove: jest.fn(() => delete mockIosListeners[name]) };
  }),
  describeFiles: jest.fn(async (uris: string[]) =>
    JSON.stringify(
      uris.map((uri) => ({ uri, name: 'x', size: 4321, mime: 'image/heic' })),
    ),
  ),
  pickFiles: jest.fn(async () => '[]'),
  sendLan: jest.fn(async () => 'done'),
  getInfo: jest.fn(async () =>
    JSON.stringify({
      deviceName: 'iPhone',
      network: { type: 'wifi', ssid: null, wifiEnabled: true, hotspot: false, internet: true, ips: [] },
      nfc: { supported: false, enabled: false, hce: false, reader: false },
      receiver: { running: false, port: 0 },
      sdk: 27,
    }),
  ),
};

jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: jest.fn(() => mockModule),
}));

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(async () => ({
    canceled: false,
    assets: [
      { uri: 'file:///var/mobile/Caches/ImagePicker/A1.heic', fileName: 'IMG_0001.HEIC', fileSize: 0, mimeType: 'image/heic' },
      { uri: 'file:///var/mobile/Caches/ImagePicker/B2.mov', fileName: 'IMG_0002.MOV', fileSize: 9000, mimeType: 'video/quicktime' },
    ],
  })),
  UIImagePickerPreferredAssetRepresentationMode: { Current: 'current', Compatible: 'compatible' },
  VideoExportPreset: { Passthrough: 0 },
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({
    canceled: false,
    assets: [{ uri: 'file:///var/mobile/Caches/DocumentPicker/report%20final.pdf', name: 'report final.pdf', size: 1200, mimeType: 'application/pdf' }],
  })),
}));

jest.mock('../src/lib/downloads', () => ({
  saveToDeviceGallery: jest.fn(async () => true),
}));

function loadNative() {
  const RN = require('react-native');
  RN.Platform.OS = 'ios';
  let loaded: typeof import('../src/lib/connectShare/native') | undefined;
  jest.isolateModules(() => {
    loaded = require('../src/lib/connectShare/native');
  });
  return loaded!;
}

describe('Connect Share on iPhone', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses the iPhone module and says it is an iPhone', async () => {
    const share = loadNative();
    expect(share.nearbySupported).toBe(true);
    expect(share.isIphone).toBe(true);
    const info = await share.native.info();
    expect(info?.deviceName).toBe('iPhone');
    expect(info?.nfc.supported).toBe(false);
  });

  it('picks photos and videos with the system picker, keeping names and filling in sizes', async () => {
    const share = loadNative();
    const ImagePicker = require('expo-image-picker');
    const files = await share.native.pick('media');
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(
      expect.objectContaining({ allowsMultipleSelection: true, selectionLimit: 0, mediaTypes: ['images', 'videos'], preferredAssetRepresentationMode: 'current' }),
    );
    expect(mockModule.pickFiles).not.toHaveBeenCalled();
    expect(files).toEqual([
      { uri: 'file:///var/mobile/Caches/ImagePicker/A1.heic', name: 'IMG_0001.HEIC', size: 4321, mime: 'image/heic' },
      { uri: 'file:///var/mobile/Caches/ImagePicker/B2.mov', name: 'IMG_0002.MOV', size: 9000, mime: 'video/quicktime' },
    ]);
  });

  it('picks files with the document picker', async () => {
    const share = loadNative();
    const DocumentPicker = require('expo-document-picker');
    const files = await share.native.pick('files');
    expect(DocumentPicker.getDocumentAsync).toHaveBeenCalledWith(expect.objectContaining({ multiple: true, copyToCacheDirectory: true }));
    expect(files[0]).toMatchObject({ name: 'report final.pdf', size: 1200, mime: 'application/pdf' });
  });

  it('passes events on and adds received photos and videos to Photos once', () => {
    const share = loadNative();
    const { saveToDeviceGallery } = require('../src/lib/downloads');
    const seen: any[] = [];
    const stop = share.onNativeEvent((event) => seen.push(event));
    const emit = (event: object) => mockIosListeners.ConnectNearbyShare({ payload: JSON.stringify(event) });

    emit({ type: 'offer', tid: 'abcdefgh1', files: [{ name: 'a.jpg', size: 3, mime: 'image/jpeg' }] });
    emit({ type: 'file', tid: 'abcdefgh1', index: 0, uri: 'file:///Documents/Connect%20Share/a.jpg', mime: 'image/jpeg' });
    emit({ type: 'file', tid: 'abcdefgh1', index: 0, uri: 'file:///Documents/Connect%20Share/a.jpg', mime: 'image/jpeg' });
    emit({ type: 'file', tid: 'abcdefgh1', index: 1, uri: 'file:///Documents/Connect%20Share/b.pdf', mime: 'application/pdf' });
    mockIosListeners.ConnectNearbyShare({ payload: 'not json' });

    expect(seen.map((e) => e.type)).toEqual(['offer', 'file', 'file', 'file']);
    expect(saveToDeviceGallery).toHaveBeenCalledTimes(1);
    expect(saveToDeviceGallery).toHaveBeenCalledWith('file:///Documents/Connect%20Share/a.jpg');
    stop();
    expect(mockIosListeners.ConnectNearbyShare).toBeUndefined();
  });

  it('sends over the local network through the module', async () => {
    const share = loadNative();
    const status = await share.native.sendLan({ tid: 'abcdefgh2', ip: '192.168.1.20', port: 53317, key: 'k', files: [] });
    expect(status).toBe('done');
    expect(mockModule.sendLan).toHaveBeenCalledWith(expect.objectContaining({ ip: '192.168.1.20', port: 53317 }));
  });
});
