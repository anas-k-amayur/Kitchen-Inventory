const fs = require('fs');
const path = require('path');

function patchFile(filePath) {
  if (fs.existsSync(filePath)) {
    let content = fs.readFileSync(filePath, 'utf8');
    const target = "const projectRootDirectory = (0, slash_1.default)(path_1.default.relative(await ctx.vcsClient.getRootPathAsync(), ctx.projectDir)) || '.';";
    const replacement = "let projectRootDirectory = (0, slash_1.default)(path_1.default.relative(await ctx.vcsClient.getRootPathAsync(), ctx.projectDir)) || '.';\n    if (path_1.default.isAbsolute(projectRootDirectory) || /^[a-zA-Z]:/.test(projectRootDirectory)) {\n        projectRootDirectory = '.';\n    }";

    if (content.includes(target)) {
      content = content.replace(target, replacement);
      fs.writeFileSync(filePath, content, 'utf8');
      console.log('Successfully patched:', filePath);
    } else if (content.includes("projectRootDirectory = '.'")) {
      console.log('Already patched:', filePath);
    }
  }
}

// 1. Local
const localFiles = [
  'node_modules/eas-cli/build/build/android/prepareJob.js',
  'node_modules/eas-cli/build/build/ios/prepareJob.js',
];
localFiles.forEach(f => patchFile(path.resolve(__dirname, '..', f)));

// 2. npm cache / _npx
const npxDir = path.join('C:', 'Users', 'Anask', 'AppData', 'Local', 'npm-cache', '_npx');
if (fs.existsSync(npxDir)) {
  try {
    fs.readdirSync(npxDir).forEach(d => {
      patchFile(path.join(npxDir, d, 'node_modules', 'eas-cli', 'build', 'build', 'android', 'prepareJob.js'));
      patchFile(path.join(npxDir, d, 'node_modules', 'eas-cli', 'build', 'build', 'ios', 'prepareJob.js'));
    });
  } catch (e) {
    console.error(e);
  }
}
