import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerKunAiIpcHandlers } from './kun-ai-ipc';
import { createProjectOnDisk } from './project-service';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-kun-ipc-'));
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('Kun AI IPC', () => {
  it('registers local service lifecycle handlers', async () => {
    const handlers = new Map<string, (_event: unknown, payload: unknown) => Promise<unknown>>();
    const localServiceManager = {
      start: vi.fn(async () => ({
        status: 'running' as const,
        baseUrl: 'http://127.0.0.1:18899',
        pid: 1234,
        message: 'Kun local service is running.'
      })),
      getStatus: vi.fn(() => ({
        status: 'running' as const,
        baseUrl: 'http://127.0.0.1:18899',
        pid: 1234,
        message: 'Kun local service is running.'
      })),
      stop: vi.fn(() => ({
        status: 'stopped' as const,
        message: 'Kun local service is stopped.'
      }))
    };
    const ipcMain = {
      handle: vi.fn((channel: string, handler: (_event: unknown, payload: unknown) => Promise<unknown>) => {
        handlers.set(channel, handler);
      })
    };

    registerKunAiIpcHandlers(ipcMain, { localServiceManager });

    expect(ipcMain.handle).toHaveBeenCalledWith('kun:startLocalService', expect.any(Function));
    expect(ipcMain.handle).toHaveBeenCalledWith('kun:getLocalServiceStatus', expect.any(Function));
    expect(ipcMain.handle).toHaveBeenCalledWith('kun:stopLocalService', expect.any(Function));

    await expect(handlers.get('kun:startLocalService')?.(null, {
      projectRoot: 'D:/Project/HK_C_Compiler2',
      dataDir: 'C:/Users/test/AppData/Roaming/HK64S8x/kun',
      port: 18899,
      runtimeToken: 'dev-token',
      nodeExecutable: 'node'
    })).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'running',
        baseUrl: 'http://127.0.0.1:18899',
        pid: 1234
      }
    });
    await expect(handlers.get('kun:getLocalServiceStatus')?.(null, {})).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'running'
      }
    });
    await expect(handlers.get('kun:stopLocalService')?.(null, {})).resolves.toMatchObject({
      ok: true,
      value: {
        status: 'stopped'
      }
    });
    expect(localServiceManager.start).toHaveBeenCalledTimes(1);
    expect(localServiceManager.stop).toHaveBeenCalledTimes(1);
  });

  it('registers a local service launch handler for Kun-0.2.23', async () => {
    const handlers = new Map<string, (_event: unknown, payload: unknown) => Promise<unknown>>();
    const ipcMain = {
      handle: vi.fn((channel: string, handler: (_event: unknown, payload: unknown) => Promise<unknown>) => {
        handlers.set(channel, handler);
      })
    };

    registerKunAiIpcHandlers(ipcMain);

    expect(ipcMain.handle).toHaveBeenCalledWith('kun:getLocalServiceLaunch', expect.any(Function));
    const result = await handlers.get('kun:getLocalServiceLaunch')?.(null, {
      projectRoot: 'D:/Project/HK_C_Compiler2',
      dataDir: 'C:/Users/test/AppData/Roaming/HK64S8x/kun',
      port: 18899,
      runtimeToken: 'dev-token',
      nodeExecutable: 'node'
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        executable: 'node',
        cwd: 'D:/Project/HK_C_Compiler2/Kun-0.2.23/kun',
        entry: 'D:/Project/HK_C_Compiler2/Kun-0.2.23/kun/dist/cli/serve-entry.js',
        baseUrl: 'http://127.0.0.1:18899'
      }
    });
  });

  it('registers a run workflow handler that starts the local service and submits a Kun turn', async () => {
    const handlers = new Map<string, (_event: unknown, payload: unknown) => Promise<unknown>>();
    const localServiceManager = {
      start: vi.fn(async () => ({
        status: 'running' as const,
        baseUrl: 'http://127.0.0.1:18899',
        pid: 1234,
        message: 'Kun local service is running.'
      })),
      getStatus: vi.fn(() => ({
        status: 'running' as const,
        baseUrl: 'http://127.0.0.1:18899',
        pid: 1234,
        message: 'Kun local service is running.'
      })),
      stop: vi.fn(() => ({
        status: 'stopped' as const,
        message: 'Kun local service is stopped.'
      }))
    };
    const runWorkflow = vi.fn(async () => ({
      ok: true as const,
      code: 'KUN_WORKFLOW_COMPLETED' as const,
      message: 'Kun workflow completed in thread thread-1.',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      threadId: 'thread-1',
      turnId: 'turn-1',
      changedFiles: [],
      logLines: ['[ai] Kun workflow turn turn-1 completed.']
    }));
    const ipcMain = {
      handle: vi.fn((channel: string, handler: (_event: unknown, payload: unknown) => Promise<unknown>) => {
        handlers.set(channel, handler);
      })
    };

    registerKunAiIpcHandlers(ipcMain, { localServiceManager, runWorkflow });

    expect(ipcMain.handle).toHaveBeenCalledWith('kun:runWorkflow', expect.any(Function));
    const result = await handlers.get('kun:runWorkflow')?.(null, {
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      projectName: 'Demo',
      mode: 'modify-project',
      prompt: 'Change the timer period.',
      automation: {
        openProject: true,
        build: true,
        flash: false
      },
      projectRoot: 'D:/Project/HK_C_Compiler2',
      dataDir: 'C:/Users/test/AppData/Roaming/HK64S8x/kun',
      port: 18899,
      runtimeToken: 'dev-token',
      nodeExecutable: 'node'
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        ok: true,
        code: 'KUN_WORKFLOW_COMPLETED',
        threadId: 'thread-1',
        turnId: 'turn-1'
      }
    });
    expect(localServiceManager.start).toHaveBeenCalledTimes(1);
    expect(runWorkflow).toHaveBeenCalledWith(expect.objectContaining({
      baseUrl: 'http://127.0.0.1:18899',
      runtimeToken: 'dev-token',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      projectName: 'Demo',
      mode: 'modify-project',
      prompt: 'Change the timer period.',
      automation: {
        openProject: true,
        build: true,
        flash: false
      }
    }));
  });

  it('registers a workflow approval handler that posts the decision through the Kun runtime', async () => {
    const handlers = new Map<string, (_event: unknown, payload: unknown) => Promise<unknown>>();
    const localServiceManager = {
      start: vi.fn(),
      getStatus: vi.fn(() => ({
        status: 'running' as const,
        baseUrl: 'http://127.0.0.1:18899',
        pid: 1234,
        message: 'Kun local service is running.'
      })),
      stop: vi.fn()
    };
    const decideWorkflowApproval = vi.fn(async () => ({
      ok: true as const,
      code: 'KUN_WORKFLOW_COMPLETED' as const,
      message: 'Kun workflow completed in thread thread-1.',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      threadId: 'thread-1',
      turnId: 'turn-1',
      changedFiles: [],
      logLines: ['[ai] Kun workflow turn turn-1 completed.']
    }));
    const ipcMain = {
      handle: vi.fn((channel: string, handler: (_event: unknown, payload: unknown) => Promise<unknown>) => {
        handlers.set(channel, handler);
      })
    };

    registerKunAiIpcHandlers(ipcMain, { localServiceManager, decideWorkflowApproval });

    expect(ipcMain.handle).toHaveBeenCalledWith('kun:decideWorkflowApproval', expect.any(Function));
    const result = await handlers.get('kun:decideWorkflowApproval')?.(null, {
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      threadId: 'thread-1',
      turnId: 'turn-1',
      approvalId: 'approval-1',
      decision: 'allow',
      runtimeToken: 'dev-token'
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        ok: true,
        code: 'KUN_WORKFLOW_COMPLETED',
        threadId: 'thread-1',
        turnId: 'turn-1'
      }
    });
    expect(decideWorkflowApproval).toHaveBeenCalledWith(expect.objectContaining({
      baseUrl: 'http://127.0.0.1:18899',
      runtimeToken: 'dev-token',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      threadId: 'thread-1',
      turnId: 'turn-1',
      approvalId: 'approval-1',
      decision: 'allow'
    }));
  });

  it('registers a generate preview handler that returns an IPC result', async () => {
    const handlers = new Map<string, (_event: unknown, payload: unknown) => Promise<unknown>>();
    const ipcMain = {
      handle: vi.fn((channel: string, handler: (_event: unknown, payload: unknown) => Promise<unknown>) => {
        handlers.set(channel, handler);
      })
    };

    registerKunAiIpcHandlers(ipcMain);

    expect(ipcMain.handle).toHaveBeenCalledWith('kun:generatePreview', expect.any(Function));
    const result = await handlers.get('kun:generatePreview')?.(null, {
      projectPath: 'C:/demo/Blink.hkproj',
      prompt: 'Generate blink firmware.',
      targetFile: 'src/main.c'
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        ok: false,
        code: 'KUN_PROVIDER_UNAVAILABLE'
      }
    });
  });

  it('registers an apply preview handler that enforces approval', async () => {
    const handlers = new Map<string, (_event: unknown, payload: unknown) => Promise<unknown>>();
    const ipcMain = {
      handle: vi.fn((channel: string, handler: (_event: unknown, payload: unknown) => Promise<unknown>) => {
        handlers.set(channel, handler);
      })
    };

    registerKunAiIpcHandlers(ipcMain);

    expect(ipcMain.handle).toHaveBeenCalledWith('kun:applyPreview', expect.any(Function));
    const result = await handlers.get('kun:applyPreview')?.(null, {
      projectPath: 'C:/demo/Blink.hkproj',
      targetFile: 'src/main.c',
      language: 'c',
      content: 'int main(void) { return 0; }\n',
      diff: 'preview diff'
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        ok: false,
        code: 'KUN_PERMISSION_DENIED'
      }
    });
  });

  it('allows an explicitly approved apply preview request to write the target file', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ApplyApprovedIpc');
    const sourcePath = join(tempRoot, 'src', 'main.c');
    await writeFile(
      sourcePath,
      'struct LedConfig { unsigned char port; };\nstruct LedConfig led;\nint main(void) { led.port = 1; }\n',
      'utf8'
    );
    const handlers = new Map<string, (_event: unknown, payload: unknown) => Promise<unknown>>();
    const ipcMain = {
      handle: vi.fn((channel: string, handler: (_event: unknown, payload: unknown) => Promise<unknown>) => {
        handlers.set(channel, handler);
      })
    };

    registerKunAiIpcHandlers(ipcMain);

    const result = await handlers.get('kun:applyPreview')?.(null, {
      projectPath: created.projectPath,
      targetFile: 'src/main.c',
      language: 'c',
      content:
        'struct LedConfig { unsigned char port; };\nstruct LedConfig led;\nint main(void) { led.port = 2; }\n',
      diff: 'preview diff',
      approved: true
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        ok: true,
        code: 'KUN_APPLY_COMPLETED',
        targetFile: 'src/main.c'
      }
    });
    await expect(readFile(sourcePath, 'utf8')).resolves.toContain('led.port = 2');
  });
});
