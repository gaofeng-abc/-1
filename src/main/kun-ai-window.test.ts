import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  createKunAiWindowEnvironment,
  createKunGuiLaunch,
  createKunRuntimeArchiveStamp,
  collectKunRendererStylesheetPaths,
  createKunRuntimeExtractRequest,
  formatNativeKunAgentsBlock,
  isPackagedKunRuntimeReady,
  ensureKunAgentsInstructions,
  HK_KUN_AGENTS_MANAGED_START,
  runKunRuntimeExtractRequest,
  resolveKunDefaultWorkspaceProjectPath,
  resolveKunRootPath,
  resolveKunPreloadPath,
  sanitizeEnvForNestedElectron
} from './kun-ai-window';

describe('Kun AI window launcher', () => {
  it('collects local renderer stylesheets for the file:// fallback', () => {
    const rendererHtml = 'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE/kun-runtime/Kun-0.2.23/out/renderer/index.html';
    const stylesheets = collectKunRendererStylesheetPaths(
      rendererHtml,
      [
        '<link rel="stylesheet" crossorigin href="./assets/index-A.css">',
        '<link href="./assets/terminal-B.css" rel="stylesheet">',
        '<link rel="icon" href="./assets/icon.svg">',
        '<link rel="stylesheet" href="https://example.test/remote.css">'
      ].join('\n')
    ).map((path) => path.replace(/\\/g, '/'));

    expect(stylesheets).toEqual([
      'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE/kun-runtime/Kun-0.2.23/out/renderer/assets/index-A.css',
      'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE/kun-runtime/Kun-0.2.23/out/renderer/assets/terminal-B.css'
    ]);
  });

  it('uses a shell for Windows command shims', () => {
    const launch = createKunGuiLaunch({
      kunRoot: 'C:/Kun-0.2.23',
      platform: process.platform,
      exists: () => true
    });

    expect(launch.ok).toBe(true);
    if (!launch.ok) return;

    if (launch.command.toLowerCase().endsWith('.cmd')) {
      expect(launch.shell).toBe(true);
    }
  });

  it('passes IDE bridge and matching window bounds to the native Kun window', () => {
    const env = createKunAiWindowEnvironment(
      {
        currentProjectPath: 'D:/Project/demo/demo.hkproj',
        bridge: {
          baseUrl: 'http://127.0.0.1:18899',
          token: 'bridge-token'
        },
        bounds: {
          width: 1440,
          height: 900,
          x: 20,
          y: 30
        }
      },
      { PATH: 'x' }
    );

    expect(env).toMatchObject({
      HK_IDE_BRIDGE_URL: 'http://127.0.0.1:18899',
      HK_IDE_BRIDGE_TOKEN: 'bridge-token',
      HK_IDE_CURRENT_PROJECT_PATH: 'D:/Project/demo/demo.hkproj',
      HK_IDE_INTEGRATION: '1',
      HK_IDE_FULLSCREEN: '0',
      HK_IDE_WINDOW_WIDTH: '1440',
      HK_IDE_WINDOW_HEIGHT: '900',
      HK_IDE_WINDOW_X: '20',
      HK_IDE_WINDOW_Y: '30'
    });
  });

  it('writes native Kun AGENTS.md instructions without deleting user content', async () => {
      const home = mkdtempSync(join(tmpdir(), 'hk-kun-home-'));
    try {
      const projectPath = join(home, 'Project', 'Demo.hkproj');
      const globalAgentsPath = join(home, '.kun', 'AGENTS.md');
      mkdirSync(join(home, '.kun'), { recursive: true });
      await writeFile(globalAgentsPath, 'User note.\n', 'utf8');

      const written = await ensureKunAgentsInstructions(projectPath, home);

      expect(written.map((path) => path.replace(/\\/g, '/'))).toContain(`${home.replace(/\\/g, '/')}/.kun/AGENTS.md`);
      expect(readFileSync(globalAgentsPath, 'utf8')).toContain('User note.');
      expect(readFileSync(globalAgentsPath, 'utf8')).toContain(HK_KUN_AGENTS_MANAGED_START);
      expect(readFileSync(globalAgentsPath, 'utf8')).toContain('HK64S103');
      expect(readFileSync(globalAgentsPath, 'utf8')).toContain('A. HK64S103\uff08\u63a8\u8350\uff09');
      expect(readFileSync(globalAgentsPath, 'utf8')).toContain('B. HK64S102');
      expect(readFileSync(globalAgentsPath, 'utf8')).toContain('C. HK64S104');
      expect(readFileSync(globalAgentsPath, 'utf8')).toContain('D. \u81ea\u5b9a\u4e49\u8f93\u5165');
      expect(readFileSync(globalAgentsPath, 'utf8')).toContain('\u4e0d\u652f\u6301\u5176\u4ed6\u82af\u7247\u4ee3\u7801\u3002');
      expect(readFileSync(join(home, '.kun', 'default_workspace', 'AGENTS.md'), 'utf8')).toContain('\u4e2d\u6587\u9009\u9879\u5f62\u5f0f');
      expect(readFileSync(join(home, '.kun', 'default_workspace', 'AGENTS.md'), 'utf8')).toContain('request_user_input');
      expect(readFileSync(join(home, '.kun', 'default_workspace', 'AGENTS.md'), 'utf8')).toContain('4 \u4e2a\u9009\u9879');
      expect(readFileSync(join(home, '.kun', 'default_workspace', 'AGENTS.md'), 'utf8')).not.toContain('stm32f10x');
      expect(readFileSync(join(home, '.kun', 'default_workspace', 'AGENTS.md'), 'utf8')).not.toContain('STM32F103_TARGET_REQUIRED');
       expect(() => readFileSync(join(home, '.kun', 'default_workspace', 'hk64s8x.h'), 'utf8')).toThrow();
       const defaultProject = readFileSync(resolveKunDefaultWorkspaceProjectPath(home), 'utf8');
       expect(defaultProject).toContain('"mcu": "HK64S103"');
       expect(defaultProject).not.toContain('"path": "hk64s8x.h"');
       expect(defaultProject).toContain('"includePaths": []');
      expect(readFileSync(join(home, 'Project', 'AGENTS.md'), 'utf8')).toContain('PA_POE');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('writes mixed-polarity seven-segment wiring guidance into native Kun instructions', () => {
    const block = formatNativeKunAgentsBlock();

    expect(block).toContain('\u6570\u7801\u7ba1\u4efb\u52a1\u4e0d\u5f97\u53ea\u95ee');
    expect(block).toContain('\u6df7\u5408\u6781\u6027');
    expect(block).toContain('PB7..PB0 = A,B,C,D,E,F,G,DP');
    expect(block).toContain('PA2,PA3,PA5,PA6 = COM0..COM3');
    expect(block).toContain('COM0/COM1');
    expect(block).toContain('COM2/COM3');
    expect(block).toContain('\u81ea\u5b9a\u4e49');
  });

  it('does not rewrite a user-owned Kun workspace header now that the IDE SDK is external', async () => {
    const home = mkdtempSync(join(tmpdir(), 'hk-kun-home-'));
    try {
      const workspace = join(home, '.kun', 'default_workspace');
      mkdirSync(workspace, { recursive: true });
      await writeFile(join(workspace, 'hk64s8x.h'), '#define PA_POE (*(volatile unsigned char*)0x35)\n', 'utf8');

      await ensureKunAgentsInstructions('', home);

      const header = readFileSync(join(workspace, 'hk64s8x.h'), 'utf8');
      expect(header).toBe('#define PA_POE (*(volatile unsigned char*)0x35)\n');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('marks hidden Kun prewarm launches through the environment', () => {
    const env = createKunAiWindowEnvironment(
      {
        currentProjectPath: '',
        bridge: {
          baseUrl: 'http://127.0.0.1:18899',
          token: 'bridge-token'
        }
      },
      {},
      { hiddenPrewarm: true }
    );

    expect(env.HK_IDE_PREWARM_HIDDEN).toBe('1');
    expect(env.HK_IDE_INTEGRATION).toBe('1');
  });

  it('passes the fast reveal channel to hidden Kun launches', () => {
    const env = createKunAiWindowEnvironment(
      {
        currentProjectPath: '',
        bridge: {
          baseUrl: 'http://127.0.0.1:18899',
          token: 'bridge-token'
        }
      },
      {},
      {
        hiddenPrewarm: true,
        revealChannel: {
          readyFile: 'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE/kun-reveal-ready.json',
          token: 'reveal-token'
        }
      }
    );

    expect(env.HK_IDE_REVEAL_READY_FILE).toBe('C:/Users/test/AppData/Roaming/HK64S8x_C_IDE/kun-reveal-ready.json');
    expect(env.HK_IDE_REVEAL_TOKEN).toBe('reveal-token');
  });

  it('does not mark normal Kun window launches as hidden prewarm launches', () => {
    const env = createKunAiWindowEnvironment(
      {
        currentProjectPath: '',
        bridge: {
          baseUrl: 'http://127.0.0.1:18899',
          token: 'bridge-token'
        }
      },
      {}
    );

    expect(env.HK_IDE_PREWARM_HIDDEN).toBeUndefined();
  });

  it('strips inherited Electron env vars before launching nested Kun', () => {
    const env = createKunAiWindowEnvironment(
      {
        currentProjectPath: '',
        bridge: {
          baseUrl: 'http://127.0.0.1:18899',
          token: 'bridge-token'
        }
      },
      {
        PATH: 'x',
        ELECTRON_RUN_AS_NODE: '1',
        ELECTRON_NO_ASAR: '1',
        ELECTRON_RENDERER_URL: 'http://localhost:5173'
      }
    );

    expect(env.ELECTRON_RUN_AS_NODE).toBeUndefined();
    expect(sanitizeEnvForNestedElectron({ ELECTRON_RUN_AS_NODE: '1', FOO: 'bar' })).toEqual({ FOO: 'bar' });
  });

  it('extracts the packaged Kun runtime directly through tar without PowerShell', () => {
    expect(createKunRuntimeExtractRequest('D:/app/resources/Kun-0.2.23-runtime.zip', 'C:/Users/test/kun-runtime', 'win32')).toEqual({
      command: 'tar.exe',
      args: ['-xf', 'D:/app/resources/Kun-0.2.23-runtime.zip', '-C', 'C:/Users/test/kun-runtime']
    });
  });

  it('builds a stable archive stamp from the packaged Kun runtime zip metadata', () => {
    const archivePath = resolve(process.cwd(), 'build/Kun-0.2.23-runtime.zip');
    if (!existsSync(archivePath)) return;

    const stamp = createKunRuntimeArchiveStamp(archivePath, '0.0.10');
    expect(stamp).toMatch(/^Kun-0\.2\.23-runtime\.zip:0\.0\.10:\d+:\d+$/);
    expect(createKunRuntimeArchiveStamp(archivePath, '0.0.8')).not.toBe(stamp);
    expect(createKunRuntimeArchiveStamp(join(process.cwd(), 'missing-kun-runtime.zip'))).toBeNull();
  });

  it('runs packaged Kun runtime extraction asynchronously instead of blocking the main process', async () => {
    const child = new EventEmitter() as EventEmitter & {
      stderr: EventEmitter;
      unref: () => void;
    };
    child.stderr = new EventEmitter();
    child.unref = () => undefined;
    let spawnCommand = '';
    let spawnArgs: string[] = [];

    const resultPromise = runKunRuntimeExtractRequest(
      { command: 'tar.exe', args: ['-xzf', 'runtime.tar.gz', '-C', 'runtime'] },
      (command, args) => {
        spawnCommand = command;
        spawnArgs = args;
        queueMicrotask(() => child.emit('close', 0));
        return child as never;
      }
    );

    await expect(resultPromise).resolves.toEqual({ ok: true });
    expect(spawnCommand).toBe('tar.exe');
    expect(spawnArgs).toEqual(['-xzf', 'runtime.tar.gz', '-C', 'runtime']);
    expect(readFileSync(resolve(process.cwd(), 'src/main/kun-ai-window.ts'), 'utf8')).not.toContain('spawnSync');
  });

  it('requires IDE-host UI assets before treating the packaged Kun runtime as ready', () => {
    const root = 'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE/kun-runtime/Kun-0.2.23';
    const existing = new Set([
      `${root}/package.json`,
      `${root}/node_modules`,
      `${root}/out/main/index.js`
    ]);

    expect(
      isPackagedKunRuntimeReady({
        kunRoot: root,
        platform: 'win32',
        exists: (path) => existing.has(path.replace(/\\/g, '/'))
      })
    ).toBe(false);

    existing.add(`${root}/out/main/ide-host.js`);
    existing.add(`${root}/out/renderer/index.html`);
    existing.add(`${root}/out/preload/index.cjs`);
    existing.add(`${root}/kun/dist/cli/serve-entry.js`);
    expect(
      isPackagedKunRuntimeReady({
        kunRoot: root,
        platform: 'win32',
        exists: (path) => existing.has(path.replace(/\\/g, '/'))
      })
    ).toBe(true);
  });

  it('prefers preload cjs when present', () => {
    const root = 'C:/Users/test/Kun-0.2.23';
    expect(
      resolveKunPreloadPath(root, (path) => path.replace(/\\/g, '/').endsWith('/out/preload/index.cjs'))
    ).toBe(join(root, 'out', 'preload', 'index.cjs'));
  });

  it('does not resolve the development Kun source from cwd when the IDE is packaged', () => {
    const root = resolveKunRootPath({
      isPackaged: true,
      cwd: 'D:/Project/HK_C_Compiler2',
      dirname: 'D:/Program Files/HK64S8x_C_IDE/resources/app.asar/out/main',
      resourcesPath: 'D:/Program Files/HK64S8x_C_IDE/resources',
      userDataPath: 'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE',
      envKunRoot: undefined,
      exists: (path) => path === 'D:\\Project\\HK_C_Compiler2\\Kun-0.2.23'
    });

    expect(root).toBe('D:\\Program Files\\HK64S8x_C_IDE\\resources\\Kun-0.2.23');
  });

  it('isolates packaged Kun runtime extraction by app version', () => {
    const userRoot = 'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE/kun-runtime/0.0.54/Kun-0.2.23';
    const readyFiles = new Set([
      `${userRoot}/package.json`,
      `${userRoot}/node_modules`,
      `${userRoot}/out/main/ide-host.js`,
      `${userRoot}/out/renderer/index.html`,
      `${userRoot}/out/preload/index.cjs`,
      `${userRoot}/kun/dist/cli/serve-entry.js`
    ]);
    const root = resolveKunRootPath({
      isPackaged: true,
      cwd: 'D:/Project/HK_C_Compiler2',
      dirname: 'D:/Program Files/HK64S8x_C_IDE/resources/app.asar/out/main',
      resourcesPath: 'D:/Program Files/HK64S8x_C_IDE/resources',
      userDataPath: 'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE',
      appVersion: '0.0.54',
      envKunRoot: undefined,
      exists: (path) => readyFiles.has(path.replace(/\\/g, '/'))
    });

    expect(root.replace(/\\/g, '/')).toBe(
      'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE/kun-runtime/0.0.54/Kun-0.2.23'
    );
  });

  it('prefers a ready bundled Kun runtime over a user-data extract', () => {
    const bundled = 'D:/Program Files/HK64S8x_C_IDE/resources/Kun-0.2.23';
    const user = 'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE/kun-runtime/Kun-0.2.23';
    const existing = new Set([
      `${bundled}/package.json`,
      `${bundled}/node_modules`,
      `${bundled}/out/main/ide-host.js`,
      `${bundled}/out/renderer/index.html`,
      `${bundled}/out/preload/index.cjs`,
      `${bundled}/kun/dist/cli/serve-entry.js`,
      `${user}/package.json`,
      `${user}/node_modules`,
      `${user}/out/main/ide-host.js`,
      `${user}/out/renderer/index.html`,
      `${user}/out/preload/index.cjs`,
      `${user}/kun/dist/cli/serve-entry.js`
    ]);

    const root = resolveKunRootPath(
      {
        isPackaged: true,
        cwd: 'D:/Project/HK_C_Compiler2',
        dirname: 'D:/Program Files/HK64S8x_C_IDE/resources/app.asar/out/main',
        resourcesPath: 'D:/Program Files/HK64S8x_C_IDE/resources',
        userDataPath: 'C:/Users/test/AppData/Roaming/HK64S8x_C_IDE',
        exists: (path) => existing.has(path.replace(/\\/g, '/'))
      },
      'win32'
    );

    expect(root.replace(/\\/g, '/')).toBe(bundled);
  });

  it('reports hosted launch readiness without a nested Electron binary', () => {
    const root = 'C:/Users/test/Kun-0.2.23';
    const existing = new Set([
      `${root}/package.json`,
      `${root}/node_modules`,
      `${root}/out/main/ide-host.js`,
      `${root}/out/renderer/index.html`,
      `${root}/out/preload/index.cjs`,
      `${root}/kun/dist/cli/serve-entry.js`
    ]);

    expect(
      createKunGuiLaunch({
        kunRoot: root,
        platform: 'win32',
        exists: (path) => existing.has(path.replace(/\\/g, '/'))
      }).ok
    ).toBe(true);
  });
});
