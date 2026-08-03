import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const {
  buildWindowsCommand,
  createUtf8Environment,
  createSpawnRequest
} = require(resolve(process.cwd(), 'scripts/run-utf8.cjs')) as {
  buildWindowsCommand: (args: string[]) => string;
  createUtf8Environment: (env?: NodeJS.ProcessEnv) => NodeJS.ProcessEnv;
  createSpawnRequest: (args: string[], platform?: NodeJS.Platform) => { command: string; args: string[] };
};

describe('UTF-8 command wrapper', () => {
  it('switches Windows console output to UTF-8 before running the command', () => {
    expect(buildWindowsCommand(['npm', 'run', 'build'])).toBe('chcp 65001 >NUL && npm run build');
  });

  it('quotes Windows command arguments that contain spaces', () => {
    expect(buildWindowsCommand(['electron-builder', '--config', 'D:\\Program Files\\HK64S8x_C_IDE\\builder.json'])).toBe(
      'chcp 65001 >NUL && electron-builder --config "D:\\Program Files\\HK64S8x_C_IDE\\builder.json"'
    );
  });

  it('sets child-process UTF-8 environment defaults', () => {
    expect(createUtf8Environment({ PATH: 'x' })).toMatchObject({
      PATH: 'x',
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
      npm_config_unicode: 'true'
    });
  });

  it('uses cmd.exe on Windows and direct process spawning elsewhere', () => {
    expect(createSpawnRequest(['npm', 'run', 'build'], 'win32')).toEqual({
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', 'chcp 65001 >NUL && npm run build']
    });
    expect(createSpawnRequest(['npm', 'run', 'build'], 'linux')).toEqual({
      command: 'npm',
      args: ['run', 'build']
    });
  });
});
