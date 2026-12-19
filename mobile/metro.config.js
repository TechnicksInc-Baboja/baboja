const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const defaultResolveRequest =
  config.resolver.resolveRequest ||
  ((context, moduleName, platform) =>
    context.resolveRequest(context, moduleName, platform));

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'android' && moduleName === 'react-native-worklets') {
    return { type: 'empty' };
  }
  return defaultResolveRequest(context, moduleName, platform);
};

module.exports = config;
