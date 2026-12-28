// The Connect AI widgets themselves: Android and iPhone offer the same buttons
// as the app knows, in both languages, and the iPhone project gets its extension.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const root = path.join(__dirname, '..');
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const kotlin = 'android/app/src/main/java/com/connect/app/assistant';
const res = 'android/app/src/main/res';
const ios = 'modules/connect-assistant-widget';
const plugin = require('../plugins/withAssistantWidget');

// Buttons of the assistant, and buttons that open a screen of the app.
const LAUNCHES = ['ask', 'call', 'message', 'tasks', 'updates', 'voice'];
const OPENS = ['health', 'ludo', 'music', 'note', 'notes'];
const ALL = [...LAUNCHES, ...OPENS].sort();

describe('the same buttons everywhere', () => {
  it('Android', () => {
    const names = [...read(`${kotlin}/AssistantLaunch.kt`).matchAll(/const val \w+ = "(\w+)"/g)].map(m => m[1]);
    expect(names.sort()).toEqual(ALL);
  });
  it('iPhone', () => {
    const swift = read(`${ios}/ios/AssistantShared.swift`);
    const names = swift.match(/enum AssistantLaunch[^{]*\{\s*case ([\w, ]+)/)![1].split(', ');
    expect(names.sort()).toEqual(ALL);
  });
  it('the app', () => {
    const type = read('src/lib/assistantWidget.ts').match(/type AssistantLaunch = ([^;]+);/)![1];
    expect([...type.matchAll(/'(\w+)'/g)].map(m => m[1]).sort()).toEqual(LAUNCHES);
    const open = read('src/lib/assistantWidget.ts').match(/type AssistantOpenKind = ([^;]+);/)![1];
    expect([...open.matchAll(/'(\w+)'/g)].map(m => m[1]).sort()).toEqual(OPENS);
  });
});

it('the app and Android use the same names for the widgets', () => {
  const kinds = [...read(`${kotlin}/AssistantWidgets.kt`).matchAll(/"(\w+)" to Assistant\w+Widget::class/g)].map(m => m[1]);
  const type = read('src/lib/assistantWidget.ts').match(/type AssistantWidgetKind = ([^;]+);/)![1];
  expect(kinds.sort()).toEqual([...type.matchAll(/'(\w+)'/g)].map(m => m[1]).sort());
});

describe('Android', () => {
  const strings = (folder: string) =>
    new Map(
      [...read(`${res}/${folder}/assistant_widget.xml`).matchAll(/<string name="(\w+)">([^<]*)</g)].map(m => [m[1], m[2]]),
    );

  it('has every word in Bangla too', () => {
    const english = strings('values');
    const bangla = strings('values-bn');
    // The product name stays as it is.
    const missing = [...english.keys()].filter(key => !bangla.has(key));
    expect(missing.filter(key => english.get(key) !== 'Connect AI')).toEqual([]);
    expect([...bangla.keys()].filter(key => !english.has(key))).toEqual([]);
  });

  it('has a dark colour for every light one that needs it', () => {
    const colors = (folder: string) =>
      [...read(`${res}/${folder}/assistant_widget.xml`).matchAll(/<color name="(\w+)">/g)].map(m => m[1]);
    const light = colors('values');
    expect(colors('values-night').filter(name => !light.includes(name))).toEqual([]);
    for (const name of ['assistant_surface', 'assistant_text', 'assistant_hint', 'assistant_accent']) {
      expect(colors('values-night')).toContain(name);
    }
  });

  it('only uses views a home screen can draw', () => {
    const allowed = ['LinearLayout', 'FrameLayout', 'RelativeLayout', 'ImageView', 'TextView', 'ProgressBar'];
    // The two small windows over the home screen are the app's own: they may use any view.
    const windows = ['assistant_sheet.xml', 'assistant_edit.xml'];
    const layouts = fs
      .readdirSync(path.join(root, res, 'layout'))
      .filter((f: string) => f.startsWith('assistant_') && !windows.includes(f));
    for (const file of layouts) {
      const views = [...read(`${res}/layout/${file}`).matchAll(/<([A-Za-z.]+)[\s>]/g)].map(m => m[1]);
      expect([file, views.filter(view => !allowed.includes(view))]).toEqual([file, []]);
    }
  });

  it('keeps the widgets closed to other apps', () => {
    const manifest = read('android/app/src/main/AndroidManifest.xml');
    const parts = manifest.match(/<(receiver|activity|service)\s+android:name="com\.connect\.app\.assistant\.[^>]*>/g)!;
    // Seven widgets and the receiver of their buttons, the two small windows, the Music widget's player.
    expect(parts.filter(part => part.startsWith('<receiver'))).toHaveLength(8);
    expect(parts.filter(part => part.startsWith('<activity'))).toHaveLength(2);
    expect(parts.filter(part => part.startsWith('<service'))).toHaveLength(1);
    for (const part of parts) expect(part).toContain('android:exported="false"');
  });
});

describe('the iPhone project', () => {
  // The project that `expo prebuild` starts from, out of Expo's own template.
  const template = (): string => {
    const tar: Buffer = zlib.gunzipSync(fs.readFileSync(require.resolve('expo/template.tgz')));
    for (let at = 0; at < tar.length; ) {
      const name = tar.toString('utf8', at, at + 100).replace(/\0.*$/s, '');
      const size = parseInt(tar.toString('utf8', at + 124, at + 136), 8) || 0;
      if (name.endsWith('.xcodeproj/project.pbxproj')) return tar.toString('utf8', at + 512, at + 512 + size);
      at += 512 + Math.ceil(size / 512) * 512;
    }
    throw new Error('no Xcode project in expo/template.tgz');
  };
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'connect-widget-'));
  const file = path.join(folder, 'project.pbxproj');
  beforeAll(() => fs.writeFileSync(file, template()));
  afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));
  const make = () => {
    const project = require('xcode').project(file);
    project.parseSync();
    return project;
  };
  const options = {
    files: plugin.swiftFiles(root),
    bundleIdentifier: 'com.connect.app.assistant',
    version: '2.4.34',
    buildNumber: '7',
  };

  it('gets the extension once, inside the app and with all its files', () => {
    const project = make();
    plugin.addTarget(project, options);
    const once = project.writeSync();
    plugin.addTarget(project, options);
    expect(project.writeSync()).toBe(once);

    const targets = Object.values(project.pbxNativeTargetSection()).filter((t: any) => t.name === plugin.TARGET);
    expect(targets).toHaveLength(1);
    for (const swift of options.files) expect(once).toContain(`${swift} in Sources`);
    expect(once).toContain('Assets.xcassets in Resources');
    expect(once).toContain(`${plugin.TARGET}.appex in Embed Connect AI Widgets`);
    expect(once).toMatch(/PRODUCT_BUNDLE_IDENTIFIER = "?com\.connect\.app\.assistant"?;/);
    // Built before the app that carries it.
    expect(once).toMatch(/isa = PBXTargetDependency;\s*target = \w+ \/\* ConnectAssistantWidget \*\//);
  });

  it('compiles the shared files as they are, without the modules of the app', () => {
    expect(options.files).toEqual(expect.arrayContaining(['AssistantShared.swift', 'ConnectShareHandoff.swift', 'AssistantWidgets.swift']));
    const swift = plugin.withoutAppModules(read(`${ios}/ios/AssistantShared.swift`));
    expect(swift).not.toMatch(/^import Connect/m);
    expect(swift).toMatch(/^import Foundation$/m);
  });

  it('has a native module that is not named after the extension', () => {
    const pods = fs.readdirSync(path.join(root, ios, 'ios')).filter((name: string) => name.endsWith('.podspec'));
    expect(pods).toHaveLength(1);
    expect(pods[0]).not.toBe(`${plugin.TARGET}.podspec`);
    expect(read(`${ios}/ios/${pods[0]}`)).toContain(`s.name           = '${pods[0].replace('.podspec', '')}'`);
  });

  it('is in app.json', () => {
    const { plugins } = JSON.parse(read('app.json')).expo;
    expect(plugins).toContain('./plugins/withAssistantWidget');
  });
});
