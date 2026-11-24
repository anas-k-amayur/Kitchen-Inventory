const fs = require('fs');
const path = require('path');

const filesToPatch = [
  'node_modules/eas-cli/build/build/android/prepareJob.js',
  'node_modules/eas-cli/build/build/ios/prepareJob.js',
];

filesToPatch.forEach(file => {
  const fullPath = path.resolve(__dirname, '..', file);
  if (fs.existsSync(fullPath)) {
    let content = fs.readFileSync(fullPath, 'utf8');
    const target = 'const projectRootDirectory = (0, slash_1.default)(path_1.default.relative(await ctx.vcsClient.getRootPathAsync(), ctx.projectDir)) || \'.\';';
    const replacement = `let projectRootDirectory = (0, slash_1.default)(path_1.default.relative(await ctx.vcsClient.getRootPathAsync(), ctx.projectDir)) || '.';
    if (path_1.default.isAbsolute(projectRootDirectory) || /^[a-zA-Z]:/.test(projectRootDirectory)) {
        projectRootDirectory = '.';
    }`;
    if (content.includes(target)) {
      content = content.replace(target, replacement);
      fs.writeFileSync(fullPath, content, 'utf8');
      console.log(`Patched ${file} successfully.`);
    }
  }
});
