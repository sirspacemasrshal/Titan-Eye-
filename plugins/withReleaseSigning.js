// Signs Android release builds with the Titan Eye+ release key.
//
// The key and its passwords never enter the project: the build reads them
// from environment variables (see scripts/build-apks.sh, which loads them
// from ~/titan-eye-release-key/signing.properties):
//   TITAN_STORE_FILE, TITAN_STORE_PASSWORD, TITAN_KEY_ALIAS, TITAN_KEY_PASSWORD
// Without them a release build falls back to the debug key (as Expo's
// template does), which is fine for testing but cannot update installed apps.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// titan-release-signing';

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes(MARK)) return cfg;

    gradle = gradle.replace(
      /signingConfigs \{\n/,
      `signingConfigs {
        ${MARK}
        release {
            if (System.getenv('TITAN_STORE_FILE')) {
                storeFile file(System.getenv('TITAN_STORE_FILE'))
                storePassword System.getenv('TITAN_STORE_PASSWORD')
                keyAlias System.getenv('TITAN_KEY_ALIAS')
                keyPassword System.getenv('TITAN_KEY_PASSWORD')
            }
        }
`,
    );
    // Only the release build type: its line comes after "release {".
    gradle = gradle.replace(
      /(buildTypes \{[\s\S]*?release \{[\s\S]*?)signingConfig signingConfigs\.debug/,
      `$1signingConfig System.getenv('TITAN_STORE_FILE') ? signingConfigs.release : signingConfigs.debug`,
    );
    if (!gradle.includes("signingConfigs.release : signingConfigs.debug")) {
      throw new Error('withReleaseSigning: could not find the release signingConfig in app/build.gradle');
    }
    cfg.modResults.contents = gradle;
    return cfg;
  });
};
