const { copyFile, mkdir } = require('node:fs/promises');
const path = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

module.exports = function withIonicons(config) {
  return withDangerousMod(config, ['android', async androidConfig => {
    const { projectRoot, platformProjectRoot } = androidConfig.modRequest;
    const source = require.resolve(
      '@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Ionicons.ttf',
      { paths: [projectRoot] }
    );
    const fontsDir = path.join(platformProjectRoot, 'app', 'src', 'main', 'assets', 'fonts');
    await mkdir(fontsDir, { recursive: true });
    await copyFile(source, path.join(fontsDir, 'ionicons.ttf'));
    return androidConfig;
  }]);
};
