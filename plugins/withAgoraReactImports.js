// iOS only: react-native-agora (4.5.x, still in 4.6.4) includes React Native
// headers with quotes, e.g. `#import "RCTBridge.h"`. Since React Native 0.86
// the iPhone build uses the prebuilt React.framework, whose headers are only
// reachable as <React/RCTBridge.h>, so Xcode stops with
// "'RCTBridge.h' file not found". This rewrites those includes in Agora's iOS
// sources during `expo prebuild` (EAS and scripts/ios/cloud-mac.sh both run it).
// The angle form also works when React Native is built from source.
// Android is not touched.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

const QUOTED_REACT_HEADER = /#(import|include) "(RCT[A-Za-z0-9_]+\.h)"/g;

const fixReactImports = source => source.replace(QUOTED_REACT_HEADER, '#$1 <React/$2>');

const agoraIosDir = projectRoot => {
  try {
    const pkg = require.resolve('react-native-agora/package.json', { paths: [projectRoot] });
    return path.join(path.dirname(pkg), 'ios');
  } catch (_) {
    return null;
  }
};

const withAgoraReactImports = config =>
  withDangerousMod(config, [
    'ios',
    async mod => {
      const dir = agoraIosDir(mod.modRequest.projectRoot);
      if (!dir || !fs.existsSync(dir)) return mod;
      for (const name of fs.readdirSync(dir)) {
        if (!/\.(h|m|mm)$/.test(name)) continue;
        const file = path.join(dir, name);
        const before = fs.readFileSync(file, 'utf8');
        const after = fixReactImports(before);
        if (after !== before) fs.writeFileSync(file, after);
      }
      return mod;
    },
  ]);

module.exports = withAgoraReactImports;
module.exports.fixReactImports = fixReactImports;
