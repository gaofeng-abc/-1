import type { BrowserWindowConstructorOptions } from 'electron';

type PresentableWindow = {
  once(event: 'ready-to-show', listener: () => void): void;
  webContents: {
    once(event: 'did-finish-load', listener: () => void): unknown;
    invalidate?: () => void;
  };
  show(): void;
  focus(): void;
};

export function createMainWindowOptions(preloadPath: string): BrowserWindowConstructorOptions {
  return {
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    title: '\u822a\u987aC\u4ee3\u7801\u7f16\u8bd1\u5668',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#e9f6ff',
      symbolColor: '#18324a',
      height: 34
    },
    backgroundColor: '#ffffff',
    show: false,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  };
}

export function installMainWindowPresentation(window: PresentableWindow): void {
  let shown = false;

  const showWorkbench = (): void => {
    if (shown) return;
    shown = true;
    window.webContents.invalidate?.();
    window.show();
    window.focus();
  };

  window.once('ready-to-show', showWorkbench);
  window.webContents.once('did-finish-load', () => {
    setTimeout(showWorkbench, 50);
  });
}
