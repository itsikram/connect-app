// The iPhone share extension: plugins/withShareExtensionDetails.js changes the
// code that expo-sharing generates, and sideload builds must keep it.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const plugin = require('../plugins/withShareExtensionDetails');
const template = read(
  path.join(
    path.dirname(require.resolve('expo-sharing/package.json')),
    'plugin/template-files/ios/ShareIntoViewController.swift',
  ),
);
const handoff = read(path.join(root, 'modules/connect-share-inbox/ios/ConnectShareHandoff.swift'));
const swift = plugin.addHandoff(plugin.addJpegStep(template), handoff);

describe('the generated extension', () => {
  it('looks up the App Group it was signed with, and every file goes through that', () => {
    expect(swift).toContain('ConnectShareHandoff.groups(configured: _appGroupId).first ?? _appGroupId');
    expect(swift.split('connectShareDestination(appGroupId: appGroupId, fileName: fileName)')).toHaveLength(3);
    expect(swift).not.toContain('ShareIntoFileStore(appGroupId: appGroupId)?.makeDestination');
  });

  it('never closes without a word when a share cannot be handed over', () => {
    const start = swift.indexOf('private func handleShare()');
    const body = swift.slice(start, swift.indexOf('nonisolated private func processInputItems'));
    expect(body).toContain('connectCopyToClipboard(payload)');
    expect(body.match(/connectExplain\(/g)).toHaveLength(2);
  });

  it('holds the shared hand-off code once, without its import lines in the middle', () => {
    expect(swift.split('enum ConnectShareHandoff {')).toHaveLength(2);
    expect(swift.split('struct ConnectSharedItem: Codable {')).toHaveLength(2);
    expect(swift.slice(swift.indexOf('class ShareIntoViewController'))).not.toMatch(/^import /m);
  });

  it('can be made twice, and stops when expo-sharing changes its code', () => {
    expect(plugin.addHandoff(swift, handoff)).toBe(swift);
    expect(() => plugin.addHandoff(template.replace('openParentApp()', 'openApp()'), handoff)).toThrow(/update the plugin/);
  });
});

describe('app.config.js', () => {
  const config = read(path.join(root, 'app.json'));
  const configure = (sideload?: string) => {
    const before = process.env.SIDELOAD;
    if (sideload) process.env.SIDELOAD = sideload;
    else delete process.env.SIDELOAD;
    try {
      return require('../app.config')({ config: JSON.parse(config).expo });
    } finally {
      if (before === undefined) delete process.env.SIDELOAD;
      else process.env.SIDELOAD = before;
    }
  };
  const find = (plugins: any[], name: string) => plugins.find(entry => (Array.isArray(entry) ? entry[0] : entry) === name);

  it('leaves app.json alone in normal builds', () => {
    expect(configure()).toEqual(JSON.parse(config).expo);
  });

  it('keeps Connect in the share sheet of sideload builds, without push', () => {
    const { plugins, extra } = configure('1');
    expect(find(plugins, 'expo-sharing')[1].ios.enabled).toBe(true);
    // Before expo-sharing: config plugins run last to first.
    const names = plugins.map((entry: any) => (Array.isArray(entry) ? entry[0] : entry));
    expect(names.indexOf('./plugins/withShareExtensionDetails')).toBeGreaterThanOrEqual(0);
    expect(names.indexOf('./plugins/withShareExtensionDetails')).toBeLessThan(names.indexOf('expo-sharing'));
    expect(find(plugins, 'expo-notifications')[1].enableRemoteNotifications).toBe(false);
    expect(extra.sideload).toBe(true);
  });
});
