const { existsSync, readdirSync, rmSync } = require('node:fs');
const { join } = require('node:path');

const retainedElectronLocales = new Set(['en-US.pak', 'zh-CN.pak']);

module.exports = async function afterPack(context) {
  pruneElectronLocales(context.appOutDir);
  pruneOptionalElectronDocs(context.appOutDir);
};

function pruneElectronLocales(appOutDir) {
  const localesDir = join(appOutDir, 'locales');
  if (!existsSync(localesDir)) return;

  let removedCount = 0;
  for (const entry of readdirSync(localesDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.pak')) continue;
    if (retainedElectronLocales.has(entry.name)) continue;
    rmSync(join(localesDir, entry.name), { force: true });
    removedCount += 1;
  }

  console.log(`afterPack: pruned ${removedCount} Electron locale files.`);
}

function pruneOptionalElectronDocs(appOutDir) {
  // Chromium license dump is large and not required for the IDE to run.
  const licenseHtml = join(appOutDir, 'LICENSES.chromium.html');
  if (!existsSync(licenseHtml)) return;
  rmSync(licenseHtml, { force: true });
  console.log('afterPack: removed LICENSES.chromium.html');
}

module.exports.pruneElectronLocales = pruneElectronLocales;
module.exports.pruneOptionalElectronDocs = pruneOptionalElectronDocs;
