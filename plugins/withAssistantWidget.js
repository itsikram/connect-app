// Adds Connect's widgets to the iPhone app (Connect AI, Talk, Notes, Health,
// Ludo, Music): an extension called "ConnectAssistantWidget" with every Swift
// file and the icons of modules/connect-assistant-widget/widget, plus the
// files it shares with the app (SHARED). (Android's widgets are ordinary code
// in android/.)
//
// It uses the App Group of the share extension (app.json, expo-sharing): there
// the app leaves the language, who is signed in and the state of its player,
// and the widgets keep the last answers of the server. Without the group, as
// some sideloading tools leave it out, the widgets work in the phone's
// language and only open the app.
//
// The widgets ask the server themselves (https only, as the app) and their
// buttons are App Intents (iOS 17). Neither needs an entitlement or a key in
// Info.plist: Xcode links AppIntents because the Swift files import it.
const fs = require('fs');
const path = require('path');
const plist = require('@expo/plist').default;
const { withDangerousMod, withEntitlementsPlist, withXcodeProject } = require('@expo/config-plugins');

const TARGET = 'ConnectAssistantWidget';
const DEPLOYMENT_TARGET = '16.4';
const APP_GROUP = 'group.com.connect.app';
const GROUPS_KEY = 'com.apple.security.application-groups';
const ENTITLEMENTS = { [GROUPS_KEY]: [APP_GROUP] };
const EMBED_PHASE = 'Embed Connect AI Widgets';

const WIDGET_FOLDER = path.join('modules', 'connect-assistant-widget', 'widget');
// Listed by name: the app's module has more files in the same folders.
const SHARED = [
  path.join('modules', 'connect-assistant-widget', 'ios', 'AssistantShared.swift'),
  path.join('modules', 'connect-assistant-widget', 'ios', 'AssistantStore.swift'),
  path.join('modules', 'connect-share-inbox', 'ios', 'ConnectShareHandoff.swift'),
];
const ASSETS = 'Assets.xcassets';

const INFO_PLIST = {
  CFBundleDevelopmentRegion: '$(DEVELOPMENT_LANGUAGE)',
  CFBundleDisplayName: 'Connect',
  CFBundleExecutable: '$(EXECUTABLE_NAME)',
  CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)',
  CFBundleInfoDictionaryVersion: '6.0',
  CFBundleName: '$(PRODUCT_NAME)',
  CFBundlePackageType: 'XPC!',
  CFBundleShortVersionString: '$(MARKETING_VERSION)',
  CFBundleVersion: '$(CURRENT_PROJECT_VERSION)',
  NSExtension: { NSExtensionPointIdentifier: 'com.apple.widgetkit-extension' },
};

const swiftFiles = root => [
  ...fs.readdirSync(path.join(root, WIDGET_FOLDER)).filter(name => name.endsWith('.swift')).sort(),
  ...SHARED.map(file => path.basename(file)),
];

/** The extension has the shared files themselves, not the app's modules. */
const withoutAppModules = swift => swift.replace(/^import Connect\w+\r?\n/gm, '');

const writeFiles = (projectRoot, iosRoot) => {
  const folder = path.join(iosRoot, TARGET);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.cpSync(path.join(projectRoot, WIDGET_FOLDER), folder, { recursive: true });
  for (const file of SHARED) {
    const swift = fs.readFileSync(path.join(projectRoot, file), 'utf8');
    fs.writeFileSync(path.join(folder, path.basename(file)), withoutAppModules(swift));
  }
  fs.writeFileSync(path.join(folder, 'Info.plist'), plist.build(INFO_PLIST));
  fs.writeFileSync(path.join(folder, `${TARGET}.entitlements`), plist.build(ENTITLEMENTS));
};

const buildSettings = (bundleIdentifier, version, buildNumber) => ({
  ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS: 'NO',
  CODE_SIGN_ENTITLEMENTS: `"${TARGET}/${TARGET}.entitlements"`,
  CODE_SIGN_STYLE: 'Automatic',
  CURRENT_PROJECT_VERSION: `"${buildNumber}"`,
  GENERATE_INFOPLIST_FILE: 'NO',
  INFOPLIST_FILE: `"${TARGET}/Info.plist"`,
  IPHONEOS_DEPLOYMENT_TARGET: `"${DEPLOYMENT_TARGET}"`,
  LD_RUNPATH_SEARCH_PATHS: [
    '"$(inherited)"',
    '"@executable_path/Frameworks"',
    '"@executable_path/../../Frameworks"',
  ],
  MARKETING_VERSION: `"${version}"`,
  PRODUCT_BUNDLE_IDENTIFIER: `"${bundleIdentifier}"`,
  PRODUCT_NAME: '"$(TARGET_NAME)"',
  SKIP_INSTALL: 'YES',
  SWIFT_EMIT_LOC_STRINGS: 'NO',
  SWIFT_VERSION: '5.0',
  TARGETED_DEVICE_FAMILY: '"1,2"',
});

const addTarget = (project, { files, bundleIdentifier, version, buildNumber }) => {
  const objects = project.hash.project.objects;
  const exists = Object.values(project.pbxNativeTargetSection()).some(
    target => String(target?.name).replace(/"/g, '') === TARGET,
  );
  if (exists) return;

  const app = project.getFirstTarget().uuid;
  const settings = buildSettings(bundleIdentifier, version, buildNumber);
  const configurations = project.addXCConfigurationList(
    [
      {
        name: 'Debug',
        isa: 'XCBuildConfiguration',
        buildSettings: {
          ...settings,
          DEBUG_INFORMATION_FORMAT: 'dwarf',
          SWIFT_ACTIVE_COMPILATION_CONDITIONS: '"DEBUG $(inherited)"',
          SWIFT_OPTIMIZATION_LEVEL: '"-Onone"',
        },
      },
      {
        name: 'Release',
        isa: 'XCBuildConfiguration',
        buildSettings: {
          ...settings,
          DEBUG_INFORMATION_FORMAT: '"dwarf-with-dsym"',
          SWIFT_COMPILATION_MODE: 'wholemodule',
        },
      },
    ],
    'Release',
    `Build configuration list for PBXNativeTarget "${TARGET}"`,
  );
  const product = project.addProductFile(TARGET, {
    basename: `${TARGET}.appex`,
    explicitFileType: 'wrapper.app-extension',
    group: EMBED_PHASE,
    includeInIndex: 0,
    path: `${TARGET}.appex`,
    settings: { ATTRIBUTES: ['RemoveHeadersOnCopy'] },
    sourceTree: 'BUILT_PRODUCTS_DIR',
  });
  const target = {
    uuid: project.generateUuid(),
    pbxNativeTarget: {
      isa: 'PBXNativeTarget',
      name: TARGET,
      productName: TARGET,
      productReference: product.fileRef,
      productType: '"com.apple.product-type.app-extension"',
      buildConfigurationList: configurations.uuid,
      buildPhases: [],
      buildRules: [],
      dependencies: [],
    },
  };
  project.addToPbxNativeTargetSection(target);
  project.addToPbxProjectSection(target);
  const attributes = project.pbxProjectSection()[project.getFirstProject().uuid].attributes;
  attributes.TargetAttributes = {
    ...attributes.TargetAttributes,
    [target.uuid]: { CreatedOnToolsVersion: '15.1', ProvisioningStyle: 'Automatic' },
  };

  project.addBuildPhase(files, 'PBXSourcesBuildPhase', 'Sources', target.uuid);
  project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);
  project.addBuildPhase([ASSETS], 'PBXResourcesBuildPhase', 'Resources', target.uuid);

  // Into the app: Connect.app/PlugIns.
  const embed = project.addBuildPhase([], 'PBXCopyFilesBuildPhase', EMBED_PHASE, app, 'app_extension', '""');
  project.addToPbxBuildFileSection(product);
  embed.buildPhase.files.push({ value: product.uuid, comment: `${product.basename} in ${EMBED_PHASE}` });
  // addTargetDependency() does nothing in a project that has no dependency yet.
  objects.PBXTargetDependency = objects.PBXTargetDependency || {};
  objects.PBXContainerItemProxy = objects.PBXContainerItemProxy || {};
  project.addTargetDependency(app, [target.uuid]);

  const group = project.addPbxGroup([...files, ASSETS], TARGET, TARGET);
  project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
};

/** EAS makes the signing profile of every extension that is listed here. */
const withEasExtension = (config, bundleIdentifier) => {
  const eas = config.extra?.eas || {};
  const ios = eas.build?.experimental?.ios || {};
  const others = (ios.appExtensions || []).filter(extension => extension.targetName !== TARGET);
  const appExtensions = [...others, { targetName: TARGET, bundleIdentifier, entitlements: ENTITLEMENTS }];
  config.extra = {
    ...config.extra,
    eas: {
      ...eas,
      build: {
        ...eas.build,
        experimental: { ...eas.build?.experimental, ios: { ...ios, appExtensions } },
      },
    },
  };
  return config;
};

const withAssistantWidget = config => {
  if (![].concat(config.scheme || []).includes('connect')) {
    throw new Error('withAssistantWidget: the widgets open connect:// links, which app.json no longer has.');
  }
  const bundleIdentifier = `${config.ios.bundleIdentifier}.assistant`;
  config = withEasExtension(config, bundleIdentifier);
  config = withEntitlementsPlist(config, mod => {
    const groups = mod.modResults[GROUPS_KEY] || [];
    if (!groups.includes(APP_GROUP)) mod.modResults[GROUPS_KEY] = [...groups, APP_GROUP];
    return mod;
  });
  config = withDangerousMod(config, [
    'ios',
    async mod => {
      writeFiles(mod.modRequest.projectRoot, mod.modRequest.platformProjectRoot);
      return mod;
    },
  ]);
  return withXcodeProject(config, mod => {
    addTarget(mod.modResults, {
      files: swiftFiles(mod.modRequest.projectRoot),
      bundleIdentifier,
      version: mod.version || '1.0',
      buildNumber: mod.ios?.buildNumber || '1',
    });
    return mod;
  });
};

module.exports = withAssistantWidget;
module.exports.TARGET = TARGET;
module.exports.addTarget = addTarget;
module.exports.withoutAppModules = withoutAppModules;
module.exports.swiftFiles = swiftFiles;
