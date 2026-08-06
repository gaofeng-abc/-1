import { app, BrowserWindow } from 'electron';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, type ChildProcess } from 'node:child_process';
import type { KunIdeBridgeStatus } from './kun-ide-bridge';
import {
  formatKunGenerationPolicy,
  formatKunMandatoryPreflightPolicy
} from '../shared/kun-generation-policy';
import { STARTUP_EXAMPLE_MAIN_CODE } from '../shared/starter-code';

const moduleDirname = dirname(fileURLToPath(import.meta.url));

export const KUN_RUNTIME_ARCHIVE_STAMP_FILE = '.kun-runtime-archive-stamp';

export interface KunAiWindowLaunchContext {
  currentProjectPath: string;
  bridge: KunIdeBridgeStatus;
  bounds?: {
    width: number;
    height: number;
    x?: number;
    y?: number;
  };
}

export interface KunAiWindowLaunchResult {
  ok: boolean;
  code: string;
  message: string;
  pid?: number;
  command?: string;
  cwd?: string;
}

export type KunRuntimePrepareResult = { ok: true } | { ok: false; code: string; message: string };

export const HK_KUN_AGENTS_MANAGED_START = '<!-- HK64S8X_C_IDE_MANAGED_START -->';
export const HK_KUN_AGENTS_MANAGED_END = '<!-- HK64S8X_C_IDE_MANAGED_END -->';

export interface KunRuntimeExtractRequest {
  command: string;
  args: string[];
}

export type KunRuntimeSpawn = (
  command: string,
  args: string[],
  options: {
    windowsHide: boolean;
    stdio: ['ignore', 'ignore', 'pipe'];
  }
) => ChildProcess;

export interface KunRootPathOptions {
  isPackaged: boolean;
  cwd: string;
  dirname: string;
  resourcesPath: string;
  userDataPath: string;
  /** The packaged app version used to isolate extracted Kun runtimes. */
  appVersion?: string;
  envKunRoot?: string;
  exists: (path: string) => boolean;
}

export interface KunGuiLaunchOptions {
  kunRoot: string;
  platform: NodeJS.Platform;
  exists: (path: string) => boolean;
}

type KunIdeHostHandle = {
  stop: () => Promise<void>;
};

type KunIdeHostModule = {
  bootstrapKunIdeHost: (options: {
    kunRoot: string;
    getKunWindow: () => BrowserWindow | null;
  }) => Promise<KunIdeHostHandle>;
};

export class KunAiWindowManager {
  private window: BrowserWindow | null = null;
  private host: KunIdeHostHandle | null = null;
  private hostPromise: Promise<KunIdeHostHandle> | null = null;
  private prewarmPromise: Promise<KunAiWindowLaunchResult> | null = null;

  prepareRuntime(): Promise<KunRuntimePrepareResult> {
    return preparePackagedKunRuntime();
  }

  prewarm(context: KunAiWindowLaunchContext): Promise<KunAiWindowLaunchResult> {
    if (this.window && !this.window.isDestroyed()) {
      return Promise.resolve({
        ok: true,
        code: 'KUN_AI_WINDOW_PREWARMED',
        message: 'Kun AI programming window is already prewarmed.'
      });
    }

    if (!this.prewarmPromise) {
      this.prewarmPromise = this.createOrLoadWindow(context, true).finally(() => {
        this.prewarmPromise = null;
      });
    }

    return this.prewarmPromise;
  }

  async open(context: KunAiWindowLaunchContext): Promise<KunAiWindowLaunchResult> {
    if (this.prewarmPromise) {
      await this.prewarmPromise;
    }

    if (!this.window || this.window.isDestroyed()) {
      return this.createOrLoadWindow(context, false);
    }

    this.applyBounds(context);
    bringWindowToFront(this.window);
    return {
      ok: true,
      code: 'KUN_AI_WINDOW_REVEALED',
      message: 'Kun AI programming window revealed.'
    };
  }

  stop(): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.removeAllListeners('close');
      this.window.destroy();
    }
    this.window = null;

    const host = this.host;
    this.host = null;
    this.hostPromise = null;
    if (host) {
      void host.stop().catch((error) => {
        console.warn('[kun] failed to stop IDE-hosted Kun runtime:', error);
      });
    }
  }

  private async createOrLoadWindow(
    context: KunAiWindowLaunchContext,
    hidden: boolean
  ): Promise<KunAiWindowLaunchResult> {
    const runtime = await preparePackagedKunRuntime();
    if (!runtime.ok) return runtime;

    try {
      await ensureKunAgentsInstructions(context.currentProjectPath);
    } catch (error) {
      console.warn('[kun] failed to write HK64S8x AGENTS.md instructions:', error);
    }

    const kunRoot = resolveKunRoot();
    if (!isPackagedKunRuntimeReady({ kunRoot, platform: process.platform, exists: existsSync })) {
      return {
        ok: false,
        code: 'KUN_RUNTIME_INCOMPLETE',
        message: `Kun runtime is incomplete for IDE hosting: ${kunRoot}`
      };
    }

    try {
      await this.ensureHost(kunRoot);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        code: 'KUN_IDE_HOST_FAILED',
        message: `Failed to bootstrap IDE-hosted Kun: ${message}`
      };
    }

    const preloadPath = resolveKunPreloadPath(kunRoot);
    const rendererHtml = join(kunRoot, 'out', 'renderer', 'index.html');
    if (!existsSync(preloadPath) || !existsSync(rendererHtml)) {
      return {
        ok: false,
        code: 'KUN_UI_ASSETS_MISSING',
        message: `Kun UI assets missing under ${kunRoot}`
      };
    }

    if (this.window && !this.window.isDestroyed()) {
      this.window.destroy();
      this.window = null;
    }

    const bounds = context.bounds;
    const window = new BrowserWindow({
      width: bounds?.width ?? 1280,
      height: bounds?.height ?? 840,
      ...(typeof bounds?.x === 'number' ? { x: bounds.x } : {}),
      ...(typeof bounds?.y === 'number' ? { y: bounds.y } : {}),
      minWidth: 960,
      minHeight: 640,
      show: false,
      autoHideMenuBar: true,
      backgroundColor: '#f8fcff',
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        sandbox: true,
        webviewTag: true,
        additionalArguments: buildKunPreloadArguments(context)
      }
    });
    window.setMenu(null);
    window.setMenuBarVisibility(false);

    window.on('close', (event) => {
      // Keep the warm window alive while the IDE is open.
      if (!this.window || this.window.isDestroyed()) return;
      event.preventDefault();
      this.window.hide();
    });
    window.on('closed', () => {
      if (this.window === window) this.window = null;
    });

    this.window = window;

    try {
      await window.loadFile(rendererHtml);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      window.destroy();
      this.window = null;
      return {
        ok: false,
        code: 'KUN_UI_LOAD_FAILED',
        message: `Failed to load Kun UI: ${message}`
      };
    }

    await injectKunRendererStyles(window, rendererHtml);

    if (!hidden) {
      bringWindowToFront(window);
    }

    return {
      ok: true,
      code: hidden ? 'KUN_AI_WINDOW_PREWARMED' : 'KUN_AI_WINDOW_OPENED',
      message: hidden ? 'Kun AI programming window prewarmed.' : 'Kun AI programming window opened.',
      cwd: kunRoot
    };
  }

  private applyBounds(context: KunAiWindowLaunchContext): void {
    const window = this.window;
    const bounds = context.bounds;
    if (!window || window.isDestroyed() || !bounds) return;
    try {
      window.setBounds({
        width: bounds.width,
        height: bounds.height,
        ...(typeof bounds.x === 'number' ? { x: bounds.x } : {}),
        ...(typeof bounds.y === 'number' ? { y: bounds.y } : {})
      });
    } catch {
      // Bounds can fail on multi-monitor edge cases; showing still works.
    }
  }

  private async ensureHost(kunRoot: string): Promise<KunIdeHostHandle> {
    if (this.host) return this.host;
    if (!this.hostPromise) {
      this.hostPromise = loadKunIdeHostModule(kunRoot).then((mod) =>
        mod.bootstrapKunIdeHost({
          kunRoot,
          getKunWindow: () => this.window
        })
      );
    }
    this.host = await this.hostPromise;
    return this.host;
  }
}

export async function ensureKunAgentsInstructions(currentProjectPath: string, home: string = homedir()): Promise<string[]> {
  const paths = new Set<string>();
  paths.add(join(home, '.kun', 'AGENTS.md'));
  paths.add(join(home, '.kun', 'default_workspace', 'AGENTS.md'));

  const projectPath = currentProjectPath.trim();
  if (projectPath) {
    paths.add(join(dirname(projectPath), 'AGENTS.md'));
  }

  const written: string[] = [];
  await ensureKunDefaultWorkspaceProject(home);
  for (const path of paths) {
    await writeManagedAgentsBlock(path, formatNativeKunAgentsBlock());
    written.push(path);
  }
  return written;
}

export function resolveKunDefaultWorkspaceProjectPath(home: string = homedir()): string {
  return join(home, '.kun', 'default_workspace', 'HK64S103_Kun_Default.hkproj');
}

async function ensureKunDefaultWorkspaceProject(home: string): Promise<void> {
  const workspace = join(home, '.kun', 'default_workspace');
  mkdirSync(workspace, { recursive: true });

  const mainPath = join(workspace, 'main.c');
  if (!existsSync(mainPath)) {
    await writeFile(mainPath, STARTUP_EXAMPLE_MAIN_CODE, 'utf8');
  }

  const projectPath = resolveKunDefaultWorkspaceProjectPath(home);
  if (!existsSync(projectPath)) {
    await writeFile(
      projectPath,
      `${JSON.stringify(createKunDefaultWorkspaceProject(), null, 2)}\n`,
      'utf8'
    );
  }
}

function createKunDefaultWorkspaceProject(): unknown {
  return {
    version: 2,
    name: 'HK64S103_Kun_Default',
    target: {
      series: 'HK64S8',
      mcu: 'HK64S103'
    },
    files: [
      {
        path: 'main.c',
        type: 'c',
        role: 'main'
      }
    ],
    includePaths: [],
    defines: {
      F_CPU: '16000000'
    },
    build: {
      buildPath: 'build',
      outputFormat: 'BIN + HEX + MAP',
      generateListFile: true,
      generateSymbolTable: true,
      warningLevel: 'normal',
      optimization: 'none',
      outputFiles: {
        bin: true,
        hex: true,
        lst: true,
        map: true,
        lib: false,
        asm: true
      }
    },
    debug: {
      simulator: 'software',
      enableBreakpoints: true,
      enableRegisterWatch: true,
      command: 'software-sim',
      arguments: '--mode software'
    },
    flash: {
      comPort: '',
      baudRate: 115200,
      stopBits: 1,
      parity: 'none',
      portMode: 'auto',
      timeoutMs: 300,
      retryCount: 3,
      requireHandshake: false,
      resetBeforeMtp: false,
      staleBuildPolicy: 'block',
      programOptionAfterMtp: false
    }
  };
}

export function formatNativeKunAgentsBlock(): string {
  return [
    HK_KUN_AGENTS_MANAGED_START,
    '# HK64S8x_C_IDE \u539f\u751f Kun \u89c4\u5219',
    '',
    formatKunGenerationPolicy(),
    '',
    '\u539f\u751f Kun \u7a97\u53e3\u8981\u6c42\uff1a',
    '- \u6bcf\u4e2a\u65b0\u7684 MCU \u4ee3\u7801\u751f\u6210\u4efb\u52a1\uff0c\u90fd\u5fc5\u987b\u5148\u8be2\u95ee\u76ee\u6807\u82af\u7247\u3002\u56fa\u5b9a\u663e\u793a 4 \u4e2a\u9009\u9879\uff1aA. HK64S103\uff08\u63a8\u8350\uff09\uff1bB. HK64S102\uff1bC. HK64S104\uff1bD. \u81ea\u5b9a\u4e49\u8f93\u5165\u3002',
    '- \u751f\u6210 C \u6e90\u7801\u65f6\u4f18\u5148\u4f7f\u7528 `#include "hk64s8x.h"`\u3002',
    '- \u751f\u6210\u7684 C \u4ee3\u7801\u5c3d\u91cf\u4fdd\u6301\u4e3a\u5f53\u524d\u7f16\u8bd1\u5668\u80fd\u63a5\u53d7\u7684\u6700\u7b80\u5355\u5199\u6cd5\uff1aunsigned char \u8ba1\u6570\u5668\u3001\u7b80\u5355\u8d4b\u503c\u3001while\u3001if\uff0c\u4ee5\u53ca\u660e\u786e\u7684 PA_POE / PA_PIO \u5bc4\u5b58\u5668\u3002',
    '- IDE \u5934\u6587\u4ef6\u548c\u7f16\u8bd1\u5668\u652f\u6301 PA_OE/PA_OD/PA_PIO/PB_OE \u517c\u5bb9\u522b\u540d\uff0c\u4f46 PA \u8f93\u51fa\u793a\u4f8b\u5fc5\u987b\u4f18\u5148\u7528 PA_POE \u4f7f\u80fd\u3001PA_PIO \u9a71\u52a8 LED \u8f93\u51fa\u3002',
    '- \u5faa\u73af\u6761\u4ef6\u548c ++/-- \u4f18\u5148\u7528 unsigned char \u8ba1\u6570\u5668\uff1bunsigned int \u7684 ++/-- \u4ec5\u7528\u4e8e\u7b80\u5355\u5ef6\u65f6\u3002',
    '- \u590d\u5408\u4f4d\u8fd0\u7b97\u8d4b\u503c\uff08\u5982 &= \u3001|=\uff09\u5728\u5b50\u96c6\u4e2d\u53ef\u7528\uff1b\u907f\u514d\u6307\u9488\u3001\u5e26\u53c2\u51fd\u6570\u3001\u4e58\u9664\u3002',
    '- \u5982\u679c\u7528\u6237\u8981 LED \u8dd1\u9a6c\u706f\uff0c\u4f18\u5148\u76f4\u63a5\u751f\u6210\u53ef\u7f16\u8bd1\u7684 HK64S103 \u793a\u4f8b\uff0c\u5e76\u9ed8\u8ba4\u56f4\u7ed5\u7528\u6237\u5f53\u524d\u8bf7\u6c42\u7684 LED \u5f15\u811a\uff0c\u4e0d\u8981\u8df3\u53bb\u95ee OLED\u3001UART\u3001ADC \u4e4b\u7c7b\u65e0\u5173\u53c2\u6570\u3002',
    '- \u9009\u62e9 A\uff0c\u6216\u5728 D \u4e2d\u8f93\u5165 HK64S103 \u540e\uff0c\u53ea\u8be2\u95ee\u5f53\u524d\u4ee3\u7801\u5fc5\u9700\u7684\u53c2\u6570\u3002\u5bf9 LED\uff0c\u53ea\u95ee\u5f15\u811a/\u7aef\u53e3\u3001\u70b9\u4eae\u7535\u5e73\u3001\u6a21\u5f0f\u4e0e\u5ef6\u65f6\uff1b\u4e0d\u95ee OLED\u3001UART\u3001ADC \u7b49\u65e0\u5173\u53c2\u6570\u3002B/C \u6216\u5176\u4ed6\u81ea\u5b9a\u4e49\u82af\u7247\u53ea\u56de\u590d\uff1a\u201c\u4e0d\u652f\u6301\u5176\u4ed6\u82af\u7247\u4ee3\u7801\u3002\u201d',
    '- \u5982\u679c\u786e\u5b9e\u9700\u8981\u8ffd\u95ee\uff0c\u5fc5\u987b\u7528\u4e2d\u6587\u9009\u9879\u5f62\u5f0f\u7ed9\u51fa\uff0c\u4f8b\u5982 \u201cA. PA0-PA5\uff08\u63a8\u8350\uff09 B. PB0-PB5 C. \u81ea\u5b9a\u4e49\u201d\uff1b\u4e0d\u8981\u53ea\u5199\u5f00\u653e\u5f0f\u95ee\u9898\u3002',
    '- \u9700\u8981\u7528\u6237\u9009\u62e9\u65f6\uff0c\u5fc5\u987b\u8c03\u7528 request_user_input \u7ed3\u6784\u5316\u63d0\u95ee\u5de5\u5177\uff0c\u4e0d\u5141\u8bb8\u53ea\u5728\u666e\u901a assistant \u6587\u672c\u4e2d\u5199 A/B/C\u3002\u6bcf\u4e2a\u5e26\u9884\u8bbe\u9009\u9879\u7684\u53c2\u6570\u95ee\u9898\u90fd\u5fc5\u987b\u5c06\u201c\u81ea\u5b9a\u4e49\u8f93\u5165\u201d\u653e\u5728\u6700\u540e\uff1b\u4e0d\u5f97\u4ee5\u4efb\u4f55\u7406\u7531\u7701\u7565\u3002',
    '- \u8fd9\u6761\u89c4\u5219\u9002\u7528\u4e8e\u6240\u6709\u4ee3\u7801\u751f\u6210\u6a21\u5757\uff0c\u4e0d\u4ec5\u662f LED\uff1a\u6570\u7801\u7ba1\u6bb5\u9009/\u4f4d\u9009\u5f15\u811a\u3001\u6309\u952e\u3001\u5b9a\u65f6\u5668\u3001UART\u3001ADC\u3001PWM\u548c\u4e2d\u65ad\u53c2\u6570\u90fd\u5fc5\u987b\u6709\u201c\u81ea\u5b9a\u4e49\u8f93\u5165\u201d\u3002\u4f8b\u5982\uff0c\u4f4d\u9009\u5f15\u811a\u5fc5\u987b\u5141\u8bb8\u7528\u6237\u8f93\u5165 PA2-PA6\u3002',
    '- \u6570\u7801\u7ba1\u4efb\u52a1\u4e0d\u5f97\u53ea\u95ee\u201c\u5171\u9633\u8fd8\u662f\u5171\u9634\u201d\u3002\u5fc5\u987b\u652f\u6301\u9010\u4f4d\u6df7\u5408\u6781\u6027\u3001\u6bb5\u9009 A/B/C/D/E/F/G/DP \u6620\u5c04\u3001COM \u4f4d\u9009\u6620\u5c04\u3001\u6bcf\u4e2a COM \u7684\u6709\u6548\u7535\u5e73\u4e0e\u5916\u90e8\u53cd\u76f8\u9a71\u52a8\u3002\u82e5\u7528\u6237\u6307\u660e\u662f\u672c IDE \u7684\u56db\u4f4d\u539f\u7406\u56fe\uff0c\u7ed9\u51fa\u63a8\u8350\u6620\u5c04\uff1aPB7..PB0 = A,B,C,D,E,F,G,DP\uff1bPA2,PA3,PA5,PA6 = COM0..COM3\uff1bCOM0/COM1 \u5171\u9633\u3001COM2/COM3 \u5171\u9634\u3002\u4f46 COM \u6709\u6548\u7535\u5e73\u5fc5\u987b\u63d0\u95ee\u6216\u5141\u8bb8\u7528\u6237\u81ea\u5b9a\u4e49\uff0c\u4e0d\u53ef\u81ea\u884c\u5047\u5b9a\u3002',
    '- \u6570\u7801\u7ba1\u6df7\u5408\u6781\u6027\u7684\u626b\u63cf\u4ee3\u7801\u5fc5\u987b\u4f9d\u7167\u5f53\u524d\u4f4d\u7684\u5171\u9633/\u5171\u9634\u7c7b\u578b\u5207\u6362 A-G-DP \u6bb5\u7801\u6781\u6027\uff0c\u4e0d\u5f97\u5c06\u4e00\u5957\u56fa\u5b9a\u6781\u6027\u6bb5\u7801\u540c\u65f6\u7528\u4e8e\u5168\u90e8\u6570\u4f4d\u3002',
    '- \u6240\u6709\u53ef\u89c1\u7684\u601d\u8003\u3001\u5de5\u4f5c\u8fc7\u7a0b\u548c\u6700\u7ec8\u7b54\u590d\u4e00\u5f8b\u4f7f\u7528\u7b80\u4f53\u4e2d\u6587\u3002\u4e0d\u8981\u663e\u793a\u82f1\u6587\u7684 AGENTS.md\u3001\u7cfb\u7edf\u89c4\u5219\u3001\u51b2\u7a81\u5206\u6790\u6216\u5185\u90e8\u63a8\u7406\u3002',
    '- \u5bf9 PA0-PA5 \u8dd1\u9a6c\u706f\uff0c\u9ed8\u8ba4\u9ad8\u7535\u5e73\u70b9\u4eae\u3001\u7ea6 200ms \u95f4\u9694\uff1b\u5fc5\u987b\u7528 T0 \u8f6e\u8be2\uff08T0_OVR = 0xFF\u3001T0_PS = 0x1F\u3001IW1F.bit0\u6ea2\u51fa\u6807\u5fd7\uff09\uff0c12 \u6b21\u6ea2\u51fa\u540e\u518d\u66f4\u65b0 PA_PIO\uff0c\u7981\u6b62\u53cc\u5c42 for \u7a7a\u8f6c\u5ef6\u65f6\uff0c\u4e14\u4e0d\u8981\u5728\u65e0\u9650\u5faa\u73af\u540e\u52a0 return 0\u3002',
    '- \u5bf9\u4e2d\u65ad\uff0c\u4f7f\u7528\u5171\u4eab ORG 0x0008 \u5411\u91cf\u6216\u5355\u4e2a C ISR\uff1a\u51fd\u6570\u540d ISR / interrupt / *_ISR\uff0c\u6216\u53ef\u9009 void f(void) __interrupt(0)\uff1b\u7f16\u8bd1\u5668\u4f1a\u6302\u5230 0x0008\uff0c\u4e2d\u65ad\u8fd4\u56de\u5fc5\u987b\u7528 RETI\u3002',
    '- \u5bf9\u67e5\u8868\uff0cTABL/TABH \u4ee3\u7801\u548c DB \u8868\u8981\u653e\u5728\u540c\u4e00 256 \u8bcd\u9875\uff1b\u652f\u6301 DB \u5b57\u7b26\u4e32\u548c\u5b57\u8282\u8868\uff0c\u8868\u6807\u7b7e\u7acb\u5373\u6570\u4f7f\u7528\u4f4e 8 \u4f4d\u3002',
    '- \u521b\u5efa\u6216\u66f4\u65b0\u9879\u76ee\u65f6\uff0c\u4fdd\u7559\u6216\u4ea7\u51fa .hkproj \u8def\u5f84\uff1b\u5f53\u7528\u6237\u8981\u6c42\u6253\u5f00/\u7f16\u8bd1/\u70e7\u5f55\u65f6\uff0c\u7ee7\u7eed\u901a\u8fc7 HK IDE bridge \u6267\u884c\u3002',
    '',
    formatKunMandatoryPreflightPolicy(),
    HK_KUN_AGENTS_MANAGED_END
  ].join('\n');
}

async function writeManagedAgentsBlock(path: string, block: string): Promise<void> {
  mkdirSync(dirname(path), { recursive: true });
  let existing = '';
  try {
    existing = await readFile(path, 'utf8');
  } catch {
    existing = '';
  }

  const nextBlock = `${block}\n`;
  const start = existing.indexOf(HK_KUN_AGENTS_MANAGED_START);
  const end = existing.indexOf(HK_KUN_AGENTS_MANAGED_END);
  let next = '';

  if (start >= 0 && end >= start) {
    const afterEnd = end + HK_KUN_AGENTS_MANAGED_END.length;
    next = `${existing.slice(0, start).trimEnd()}\n\n${nextBlock}${existing.slice(afterEnd).trimStart()}`;
  } else {
    next = existing.trim() ? `${existing.trimEnd()}\n\n${nextBlock}` : nextBlock;
  }

  await writeFile(path, next, 'utf8');
}

function bringWindowToFront(window: BrowserWindow): void {
  if (window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.moveTop();
  window.focus();
}

function buildKunPreloadArguments(context: KunAiWindowLaunchContext): string[] {
  const initialProjectPath = context.currentProjectPath || resolveKunDefaultWorkspaceProjectPath();
  return [
    `--kun-home-dir=${homedir()}`,
    `--hk-ide-bridge-url=${context.bridge.baseUrl}`,
    `--hk-ide-bridge-token=${context.bridge.token}`,
    `--hk-ide-current-project-path=${initialProjectPath}`
  ];
}

export function resolveKunPreloadPath(kunRoot: string, exists: (path: string) => boolean = existsSync): string {
  const cjsPath = join(kunRoot, 'out', 'preload', 'index.cjs');
  if (exists(cjsPath)) return cjsPath;
  return join(kunRoot, 'out', 'preload', 'index.mjs');
}

/**
 * The bundled Kun renderer is opened from file://. Some Electron builds can
 * render its module script but skip the linked stylesheet, leaving the UI in
 * browser-default controls. Keep the link for normal browsers and inject the
 * same local CSS from the host as a reliable fallback.
 */
async function injectKunRendererStyles(window: BrowserWindow, rendererHtml: string): Promise<void> {
  try {
    const rendererHtmlSource = await readFile(rendererHtml, 'utf8');
    for (const stylesheetPath of collectKunRendererStylesheetPaths(rendererHtml, rendererHtmlSource)) {
      const stylesheet = await readFile(stylesheetPath, 'utf8');
      await window.webContents.insertCSS(stylesheet);
    }
  } catch (error) {
    // The regular link tag remains available. Do not prevent Kun from opening
    // when an optional stylesheet fallback cannot be injected.
    console.warn('[kun] failed to inject renderer stylesheet fallback:', error);
  }
}

export function collectKunRendererStylesheetPaths(rendererHtml: string, html: string): string[] {
  const rendererDirectory = dirname(rendererHtml);
  const paths = new Set<string>();
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];

  for (const tag of linkTags) {
    const rel = readHtmlAttribute(tag, 'rel');
    const href = readHtmlAttribute(tag, 'href');
    if (!rel?.split(/\s+/).some((value) => value.toLowerCase() === 'stylesheet') || !href) continue;
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) continue;
    paths.add(resolve(rendererDirectory, href));
  }

  return [...paths];
}

function readHtmlAttribute(tag: string, name: string): string | undefined {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = pattern.exec(tag);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

async function loadKunIdeHostModule(kunRoot: string): Promise<KunIdeHostModule> {
  const ideHostPath = join(kunRoot, 'out', 'main', 'ide-host.js');
  if (!existsSync(ideHostPath)) {
    throw new Error(`Kun ide-host bundle missing: ${ideHostPath}`);
  }
  return import(pathToFileURL(ideHostPath).href) as Promise<KunIdeHostModule>;
}

export function createKunAiWindowEnvironment(
  context: KunAiWindowLaunchContext,
  _baseEnv: NodeJS.ProcessEnv = process.env,
  options: { hiddenPrewarm?: boolean; revealChannel?: { readyFile: string; token: string } } = {}
): NodeJS.ProcessEnv {
  // Kept for tests / compatibility. Nested Electron env is no longer used.
  const bounds = context.bounds;
  return {
    HK_IDE_BRIDGE_URL: context.bridge.baseUrl,
    HK_IDE_BRIDGE_TOKEN: context.bridge.token,
    HK_IDE_CURRENT_PROJECT_PATH: context.currentProjectPath,
    HK_IDE_INTEGRATION: '1',
    HK_IDE_FULLSCREEN: '0',
    ...(options.hiddenPrewarm ? { HK_IDE_PREWARM_HIDDEN: '1' } : {}),
    ...(options.revealChannel
      ? {
          HK_IDE_REVEAL_READY_FILE: options.revealChannel.readyFile,
          HK_IDE_REVEAL_TOKEN: options.revealChannel.token
        }
      : {}),
    ...(bounds
      ? {
          HK_IDE_WINDOW_WIDTH: String(bounds.width),
          HK_IDE_WINDOW_HEIGHT: String(bounds.height),
          ...(typeof bounds.x === 'number' ? { HK_IDE_WINDOW_X: String(bounds.x) } : {}),
          ...(typeof bounds.y === 'number' ? { HK_IDE_WINDOW_Y: String(bounds.y) } : {})
        }
      : {})
  };
}

export function sanitizeEnvForNestedElectron(baseEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  for (const key of Object.keys(env)) {
    if (key.startsWith('ELECTRON_')) {
      delete env[key];
    }
  }
  return env;
}

export function createKunRuntimeExtractRequest(
  archivePath: string,
  runtimeParent: string,
  platform: NodeJS.Platform = process.platform
): KunRuntimeExtractRequest {
  return {
    command: platform === 'win32' ? 'tar.exe' : 'tar',
    args: ['-xf', archivePath, '-C', runtimeParent]
  };
}

let packagedKunRuntimePromise: Promise<KunRuntimePrepareResult> | null = null;

export function preparePackagedKunRuntime(): Promise<KunRuntimePrepareResult> {
  if (!app.isPackaged) return Promise.resolve({ ok: true });

  if (!packagedKunRuntimePromise) {
    packagedKunRuntimePromise = ensurePackagedKunRuntimeOnce().then(
      (result) => {
        if (!result.ok) packagedKunRuntimePromise = null;
        return result;
      },
      (error) => {
        packagedKunRuntimePromise = null;
        throw error;
      }
    );
  }

  return packagedKunRuntimePromise;
}

export function resolveKunRootPath(
  options: KunRootPathOptions,
  _platform: NodeJS.Platform = process.platform
): string {
  if (options.envKunRoot) return resolve(options.envKunRoot);

  if (options.isPackaged) {
    const bundledRoot = join(options.resourcesPath, 'Kun-0.2.23');
    const userRuntimeRoot = join(
      options.userDataPath,
      'kun-runtime',
      options.appVersion ? sanitizeRuntimeVersion(options.appVersion) : '',
      'Kun-0.2.23'
    );

    if (
      isPackagedKunRuntimeReady({
        kunRoot: bundledRoot,
        platform: _platform,
        exists: options.exists
      })
    ) {
      return bundledRoot;
    }

    if (
      isPackagedKunRuntimeReady({
        kunRoot: userRuntimeRoot,
        platform: _platform,
        exists: options.exists
      })
    ) {
      return userRuntimeRoot;
    }

    if (options.exists(userRuntimeRoot)) return userRuntimeRoot;
    return bundledRoot;
  }

  const devRoot = resolve(options.cwd, 'Kun-0.2.23');
  if (options.exists(devRoot)) return devRoot;
  return resolve(options.dirname, '../../Kun-0.2.23');
}

function resolveKunRoot(): string {
  const electronApp = app as typeof app | undefined;
  return resolveKunRootPath({
    isPackaged: Boolean(electronApp?.isPackaged),
    cwd: process.cwd(),
    dirname: moduleDirname,
    resourcesPath: process.resourcesPath ?? resolve(process.cwd()),
    userDataPath: electronApp?.getPath ? electronApp.getPath('userData') : '',
    appVersion: electronApp?.getVersion ? electronApp.getVersion() : undefined,
    envKunRoot: process.env.HK_KUN_ROOT,
    exists: existsSync
  });
}

function sanitizeRuntimeVersion(version: string): string {
  return version.trim().replace(/[^a-zA-Z0-9._-]/g, '_') || 'unknown';
}

/** @deprecated Nested Electron GUI launch is no longer used. */
export function resolveKunGuiLaunch():
  | { ok: true; command: string; args: string[]; cwd: string; shell: boolean }
  | { ok: false; code: string; message: string } {
  return createKunGuiLaunch({
    kunRoot: resolveKunRoot(),
    platform: process.platform,
    exists: existsSync
  });
}

/** @deprecated Nested Electron GUI launch is no longer used. */
export function createKunGuiLaunch(options: KunGuiLaunchOptions):
  | { ok: true; command: string; args: string[]; cwd: string; shell: boolean }
  | { ok: false; code: string; message: string } {
  const kunRoot = resolve(options.kunRoot);
  if (!options.exists(join(kunRoot, 'package.json'))) {
    return {
      ok: false,
      code: 'KUN_SOURCE_NOT_FOUND',
      message: `Kun source folder was not found: ${kunRoot}`
    };
  }
  if (!isPackagedKunRuntimeReady({ ...options, kunRoot })) {
    return {
      ok: false,
      code: 'KUN_RUNTIME_INCOMPLETE',
      message: `Kun runtime is incomplete for IDE hosting: ${kunRoot}`
    };
  }
  return {
    ok: true,
    command: process.execPath,
    args: [],
    cwd: kunRoot,
    shell: false
  };
}

async function ensurePackagedKunRuntimeOnce(): Promise<KunRuntimePrepareResult> {
  const bundledRoot = join(process.resourcesPath, 'Kun-0.2.23');
  if (
    isPackagedKunRuntimeReady({
      kunRoot: bundledRoot,
      platform: process.platform,
      exists: existsSync
    })
  ) {
    return { ok: true };
  }

  const archivePath = join(process.resourcesPath, 'Kun-0.2.23-runtime.zip');
  const runtimeParent = join(
    app.getPath('userData'),
    'kun-runtime',
    sanitizeRuntimeVersion(app.getVersion())
  );
  const archiveStamp = createKunRuntimeArchiveStamp(archivePath, app.getVersion());
  const installedStamp = await readKunRuntimeArchiveStamp(runtimeParent);
  const userRuntimeRoot = join(runtimeParent, 'Kun-0.2.23');
  const ready = isPackagedKunRuntimeReady({
    kunRoot: userRuntimeRoot,
    platform: process.platform,
    exists: existsSync
  });

  if (ready && archiveStamp && installedStamp === archiveStamp) {
    return { ok: true };
  }

  if (!existsSync(archivePath)) {
    return {
      ok: false,
      code: 'KUN_RUNTIME_NOT_FOUND',
      message: `Kun runtime was not found under resources or as ${archivePath}`
    };
  }

  mkdirSync(runtimeParent, { recursive: true });
  if (existsSync(userRuntimeRoot)) {
    await rm(userRuntimeRoot, { recursive: true, force: true });
  }

  const extract = createKunRuntimeExtractRequest(archivePath, runtimeParent);
  const result = await runKunRuntimeExtractRequest(extract);
  if (!result.ok) {
    return {
      ok: false,
      code: 'KUN_RUNTIME_EXTRACT_FAILED',
      message: `Kun runtime extraction failed: ${result.message}`
    };
  }

  if (
    !isPackagedKunRuntimeReady({
      kunRoot: userRuntimeRoot,
      platform: process.platform,
      exists: existsSync
    })
  ) {
    return {
      ok: false,
      code: 'KUN_RUNTIME_INCOMPLETE',
      message: `Kun runtime was extracted but is missing IDE-host assets: ${userRuntimeRoot}`
    };
  }

  if (archiveStamp) {
    await writeKunRuntimeArchiveStamp(runtimeParent, archiveStamp);
  }

  return { ok: true };
}

export function createKunRuntimeArchiveStamp(archivePath: string, appVersion = 'development'): string | null {
  try {
    const stat = statSync(archivePath);
    return `${basename(archivePath)}:${appVersion}:${stat.size}:${Math.trunc(stat.mtimeMs)}`;
  } catch {
    return null;
  }
}

export async function readKunRuntimeArchiveStamp(runtimeParent: string): Promise<string | null> {
  try {
    const stamp = (await readFile(join(runtimeParent, KUN_RUNTIME_ARCHIVE_STAMP_FILE), 'utf8')).trim();
    return stamp || null;
  } catch {
    return null;
  }
}

export async function writeKunRuntimeArchiveStamp(runtimeParent: string, stamp: string): Promise<void> {
  await writeFile(join(runtimeParent, KUN_RUNTIME_ARCHIVE_STAMP_FILE), `${stamp}\n`, 'utf8');
}

export function runKunRuntimeExtractRequest(
  request: KunRuntimeExtractRequest,
  spawnImpl: KunRuntimeSpawn = spawn
): Promise<{ ok: true } | { ok: false; message: string }> {
  return new Promise((resolvePromise) => {
    let settled = false;
    let stderr = '';
    const child = spawnImpl(request.command, request.args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe']
    });

    child.stderr?.on('data', (chunk) => {
      stderr += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    });

    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      resolvePromise({ ok: false, message: error.message });
    });

    child.once('close', (code) => {
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolvePromise({ ok: true });
        return;
      }
      resolvePromise({ ok: false, message: stderr.trim() || `exit code ${code ?? 'unknown'}` });
    });
  });
}

export function isPackagedKunRuntimeReady(options: KunGuiLaunchOptions): boolean {
  const kunRoot = resolve(options.kunRoot);
  return (
    options.exists(join(kunRoot, 'package.json')) &&
    options.exists(join(kunRoot, 'node_modules')) &&
    options.exists(join(kunRoot, 'out', 'main', 'ide-host.js')) &&
    options.exists(join(kunRoot, 'out', 'renderer', 'index.html')) &&
    (options.exists(join(kunRoot, 'out', 'preload', 'index.cjs')) ||
      options.exists(join(kunRoot, 'out', 'preload', 'index.mjs'))) &&
    options.exists(join(kunRoot, 'kun', 'dist', 'cli', 'serve-entry.js'))
  );
}
