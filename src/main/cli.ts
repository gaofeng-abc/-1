import { buildProject } from './build-service';
import { runProjectTestWindow, type DeviceTestWindowId } from './device-test-service';
import {
  programProjectMtp,
  programProjectOffline,
  readProjectOption,
  resetProjectTarget,
  writeProjectOption
} from './flash-program-service';
import { HardwareDebugService } from './hardware-debug-service';
import type { SerialPortAdapter } from './serial-flash-transport';
import type { SimulatorMode } from '../shared/project-schema';

export interface CliIo {
  stdout(line: string): void;
  stderr(line: string): void;
}

interface ParsedCliArgs {
  command: string;
  action?: string;
  projectPath?: string;
  json: boolean;
  address?: number;
  length?: number;
  values?: number[];
  windowId?: string;
  simulator?: SimulatorMode;
}

export interface CliRuntimeOptions {
  serialAdapter?: SerialPortAdapter;
}

export async function runCli(
  argv: string[],
  io: CliIo = defaultIo,
  options: CliRuntimeOptions = {}
): Promise<number> {
  const parsed = parseArgs(argv);

  if (parsed.command === 'build') {
    if (!parsed.projectPath) {
      writeJson(io, {
        command: 'build',
        ok: false,
        error: {
          code: 'CLI_PROJECT_REQUIRED',
          message: 'build requires --project <path>.'
        }
      });
      return 2;
    }

    try {
      const result = await buildProject(parsed.projectPath);
      writeJson(io, {
        command: 'build',
        ok: result.success,
        result
      });
      return result.success ? 0 : 1;
    } catch (error) {
      writeJson(io, {
        command: 'build',
        ok: false,
        error: {
          code: 'CLI_BUILD_FAILED',
          message: error instanceof Error ? error.message : 'Build failed.'
        }
      });
      return 1;
    }
  }

  if (parsed.command === 'flash') {
    const required = requireProject(parsed, io, 'flash');
    if (!required.ok) return required.exitCode;
    const projectPath = required.projectPath;

    if (parsed.action === 'mtp' || parsed.action === 'program-mtp') {
      const result = await programProjectMtp(projectPath, { serialAdapter: options.serialAdapter });
      return writeCommandResult(io, 'flash', result, { action: parsed.action });
    }
    if (parsed.action === 'offline' || parsed.action === 'program-offline') {
      const result = await programProjectOffline(projectPath, { serialAdapter: options.serialAdapter });
      return writeCommandResult(io, 'flash', result, { action: parsed.action });
    }
    if (parsed.action === 'reset') {
      const result = await resetProjectTarget(projectPath, { serialAdapter: options.serialAdapter });
      return writeCommandResult(io, 'flash', result, { action: parsed.action });
    }

    return writeInvalidAction(io, 'flash', parsed.action, 'flash action must be mtp, offline, or reset.');
  }

  if (parsed.command === 'option') {
    const required = requireProject(parsed, io, 'option');
    if (!required.ok) return required.exitCode;
    const projectPath = required.projectPath;

    if (parsed.action === 'read') {
      const result = await readProjectOption(projectPath, {
        serialAdapter: options.serialAdapter,
        startAddress: parsed.address,
        byteLength: parsed.length
      });
      return writeCommandResult(io, 'option', result, { action: parsed.action });
    }
    if (parsed.action === 'write') {
      if (!parsed.values) {
        writeJson(io, {
          command: 'option',
          action: 'write',
          ok: false,
          error: {
            code: 'CLI_OPTION_VALUES_REQUIRED',
            message: 'option write requires --values <byte[,byte...]>.' 
          }
        });
        return 2;
      }
      const result = await writeProjectOption(projectPath, parsed.values, {
        serialAdapter: options.serialAdapter,
        startAddress: parsed.address
      });
      return writeCommandResult(io, 'option', result, { action: parsed.action });
    }

    return writeInvalidAction(io, 'option', parsed.action, 'option action must be read or write.');
  }

  if (parsed.command === 'debug') {
    const service = new HardwareDebugService({ serialAdapter: options.serialAdapter });

    if (parsed.action === 'enter') {
      const required = requireProject(parsed, io, 'debug');
      if (!required.ok) return required.exitCode;
      const result = await service.enter(required.projectPath, { simulator: parsed.simulator });
      return writeCommandResult(io, 'debug', result, { action: parsed.action });
    }
    if (parsed.action === 'exit') {
      return writeCommandResult(io, 'debug', await service.exit(), { action: parsed.action });
    }
    if (parsed.action === 'run') {
      return writeCommandResult(io, 'debug', await service.run(), { action: parsed.action });
    }
    if (parsed.action === 'step') {
      if (parsed.simulator === 'software') {
        const required = requireProject(parsed, io, 'debug');
        if (!required.ok) return required.exitCode;
        await service.enter(required.projectPath, { simulator: parsed.simulator });
      }
      return writeCommandResult(io, 'debug', await service.step(), { action: parsed.action });
    }
    if (parsed.action === 'stop') {
      return writeCommandResult(io, 'debug', await service.stop(), { action: parsed.action });
    }
    if (parsed.action === 'clear-breakpoint') {
      return writeCommandResult(io, 'debug', await service.clearBreakpoint(), { action: parsed.action });
    }
    if (parsed.action === 'poll-breakpoint-stop') {
      return writeCommandResult(io, 'debug', await service.pollBreakpointStop(), { action: parsed.action });
    }
    if (parsed.action === 'set-breakpoint') {
      if (parsed.address === undefined) {
        writeJson(io, {
          command: 'debug',
          action: 'set-breakpoint',
          ok: false,
          error: {
            code: 'CLI_DEBUG_ADDRESS_REQUIRED',
            message: 'debug set-breakpoint requires --address <word-address>.'
          }
        });
        return 2;
      }
      return writeCommandResult(io, 'debug', await service.setBreakpoint(parsed.address), {
        action: parsed.action
      });
    }

    return writeInvalidAction(
      io,
      'debug',
      parsed.action,
      'debug action must be enter, exit, run, step, stop, set-breakpoint, clear-breakpoint, or poll-breakpoint-stop.'
    );
  }

  if (parsed.command === 'test-window') {
    const required = requireProject(parsed, io, 'test-window');
    if (!required.ok) return required.exitCode;
    const projectPath = required.projectPath;
    if (!isDeviceTestWindowId(parsed.windowId)) {
      writeJson(io, {
        command: 'test-window',
        windowId: parsed.windowId ?? '',
        ok: false,
        error: {
          code: 'CLI_TEST_WINDOW_INVALID',
          message: 'test-window requires mtp-code, sram, sfr, writer1, or writer2.'
        }
      });
      return 2;
    }

    const result = await runProjectTestWindow(projectPath, parsed.windowId, {
      serialAdapter: options.serialAdapter,
      simulator: parsed.simulator,
      byteLength: parsed.length
    });
    return writeCommandResult(io, 'test-window', result, { windowId: parsed.windowId });
  }

  writeJson(io, {
    command: parsed.command || '',
    ok: false,
    error: {
      code: 'CLI_COMMAND_UNKNOWN',
      message: parsed.command ? `Unknown command: ${parsed.command}.` : 'Command is required.'
    }
  });
  return 2;
}

function parseArgs(argv: string[]): ParsedCliArgs {
  const [command = '', maybeAction = '', ...tail] = argv;
  const hasAction = command !== 'build' && maybeAction !== '' && !maybeAction.startsWith('--');
  const action = hasAction ? maybeAction : undefined;
  const rest = hasAction ? tail : [maybeAction, ...tail].filter(Boolean);
  let projectPath: string | undefined;
  let json = false;
  let address: number | undefined;
  let length: number | undefined;
  let values: number[] | undefined;
  let simulator: SimulatorMode | undefined;

  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index];
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg === '--project') {
      projectPath = rest[index + 1];
      index += 1;
      continue;
    }
    if (arg === '--address') {
      address = parseNumber(rest[index + 1]);
      index += 1;
      continue;
    }
    if (arg === '--length') {
      length = parseNumber(rest[index + 1]);
      index += 1;
      continue;
    }
    if (arg === '--values') {
      values = parseByteList(rest[index + 1]);
      index += 1;
      continue;
    }
    if (arg === '--simulator') {
      simulator = parseSimulator(rest[index + 1]);
      index += 1;
    }
  }

  return { command, action, projectPath, json, address, length, values, windowId: action, simulator };
}

function requireProject(
  parsed: ParsedCliArgs,
  io: CliIo,
  command: string
): { ok: true; projectPath: string } | { ok: false; exitCode: number } {
  if (parsed.projectPath) return { ok: true, projectPath: parsed.projectPath };

  writeJson(io, {
    command,
    action: parsed.action,
    ok: false,
    error: {
      code: 'CLI_PROJECT_REQUIRED',
      message: `${command} requires --project <path>.`
    }
  });
  return { ok: false, exitCode: 2 };
}

function writeCommandResult(
  io: CliIo,
  command: string,
  result: { ok: boolean },
  metadata: Record<string, unknown>
): number {
  writeJson(io, {
    command,
    ...metadata,
    ok: result.ok,
    result
  });
  return result.ok ? 0 : 1;
}

function writeInvalidAction(io: CliIo, command: string, action: string | undefined, message: string): number {
  writeJson(io, {
    command,
    action: action ?? '',
    ok: false,
    error: {
      code: 'CLI_ACTION_INVALID',
      message
    }
  });
  return 2;
}

function isDeviceTestWindowId(value: string | undefined): value is DeviceTestWindowId {
  return value === 'mtp-code' || value === 'sram' || value === 'sfr' || value === 'writer1' || value === 'writer2';
}

function parseNumber(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseByteList(value: string | undefined): number[] | undefined {
  if (!value) return undefined;
  return value.split(',').map((item) => parseNumber(item.trim()) ?? 0);
}

function parseSimulator(value: string | undefined): SimulatorMode | undefined {
  if (value === 'software' || value === 'hardware') return value;
  return undefined;
}

function writeJson(io: CliIo, value: unknown): void {
  io.stdout(`${JSON.stringify(value, null, 2)}\n`);
}

const defaultIo: CliIo = {
  stdout(line) {
    process.stdout.write(line);
  },
  stderr(line) {
    process.stderr.write(line);
  }
};

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/cli.js')) {
  const exitCode = await runCli(process.argv.slice(2));
  process.exitCode = exitCode;
}
