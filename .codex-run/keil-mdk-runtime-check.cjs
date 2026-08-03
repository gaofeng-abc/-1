const { app, BrowserWindow } = require('electron');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

async function main() {
  await app.whenReady();

  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    webPreferences: {
      preload: resolve(__dirname, '../out/preload/index.mjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  await window.loadFile(resolve(__dirname, '../out/renderer/index.html'));
  await new Promise((resolveTimer) => setTimeout(resolveTimer, 1200));

  const image = await window.webContents.capturePage();
  const outputPath = join(__dirname, 'keil-mdk-current.png');
  mkdirSync(__dirname, { recursive: true });
  writeFileSync(outputPath, image.toPNG());
  console.log(`runtime smoke screenshot written: ${outputPath}`);
  app.quit();
}

main().catch((error) => {
  console.error(error);
  app.exit(1);
});
