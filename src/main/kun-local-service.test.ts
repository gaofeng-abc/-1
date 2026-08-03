import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import type { KunLocalServiceLaunch } from '../shared/kun-runtime';
import { KunLocalServiceManager, type KunChildProcessLike } from './kun-local-service';

function createLaunch(): KunLocalServiceLaunch {
  return {
    executable: 'node',
    cwd: 'D:/Project/HK_C_Compiler2/Kun-0.2.23/kun',
    entry: 'D:/Project/HK_C_Compiler2/Kun-0.2.23/kun/dist/cli/serve-entry.js',
    baseUrl: 'http://127.0.0.1:18899',
    args: [
      'D:/Project/HK_C_Compiler2/Kun-0.2.23/kun/dist/cli/serve-entry.js',
      'serve',
      '--host',
      '127.0.0.1',
      '--port',
      '18899',
      '--data-dir',
      'C:/Users/test/AppData/Roaming/HK64S8x/kun',
      '--runtime-token',
      'dev-token'
    ]
  };
}

function createChild(): KunChildProcessLike {
  return {
    pid: 1234,
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    once: vi.fn(),
    kill: vi.fn()
  };
}

describe('KunLocalServiceManager', () => {
  it('spawns Kun-0.2.23 and resolves when KUN_READY is emitted', async () => {
    const child = createChild();
    const spawn = vi.fn(() => child);
    const manager = new KunLocalServiceManager({ spawn });

    const starting = manager.start(createLaunch());
    child.stdout.emit(
      'data',
      Buffer.from(
        'KUN_READY {"service":"kun","mode":"serve","host":"127.0.0.1","port":18899,"message":"ready"}\n'
      )
    );
    const result = await starting;

    expect(spawn).toHaveBeenCalledWith(
      'node',
      createLaunch().args,
      expect.objectContaining({
        cwd: 'D:/Project/HK_C_Compiler2/Kun-0.2.23/kun',
        windowsHide: true
      })
    );
    expect(result.status).toBe('running');
    expect(result.pid).toBe(1234);
    expect(result.baseUrl).toBe('http://127.0.0.1:18899');
    expect(result.ready?.port).toBe(18899);
    expect(manager.getStatus().status).toBe('running');
  });

  it('returns the existing running process without spawning twice', async () => {
    const child = createChild();
    const spawn = vi.fn(() => child);
    const manager = new KunLocalServiceManager({ spawn });

    const first = manager.start(createLaunch());
    child.stdout.emit('data', Buffer.from('KUN_READY {"host":"127.0.0.1","port":18899}\n'));
    const firstResult = await first;
    const secondResult = await manager.start(createLaunch());

    expect(spawn).toHaveBeenCalledTimes(1);
    expect(secondResult).toEqual(firstResult);
  });

  it('can stop a running Kun service process', async () => {
    const child = createChild();
    const spawn = vi.fn(() => child);
    const manager = new KunLocalServiceManager({ spawn });

    const starting = manager.start(createLaunch());
    child.stdout.emit('data', Buffer.from('KUN_READY {"host":"127.0.0.1","port":18899}\n'));
    await starting;

    const stopped = manager.stop();

    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    expect(stopped.status).toBe('stopped');
    expect(manager.getStatus().status).toBe('stopped');
  });
});
