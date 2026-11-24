const fs = require('fs');
const path = require('path');

// 1. Patch local node_modules if present
const localFiles = [
  'node_modules/eas-cli/build/build/android/prepareJob.js',
  'node_modules/eas-cli/build/build/ios/prepareJob.js',
  'node_modules/eas-cli/build/vcs/clients/git.js',
];

function patchFile(filePath) {
  if (fs.existsSync(filePath)) {
    let content = fs.readFileSync(filePath, 'utf8');
    const target = "const projectRootDirectory = (0, slash_1.default)(path_1.default.relative(await ctx.vcsClient.getRootPathAsync(), ctx.projectDir)) || '.';";
    const replacement = "let projectRootDirectory = (0, slash_1.default)(path_1.default.relative(await ctx.vcsClient.getRootPathAsync(), ctx.projectDir)) || '.';\n    if (path_1.default.isAbsolute(projectRootDirectory) || /^[a-zA-Z]:/.test(projectRootDirectory)) {\n        projectRootDirectory = '.';\n    }";

    if (content.includes(target)) {
      content = content.replace(target, replacement);
      fs.writeFileSync(filePath, content, 'utf8');
      console.log('Patched:', filePath);
    }
  }
}

localFiles.forEach(f => patchFile(path.resolve(__dirname, '..', f)));

// 2. Also patch npx cache on Windows so npx eas-cli build always uses the fix
if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
  const npxDir = path.join(process.env.LOCALAPPDATA, 'npm-cache', '_npx');
  if (fs.existsSync(npxDir)) {
    try {
      fs.readdirSync(npxDir).forEach(d => {
        patchFile(path.join(npxDir, d, 'node_modules', 'eas-cli', 'build', 'build', 'android', 'prepareJob.js'));
        patchFile(path.join(npxDir, d, 'node_modules', 'eas-cli', 'build', 'build', 'ios', 'prepareJob.js'));
      });
    } catch {}
  }
}
