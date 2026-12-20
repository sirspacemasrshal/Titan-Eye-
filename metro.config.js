// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The admin web app uses @powersync/web. Expo drops the "react-native"
// export condition on web, so add the condition the web SDK publishes its
// Metro-compatible build under.
// https://docs.powersync.com/client-sdks/frameworks/react-native-web-support
config.resolver.unstable_conditionsByPlatform.web.push('react-native-web');

module.exports = config;
