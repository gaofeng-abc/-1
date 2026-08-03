import { describe, expect, it, vi } from 'vitest';
import { createMainWindowOptions, installMainWindowPresentation } from './window-presentation';

describe('main window presentation', () => {
  it('creates the workbench window hidden until the first renderer paint', () => {
    const options = createMainWindowOptions('C:/demo/preload/index.mjs');

    expect(options).toMatchObject({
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
        preload: 'C:/demo/preload/index.mjs',
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });
  });

  it('shows and repaints once ready-to-show fires', () => {
    const listeners = new Map<string, () => void>();
    const window = {
      once: vi.fn((event: string, listener: () => void) => {
        listeners.set(event, listener);
      }),
      webContents: {
        once: vi.fn(),
        invalidate: vi.fn()
      },
      show: vi.fn(),
      focus: vi.fn()
    };

    installMainWindowPresentation(window);
    listeners.get('ready-to-show')?.();

    expect(window.show).toHaveBeenCalledTimes(1);
    expect(window.focus).toHaveBeenCalledTimes(1);
    expect(window.webContents.invalidate).toHaveBeenCalledTimes(1);
  });

  it('uses did-finish-load as a fallback if ready-to-show is not emitted', () => {
    vi.useFakeTimers();
    const windowListeners = new Map<string, () => void>();
    const webContentsListeners = new Map<string, () => void>();
    const window = {
      once: vi.fn((event: string, listener: () => void) => {
        windowListeners.set(event, listener);
      }),
      webContents: {
        once: vi.fn((event: string, listener: () => void) => {
          webContentsListeners.set(event, listener);
        }),
        invalidate: vi.fn()
      },
      show: vi.fn(),
      focus: vi.fn()
    };

    installMainWindowPresentation(window);
    webContentsListeners.get('did-finish-load')?.();
    vi.advanceTimersByTime(50);

    expect(window.show).toHaveBeenCalledTimes(1);
    expect(window.focus).toHaveBeenCalledTimes(1);
    expect(window.webContents.invalidate).toHaveBeenCalledTimes(1);
    expect(windowListeners.has('ready-to-show')).toBe(true);
    vi.useRealTimers();
  });
});
