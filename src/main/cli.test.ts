import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProjectOnDisk, saveProjectToFile } from './project-service';
import { runCli } from './cli';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-cli-'));
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('HK64S8x CLI', () => {
  it('prints build results as machine-readable JSON', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CliBlink');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `struct LedConfig {
    unsigned char port;
    unsigned char pin;
};

struct LedConfig led;

int main(void) {
    led.port = 1;
    PA = led.port;
}
`,
      'utf8'
    );
    const stdout: string[] = [];
    const stderr: string[] = [];

    const exitCode = await runCli(
      ['build', '--project', created.projectPath, '--json'],
      {
        stdout: (line) => stdout.push(line),
        stderr: (line) => stderr.push(line)
      }
    );

    expect(exitCode).toBe(0);
    expect(stderr).toEqual([]);
    const parsed = JSON.parse(stdout.join('\n')) as {
      command: string;
      ok: boolean;
      result: {
        success: boolean;
        artifacts: Array<{ kind: string; path: string }>;
        sourceMap: Array<{
          sourceName: string;
          line: number;
          address: number;
          text: string;
          machineBytes: number[];
          diagnosticRefs: unknown[];
          symbolRefs: Array<{
            name: string;
            kind: string;
            sourceName: string;
            line: number;
            address?: number;
            size?: number;
            typeName?: string;
          }>;
        }>;
        diagnostics: unknown[];
      };
    };
    expect(parsed.command).toBe('build');
    expect(parsed.ok).toBe(true);
    expect(parsed.result.success).toBe(true);
    expect(parsed.result.artifacts.map((artifact) => artifact.kind)).toContain('sourcemap');
    expect(parsed.result.sourceMap).toContainEqual(
      expect.objectContaining({
        sourceName: 'src/main.c',
        line: 9,
        text: 'MOV A, #0x01',
        machineBytes: [0x72, 0x01],
        diagnosticRefs: [],
        symbolRefs: [
          {
            name: 'led',
            kind: 'variable',
            sourceName: 'src/main.c',
            line: 9,
            address: 0x80,
            size: 2,
            typeName: 'LedConfig'
          }
        ]
      })
    );
    await expect(readFile(join(tempRoot, 'build', 'main.sourcemap.json'), 'utf8')).resolves.toContain(
      '"sourceName": "src/main.c"'
    );
    await expect(readFile(join(tempRoot, 'build', 'CliBlink.sourcemap.json'), 'utf8')).resolves.toContain(
      '"symbolRefs"'
    );
  });

  it('returns code 2 and JSON diagnostics when arguments are invalid', async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const exitCode = await runCli(['build', '--json'], {
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line)
    });

    expect(exitCode).toBe(2);
    expect(stderr).toEqual([]);
    expect(JSON.parse(stdout.join('\n'))).toEqual({
      command: 'build',
      ok: false,
      error: {
        code: 'CLI_PROJECT_REQUIRED',
        message: 'build requires --project <path>.'
      }
    });
  });

  it('prints flash command results as JSON without simulated transport logs', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CliFlash');
    const stdout: string[] = [];
    const stderr: string[] = [];

    const exitCode = await runCli(
      ['flash', 'reset', '--project', created.projectPath, '--json'],
      {
        stdout: (line) => stdout.push(line),
        stderr: (line) => stderr.push(line)
      },
      { serialAdapter: emptySerialAdapter }
    );

    expect(exitCode).toBe(1);
    expect(stderr).toEqual([]);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      command: 'flash',
      action: 'reset',
      ok: false,
      result: {
        ok: false,
        code: 'FLASH_PORT_UNAVAILABLE',
        logLines: []
      }
    });
  });

  it('prints OPTION read results as JSON without requiring UI state', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CliOption');
    const stdout: string[] = [];

    const exitCode = await runCli(
      ['option', 'read', '--project', created.projectPath, '--address', '0x02', '--length', '3', '--json'],
      {
        stdout: (line) => stdout.push(line),
        stderr: () => {}
      },
      { serialAdapter: emptySerialAdapter }
    );

    const parsed = JSON.parse(stdout.join('\n')) as {
      command: string;
      action: string;
      ok: boolean;
      result: { ok: boolean; code: string; startAddress: number; values: number[] };
    };
    expect(exitCode).toBe(1);
    expect(parsed).toMatchObject({
      command: 'option',
      action: 'read',
      ok: false,
      result: {
        ok: false,
        code: 'FLASH_PORT_UNAVAILABLE',
        startAddress: 2,
        values: []
      }
    });
  });

  it('prints hardware debug command results as JSON', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CliDebug');
    const stdout: string[] = [];

    const exitCode = await runCli(
      ['debug', 'enter', '--project', created.projectPath, '--json'],
      {
        stdout: (line) => stdout.push(line),
        stderr: () => {}
      },
      { serialAdapter: emptySerialAdapter }
    );

    expect(exitCode).toBe(1);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      command: 'debug',
      action: 'enter',
      ok: false,
      result: {
        ok: false,
        code: 'DEBUG_PORT_UNAVAILABLE',
        logLines: []
      }
    });
  });

  it('prints software debug enter results as JSON without serial hardware', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CliSoftwareDebug');
    const stdout: string[] = [];

    const exitCode = await runCli(
      ['debug', 'enter', '--project', created.projectPath, '--simulator', 'software', '--json'],
      {
        stdout: (line) => stdout.push(line),
        stderr: () => {}
      },
      { serialAdapter: emptySerialAdapter }
    );

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      command: 'debug',
      action: 'enter',
      ok: true,
      result: {
        ok: true,
        code: 'DEBUG_ENTERED',
        status: 'Stopped',
        logLines: expect.arrayContaining(['[sim] Software debug mode entered.'])
      }
    });
  });

  it('prints software debug step results as JSON without serial hardware', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CliSoftwareDebugStep');
    const stdout: string[] = [];

    const exitCode = await runCli(
      ['debug', 'step', '--project', created.projectPath, '--simulator', 'software', '--json'],
      {
        stdout: (line) => stdout.push(line),
        stderr: () => {}
      },
      { serialAdapter: emptySerialAdapter }
    );

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      command: 'debug',
      action: 'step',
      ok: true,
      result: {
        ok: true,
        code: 'DEBUG_STEPPED',
        status: 'Stopped',
        logLines: ['[sim] Software source step executed 2 instruction(s) from 0x0000.']
      }
    });
  });

  it('prints device test window results as JSON', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CliTestWindow');
    const stdout: string[] = [];

    const exitCode = await runCli(
      ['test-window', 'mtp-code', '--project', created.projectPath, '--json'],
      {
        stdout: (line) => stdout.push(line),
        stderr: () => {}
      },
      { serialAdapter: emptySerialAdapter }
    );

    expect(exitCode).toBe(1);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      command: 'test-window',
      windowId: 'mtp-code',
      ok: false,
      result: {
        ok: false,
        code: 'TEST_PORT_UNAVAILABLE',
        windowId: 'mtp-code',
        bytes: []
      }
    });
  });

  it('prints software device test window snapshots as JSON without serial hardware', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CliSoftwareTestWindow');
    created.project.files = [{ path: 'src/main.asm', type: 'asm', role: 'main' }];
    await writeFile(
      join(tempRoot, 'src', 'main.asm'),
      `ORG 0x0000
       RET
       END`,
      'utf8'
    );
    await saveProjectToFile(created.projectPath, created.project);
    const stdout: string[] = [];

    const exitCode = await runCli(
      ['test-window', 'sram', '--project', created.projectPath, '--simulator', 'software', '--length', '4', '--json'],
      {
        stdout: (line) => stdout.push(line),
        stderr: () => {}
      },
      { serialAdapter: emptySerialAdapter }
    );

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({
      command: 'test-window',
      windowId: 'sram',
      ok: true,
      result: {
        ok: true,
        code: 'TEST_WINDOW_SIMULATED',
        execution: 'simulation',
        windowId: 'sram',
        bytes: [0x00, 0x00, 0x00, 0x00]
      }
    });
  });
});

const emptySerialAdapter = {
  list: async () => [],
  open: () => {
    throw new Error('No serial port should be opened.');
  }
};
