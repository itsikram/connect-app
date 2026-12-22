// iOS only: small source fixes for native libraries that do not compile yet
// against React Native 0.88's prebuilt React.framework. They are applied to
// node_modules during `expo prebuild` for iOS, so EAS and
// scripts/ios/cloud-mac.sh both get them; Android is never touched, and a
// library version that no longer needs a fix is left alone.
//
// Found by the GitHub Mac check (.github/workflows/ios-build-check.yml).
// When a library is upgraded, run that check and drop the fix it no longer needs.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

const FIXES = [
  {
    // 4.5.3 (and still 4.6.4): `#import "RCTBridge.h"` -> 'RCTBridge.h' file not
    // found, because the prebuilt framework's headers resolve only as <React/...>.
    // The angle form also works when React Native is built from source.
    pkg: 'react-native-agora',
    dir: 'ios',
    files: /\.(h|m|mm)$/,
    fix: source => source.replace(/#(import|include) "(RCT[A-Za-z0-9_]+\.h)"/g, '#$1 <React/$2>'),
  },
  {
    // 0.51.1 imports RCTImageShadowView.h and RCTImageView.h, which React Native
    // removed with the old architecture; nothing in the library uses them.
    // 0.52.0 drops the same two lines.
    pkg: 'react-native-image-crop-picker',
    dir: 'ios/src',
    files: /^ImageCropPicker\.h$/,
    fix: source =>
      source.replace(/^[ \t]*#import [<"](?:React\/)?RCTImage(?:ShadowView|View)\.h[>"][ \t]*\r?\n/gm, ''),
  },
];

const packageDir = (pkg, projectRoot) => {
  try {
    return path.dirname(require.resolve(`${pkg}/package.json`, { paths: [projectRoot] }));
  } catch (_) {
    return null;
  }
};

const applyFixes = projectRoot => {
  const changed = [];
  for (const { pkg, dir, files, fix } of FIXES) {
    const root = packageDir(pkg, projectRoot);
    const folder = root && path.join(root, dir);
    if (!folder || !fs.existsSync(folder)) continue;
    for (const name of fs.readdirSync(folder)) {
      if (!files.test(name)) continue;
      const file = path.join(folder, name);
      const before = fs.readFileSync(file, 'utf8');
      const after = fix(before);
      if (after !== before) {
        fs.writeFileSync(file, after);
        changed.push(`${pkg}/${dir}/${name}`);
      }
    }
  }
  return changed;
};

const withIosLibraryFixes = config =>
  withDangerousMod(config, [
    'ios',
    async mod => {
      applyFixes(mod.modRequest.projectRoot);
      return mod;
    },
  ]);

module.exports = withIosLibraryFixes;
module.exports.FIXES = FIXES;
module.exports.applyFixes = applyFixes;
