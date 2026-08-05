import { app, BrowserWindow, Menu, dialog, ipcMain, shell } from 'electron';
import { basename, dirname, join } from 'node:path';
import { access, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { HkProjectV2, SimulatorMode } from '../shared/project-schema';
import { buildProject } from './build-service';
import {
  programProjectMtp,
  programProjectOffline,
  readProjectOption,
  resetProjectTarget,
  testFlashConnection,
  writeProjectOption
} from './flash-program-service';
import { HardwareDebugService } from './hardware-debug-service';
import { runProjectTestWindow, type DeviceTestWindowId } from './device-test-service';
import { listSerialPorts } from './serial-flash-transport';
import { nodeSerialPortAdapter } from './serialport-adapter';
import { createMainWindowOptions, installMainWindowPresentation } from './window-presentation';
import {
  configureSdkHeaderService,
  ensureDefaultSdkHeader,
  getSdkHeaderConfig,
  saveSdkHeaderPath
} from './sdk-header-service';
import {
  createProjectFolder,
  deleteProjectEntry,
  ProjectFileAccessError,
  readProjectTextFile,
  writeProjectTextFile
} from './project-file-service';
import {
  createBundledExampleProjectOnDisk,
  createProjectOnDisk,
  loadProjectFromFile,
  saveProjectToFile,
  ProjectServiceError
} from './project-service';
import { registerKunAiIpcHandlers } from './kun-ai-ipc';
import { KunAiWindowManager } from './kun-ai-window';
import { KunIdeBridgeServer } from './kun-ide-bridge';
import { getLatestGitHubRelease, isAllowedGitHubReleaseUrl } from './update-service';

const __dirname = dirname(fileURLToPath(import.meta.url));
const hardwareDebugService = new HardwareDebugService();
const kunAiWindowManager = new KunAiWindowManager();
let mainWindow: BrowserWindow | null = null;
let currentProjectPath = '';
let activeFlashOperation: { senderId: number; cancelled: boolean } | null = null;

const kunIdeBridgeServer = new KunIdeBridgeServer({
  getCurrentProject: async () => ({ projectPath: currentProjectPath }),
  openProject: async (projectPath) => {
    const result = await toIpcResult(() => loadProjectFromFile(projectPath));
    if (result.ok) {
      currentProjectPath = result.value.projectPath;
      mainWindow?.webContents.send('project:externalOpen', result.value);
    }
    return result;
  },
  showProjectLocation: (projectPath) =>
    toIpcResult(async () => {
      shell.showItemInFolder(projectPath);
      return { projectPath };
    }),
  buildProject: (projectPath) => toIpcResult(() => buildProject(projectPath)),
  programMtp: (projectPath) => toIpcResult(() => programProjectMtp(projectPath)),
  programOffline: (projectPath) => toIpcResult(() => programProjectOffline(projectPath)),
  resetTarget: (projectPath) => toIpcResult(() => resetProjectTarget(projectPath))
});

function createWindow(): void {
  const window = new BrowserWindow(createMainWindowOptions(join(__dirname, '../preload/index.mjs')));
  mainWindow = window;
  installMainWindowPresentation(window);

  const devServerUrl = process.env.ELECTRON_RENDERER_URL;
  window.webContents.on('did-finish-load', () => {
    console.log(`[renderer] loaded ${window.webContents.getURL()}`);
  });
  window.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`[renderer] failed ${errorCode} ${errorDescription} ${validatedURL}`);
  });
  window.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    console.log(`[renderer:${level}] ${message} (${sourceId}:${line})`);
  });
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
    // Destroy the hosted Kun window so window-all-closed can quit cleanly.
    kunAiWindowManager.stop();
  });

  if (devServerUrl) {
    void window.loadURL(devServerUrl);
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

ipcMain.handle('app:getInfo', () => ({
  name: 'HK64S8x_C_IDE',
  version: app.getVersion(),
  supportedTargets: ['HK64S103', 'HK64S8101', 'HK64S8102'],
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  appPath: app.getAppPath(),
  executablePath: app.getPath('exe')
}));

ipcMain.handle('app:getSdkHeaderConfig', () =>
  toIpcResult(() => getSdkHeaderConfig())
);

ipcMain.handle('app:selectSdkHeaderPath', async () => {
  const selection = await dialog.showOpenDialog({
    title: 'Select shared hk64s8x.h SDK header',
    properties: ['openFile'],
    filters: [{ name: 'HK64S8x SDK Header', extensions: ['h'] }]
  });

  if (selection.canceled || selection.filePaths.length === 0) {
    return { ok: false, error: { code: 'SDK_HEADER_SELECT_CANCELED', message: 'Select hk64s8x.h SDK header canceled.' } };
  }

  return toIpcResult(() => saveSdkHeaderPath(selection.filePaths[0]));
});

ipcMain.handle('app:resetSdkHeaderPath', () => toIpcResult(() => saveSdkHeaderPath('')));

ipcMain.handle('app:showSdkHeaderInFolder', () =>
  toIpcResult(async () => {
    const config = await getSdkHeaderConfig();
    if (!config.effectiveHeaderPath) {
      throw new Error('SDK header path is not configured yet.');
    }
    shell.showItemInFolder(config.effectiveHeaderPath);
    return config;
  })
);

ipcMain.handle('app:quit', () => {
  mainWindow?.close();
  return { ok: true };
});

ipcMain.handle('app:getUserManual', () =>
  toIpcResult(async () => {
    const manual = await readBundledUserManual();
    return manual;
  })
);

ipcMain.handle('app:openUserManual', () =>
  toIpcResult(async () => {
    const manual = await readBundledUserManual();
    const manualPath = join(app.getPath('temp'), 'HK64S8x_C_IDE-user-manual.md');
    await writeFile(manualPath, manual.content, 'utf8');
    const openError = await shell.openPath(manualPath);
    if (openError) {
      throw new Error(openError);
    }
    return { manualPath };
  })
);

ipcMain.handle('app:openExternalUrl', (_event, value: unknown) =>
  toIpcResult(async () => {
    if (typeof value !== 'string' || !isAllowedGitHubReleaseUrl(value)) {
      throw new Error('Only HTTPS GitHub release links can be opened from the IDE.');
    }
    await shell.openExternal(value);
    return { url: value };
  })
);

ipcMain.handle('app:checkUpdates', () =>
  toIpcResult(async () => {
    const currentVersion = app.getVersion();
    const releaseRoot = await findReleaseRoot();
    const releases = releaseRoot ? await listLocalReleases(releaseRoot) : [];
    const latest = releases[0];
    const checkedAt = new Date().toISOString();

    try {
      const remote = await getLatestGitHubRelease();
      const comparison = compareVersions(currentVersion, remote.version);
      return {
        currentVersion,
        latestVersion: remote.version,
        latestPath: '',
        isLatest: comparison >= 0,
        currentIsNewer: comparison > 0,
        releaseCount: 1,
        checkedAt,
        source: 'github' as const,
        releaseUrl: remote.releaseUrl,
        downloadUrl: remote.downloadUrl,
        publishedAt: remote.publishedAt,
        releaseNotes: remote.releaseNotes
      };
    } catch (error) {
      return {
        currentVersion,
        latestVersion: latest?.version ?? currentVersion,
        latestPath: latest?.path ?? '',
        isLatest: !latest || compareVersions(currentVersion, latest.version) >= 0,
        currentIsNewer: Boolean(latest && compareVersions(currentVersion, latest.version) > 0),
        releaseCount: releases.length,
        checkedAt,
        source: 'local' as const,
        releaseUrl: '',
        downloadUrl: '',
        publishedAt: '',
        releaseNotes: '',
        fallbackWarning: error instanceof Error ? error.message : 'GitHub release check failed.'
      };
    }
  })
);

ipcMain.handle('flash:saveLogWithDialog', async (_event, text: string) => {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const selection = await dialog.showSaveDialog({
    title: 'Save Writer Output Log',
    defaultPath: `writer-output-${timestamp}.log`,
    filters: [
      { name: 'Log File', extensions: ['log', 'txt'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (selection.canceled || !selection.filePath) {
    return { ok: false, error: { code: 'FLASH_LOG_SAVE_CANCELED', message: 'Save log canceled.' } };
  }

  return toIpcResult(async () => {
    await writeFile(selection.filePath, text, 'utf8');
    return { filePath: selection.filePath };
  });
});

ipcMain.handle(
  'app:setWindowTheme',
  (event, payload: { backgroundColor: string; symbolColor: string }) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    window?.setTitleBarOverlay({
      color: payload.backgroundColor,
      symbolColor: payload.symbolColor,
      height: 34
    });
    return { ok: true };
  }
);

ipcMain.handle(
  'project:create',
  async (_event, payload: { projectDirectory: string; projectName: string; targetMcu?: string }) =>
    toIpcResult(async () => {
      const result = await createProjectOnDisk(payload.projectDirectory, payload.projectName, payload.targetMcu);
      currentProjectPath = result.projectPath;
      return result;
    })
);

ipcMain.handle('project:open', async (_event, projectPath: string) =>
  toIpcResult(async () => {
    const result = await loadProjectFromFile(projectPath);
    currentProjectPath = result.projectPath;
    return result;
  })
);

ipcMain.handle('project:openExample', async (_event, exampleId: string) =>
  toIpcResult(async () => {
    const result = await createBundledExampleProjectOnDisk(join(app.getPath('userData'), 'examples'), exampleId);
    currentProjectPath = result.projectPath;
    return result;
  })
);

ipcMain.handle(
  'project:build',
  async (_event, projectPath: string, options?: { onlySourcePaths?: string[] }) =>
    toIpcResult(() => buildProject(projectPath, options ?? {}))
);

ipcMain.handle(
  'project:showFileInFolder',
  async (_event, payload: { projectPath: string; filePath: string }) =>
    toIpcResult(async () => {
      shell.showItemInFolder(join(dirname(payload.projectPath), payload.filePath));
      return { ok: true };
    })
);

ipcMain.handle(
  'flash:programMtp',
  async (
    event,
    payload: {
      projectPath: string;
      optionPayload?: { startAddress: number; values: number[] };
    }
  ) => {
    if (activeFlashOperation) {
      return {
        ok: false as const,
        error: { code: 'FLASH_ALREADY_RUNNING', message: '\u5df2\u6709\u70e7\u5f55\u64cd\u4f5c\u6b63\u5728\u8fdb\u884c\u3002' }
      };
    }
    const operation = { senderId: event.sender.id, cancelled: false };
    activeFlashOperation = operation;
    return toIpcResult(() =>
      programProjectMtp(payload.projectPath, {
        ...(payload.optionPayload
          ? {
              optionStartAddress: payload.optionPayload.startAddress,
              optionBytes: payload.optionPayload.values
            }
          : {}),
        isCancelled: () => operation.cancelled,
        onProgress: (progress) => {
          event.sender.send('flash:progress', progress);
        }
      })
    ).finally(() => {
      if (activeFlashOperation === operation) activeFlashOperation = null;
    });
  }
);

ipcMain.handle('flash:programOffline', async (event, projectPath: string) => {
  if (activeFlashOperation) {
    return {
      ok: false as const,
      error: { code: 'FLASH_ALREADY_RUNNING', message: '\u5df2\u6709\u70e7\u5f55\u64cd\u4f5c\u6b63\u5728\u8fdb\u884c\u3002' }
    };
  }
  const operation = { senderId: event.sender.id, cancelled: false };
  activeFlashOperation = operation;
  return toIpcResult(() =>
    programProjectOffline(projectPath, {
      isCancelled: () => operation.cancelled,
      onProgress: (progress) => {
        event.sender.send('flash:progress', progress);
      }
    })
  ).finally(() => {
    if (activeFlashOperation === operation) activeFlashOperation = null;
  });
});

ipcMain.handle('flash:cancel', async (event) => {
  if (!activeFlashOperation || activeFlashOperation.senderId !== event.sender.id) {
    return { ok: true, value: { cancelled: false } };
  }
  activeFlashOperation.cancelled = true;
  return { ok: true, value: { cancelled: true } };
});

ipcMain.handle('flash:resetTarget', async (_event, payload: string | { projectPath: string; mode?: 'power' | 'software' }) => {
  const projectPath = typeof payload === 'string' ? payload : payload.projectPath;
  const mode = typeof payload === 'string' ? undefined : payload.mode;
  return toIpcResult(() => resetProjectTarget(projectPath, { mode }));
});


ipcMain.handle('flash:readOption', async (_event, projectPath: string) =>
  toIpcResult(() => readProjectOption(projectPath))
);

ipcMain.handle(
  'flash:writeOption',
  async (_event, payload: { projectPath: string; values: number[]; startAddress?: number }) =>
    toIpcResult(() =>
      writeProjectOption(payload.projectPath, payload.values, {
        startAddress: payload.startAddress
      })
    )
);

ipcMain.handle('flash:listPorts', async () =>
  toIpcResult(() => listSerialPorts(nodeSerialPortAdapter))
);

ipcMain.handle('flash:testConnection', async (_event, projectPath: string) =>
  toIpcResult(() => testFlashConnection(projectPath))
);

ipcMain.handle(
  'debug:hardware',
  async (
    _event,
    payload: {
      action:
        | 'enter'
        | 'exit'
        | 'run'
        | 'step'
        | 'stepOver'
        | 'stop'
        | 'refreshState'
        | 'setBreakpoint'
        | 'clearBreakpoint'
        | 'clearAllBreakpoints'
        | 'pollBreakpointStop';
      projectPath?: string;
      address?: number;
      simulator?: SimulatorMode;
    }
  ) =>
    toIpcResult(async () => {
      if (payload.action === 'enter') {
        if (!payload.projectPath) throw new Error('Project path is required to enter hardware debug mode.');
        return hardwareDebugService.enter(payload.projectPath, { simulator: payload.simulator });
      }
      if (payload.action === 'exit') return hardwareDebugService.exit();
      if (payload.action === 'run') return hardwareDebugService.run();
      if (payload.action === 'step') return hardwareDebugService.step();
      if (payload.action === 'stepOver') return hardwareDebugService.stepOver();
      if (payload.action === 'stop') return hardwareDebugService.stop();
      if (payload.action === 'refreshState') return hardwareDebugService.refreshState();
      if (payload.action === 'clearBreakpoint') {
        return hardwareDebugService.clearBreakpoint(payload.address);
      }
      if (payload.action === 'clearAllBreakpoints') return hardwareDebugService.clearAllBreakpoints();
      if (payload.action === 'pollBreakpointStop') return hardwareDebugService.pollBreakpointStop();
      if (payload.address === undefined) throw new Error('Breakpoint address is required.');
      return hardwareDebugService.setBreakpoint(payload.address);
    })
);

ipcMain.handle(
  'test:runWindow',
  async (
    _event,
    payload: {
      projectPath: string;
      windowId: DeviceTestWindowId;
      simulator?: SimulatorMode;
      writerIteration?: number;
      wordCount?: number;
    }
  ) =>
    toIpcResult(() =>
      runProjectTestWindow(payload.projectPath, payload.windowId, {
        simulator: payload.simulator,
        writerIteration: payload.writerIteration,
        wordCount: payload.wordCount
      })
    )
);

ipcMain.handle(
  'project:fileRead',
  async (_event, payload: { projectPath: string; filePath: string }) =>
    toIpcResult(() => readProjectTextFile(payload.projectPath, payload.filePath))
);

ipcMain.handle(
  'project:fileWrite',
  async (_event, payload: { projectPath: string; filePath: string; content: string }) =>
    toIpcResult(() => writeProjectTextFile(payload.projectPath, payload.filePath, payload.content))
);

ipcMain.handle(
  'project:folderCreate',
  async (_event, payload: { projectPath: string; folderPath: string }) =>
    toIpcResult(() => createProjectFolder(payload.projectPath, payload.folderPath))
);

ipcMain.handle(
  'project:entryDelete',
  async (_event, payload: { projectPath: string; entryPath: string }) =>
    toIpcResult(() => deleteProjectEntry(payload.projectPath, payload.entryPath))
);

ipcMain.handle('project:selectExternalCFile', async () => {
  const selection = await dialog.showOpenDialog({
    title: 'Add External C File',
    properties: ['openFile'],
    filters: [{ name: 'C Source File', extensions: ['c'] }]
  });

  if (selection.canceled || selection.filePaths.length === 0) {
    return { ok: false, error: { code: 'PROJECT_EXTERNAL_C_CANCELED', message: 'Add external C file canceled.' } };
  }

  return toIpcResult(async () => {
    const absolutePath = selection.filePaths[0];
    return {
      absolutePath,
      fileName: basename(absolutePath),
      content: await readFile(absolutePath, 'utf8')
    };
  });
});

ipcMain.handle('project:selectIncludeDirectory', async () => {
  const selection = await dialog.showOpenDialog({
    title: 'Select Include Directory',
    buttonLabel: 'Select Directory',
    properties: ['openDirectory', 'createDirectory']
  });

  if (selection.canceled || selection.filePaths.length === 0) {
    return { ok: false, error: { code: 'PROJECT_INCLUDE_DIRECTORY_CANCELED', message: 'Select include directory canceled.' } };
  }

  return { ok: true, value: { directoryPath: selection.filePaths[0] } };
});

ipcMain.handle(
  'project:save',
  async (_event, payload: { projectPath: string; project: HkProjectV2 }) =>
    toIpcResult(async () => {
      const result = await saveProjectToFile(payload.projectPath, payload.project);
      currentProjectPath = result.projectPath;
      return result;
    })
);

ipcMain.handle('project:openWithDialog', async () => {
  const selection = await dialog.showOpenDialog({
    title: 'Open HK64S8x Project',
    properties: ['openFile'],
    filters: [{ name: 'HK64S8x Project', extensions: ['hkproj', 'json'] }]
  });

  if (selection.canceled || selection.filePaths.length === 0) {
    return { ok: false, error: { code: 'PROJECT_OPEN_CANCELED', message: 'Open project canceled.' } };
  }

  return toIpcResult(async () => {
    const result = await loadProjectFromFile(selection.filePaths[0]);
    currentProjectPath = result.projectPath;
    return result;
  });
});

ipcMain.handle('project:saveWithDialog', async (_event, project: HkProjectV2) => {
  const selection = await dialog.showSaveDialog({
    title: 'Save HK64S8x Project',
    defaultPath: `${project.name}.hkproj`,
    filters: [{ name: 'HK64S8x Project', extensions: ['hkproj'] }]
  });

  if (selection.canceled || !selection.filePath) {
    return { ok: false, error: { code: 'PROJECT_SAVE_CANCELED', message: 'Save project canceled.' } };
  }

  return toIpcResult(async () => {
    const result = await saveProjectToFile(selection.filePath, project);
    currentProjectPath = result.projectPath;
    return result;
  });
});

ipcMain.handle('project:createWithDialog', async (_event, payload: { projectName: string; targetMcu?: string } | string) => {
  const projectName = typeof payload === 'string' ? payload : payload.projectName;
  const targetMcu = typeof payload === 'string' ? undefined : payload.targetMcu;
  const selection = await dialog.showOpenDialog({
    title: '\u9009\u62e9\u65b0\u9879\u76ee\u7684\u4fdd\u5b58\u4f4d\u7f6e',
    buttonLabel: '\u9009\u62e9\u6587\u4ef6\u5939',
    properties: ['openDirectory', 'createDirectory']
  });

  if (selection.canceled || selection.filePaths.length === 0) {
    return { ok: false, error: { code: 'PROJECT_CREATE_CANCELED', message: '\u5df2\u53d6\u6d88\u65b0\u5efa\u9879\u76ee\u3002' } };
  }

  return toIpcResult(async () => {
    const result = await createProjectOnDisk(join(selection.filePaths[0], projectName.trim()), projectName, targetMcu);
    currentProjectPath = result.projectPath;
    return result;
  });
});

registerKunAiIpcHandlers(ipcMain);

ipcMain.handle('kun:openAiWindow', async (event) =>
  toIpcResult(async () => {
    const bridge = await kunIdeBridgeServer.start();
    const senderWindow = BrowserWindow.fromWebContents(event.sender);
    const bounds = senderWindow?.getBounds();
    return kunAiWindowManager.open({
      currentProjectPath,
      bridge,
      bounds
    });
  })
);

void app.whenReady().then(() => {
  configureSdkHeaderService({ userDataPath: app.getPath('userData') });
  void ensureDefaultSdkHeader();
  Menu.setApplicationMenu(null);
  createWindow();
  // Prewarm an IDE-hosted Kun BrowserWindow (no nested Electron) so the first
  // toolbar click only needs to show an already-loaded UI.
  void kunAiWindowManager
    .prepareRuntime()
    .then((prepareResult) => {
      if (!prepareResult.ok) {
        console.warn(`[kun] runtime prepare failed: ${prepareResult.message}`);
      }
      return prewarmKunAiWindow();
    })
    .then((result) => {
      if (result.ok) {
        console.log('[kun] AI window is prewarmed in-process (hidden).');
        return;
      }
      console.warn(`[kun] AI window prewarm failed: ${result.message}`);
    });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

async function prewarmKunAiWindow(): Promise<{ ok: boolean; message: string }> {
  const bridge = await kunIdeBridgeServer.start();
  return kunAiWindowManager.prewarm({
    currentProjectPath,
    bridge
  });
}

async function findExistingPath(candidates: string[]): Promise<string | null> {
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

async function readBundledUserManual(): Promise<{ manualPath: string; content: string }> {
  const manualPath = await findExistingPath([
    join(app.getAppPath(), 'docs', 'user-manual.md'),
    join(__dirname, '../../docs/user-manual.md'),
    join(process.resourcesPath, 'docs', 'user-manual.md')
  ]);
  if (!manualPath) {
    throw new Error('User manual was not found in the application resources.');
  }
  return {
    manualPath,
    content: await readFile(manualPath, 'utf8')
  };
}

async function findReleaseRoot(): Promise<string | null> {
  const candidates = [
    join(dirname(app.getPath('exe')), '..'),
    join(dirname(app.getPath('exe')), '..', '..'),
    join(__dirname, '../../release'),
    join(app.getAppPath(), 'release')
  ];

  for (const candidate of candidates) {
    try {
      const entries = await readdir(candidate, { withFileTypes: true });
      if (entries.some((entry) => entry.isDirectory() && /^\d+\.\d+\.\d+$/.test(entry.name))) {
        return candidate;
      }
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

async function listLocalReleases(releaseRoot: string): Promise<Array<{ version: string; path: string }>> {
  const entries = await readdir(releaseRoot, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && /^\d+\.\d+\.\d+$/.test(entry.name))
    .map((entry) => ({ version: entry.name, path: join(releaseRoot, entry.name) }))
    .sort((left, right) => compareVersions(right.version, left.version));
}

function compareVersions(left: string, right: string): number {
  const leftParts = left.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const rightParts = right.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

app.on('window-all-closed', () => {
  kunAiWindowManager.stop();
  void kunIdeBridgeServer.stop();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

async function toIpcResult<T>(
  operation: () => Promise<T>
): Promise<{ ok: true; value: T } | { ok: false; error: { code: string; message: string; diagnostics?: unknown } }> {
  try {
    return { ok: true, value: await operation() };
  } catch (error) {
    if (error instanceof ProjectServiceError) {
      return {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          diagnostics: error.diagnostics
        }
      };
    }

    if (error instanceof ProjectFileAccessError) {
      return {
        ok: false,
        error: {
          code: error.code,
          message: error.message
        }
      };
    }

    return {
      ok: false,
      error: {
        code: 'PROJECT_OPERATION_FAILED',
        message: error instanceof Error ? error.message : 'Unknown project operation error.'
      }
    };
  }
}
