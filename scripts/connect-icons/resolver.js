const path = require('path');

/**
 * Gives the app's own screens Connect's SVG icons (src/components/icons) when
 * they import an icon pack. Libraries, and the sets themselves, which fall back
 * to the pack for brand logos, still get the pack.
 */
const SETS = ['MaterialIcons', 'Ionicons', 'MaterialCommunityIcons', 'FontAwesome5'];
const PACK = /^(?:react-native-vector-icons|@expo\/vector-icons)(?:\/(.+))?$/;

function connectIconFile(projectRoot, originModulePath, moduleName) {
  const match = PACK.exec(moduleName);
  if (!match) return null;
  const from = path.relative(projectRoot, originModulePath).split(path.sep).join('/');
  const ours = (from.startsWith('src/') || from === 'App.tsx') && !from.startsWith('src/components/icons/');
  if (!ours) return null;
  const icons = path.join(projectRoot, 'src', 'components', 'icons');
  if (!match[1]) return path.join(icons, 'ConnectIcon.tsx');
  return SETS.includes(match[1]) ? path.join(icons, `${match[1]}.ts`) : null;
}

/** Wraps Metro's resolver. */
function withConnectIcons(config, projectRoot) {
  const next = config.resolver.resolveRequest;
  return {
    ...config,
    resolver: {
      ...config.resolver,
      resolveRequest: (context, moduleName, platform) => {
        const filePath = connectIconFile(projectRoot, context.originModulePath, moduleName);
        if (filePath) return { type: 'sourceFile', filePath };
        return (next || context.resolveRequest)(context, moduleName, platform);
      },
    },
  };
}

module.exports = { SETS, connectIconFile, withConnectIcons };
