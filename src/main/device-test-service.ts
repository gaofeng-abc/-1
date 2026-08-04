import { FLASH_PROTOCOL } from '../shared/flash-protocol';
import { FlashService, type FlashTransport } from '../shared/flash-service';
import type { SimulatorMode } from '../shared/project-schema';
import { loadProjectFromFile } from './project-service';
import { nodeSerialPortAdapter } from './serialport-adapter';
import {
  SerialFlashTransport,
  listSerialPorts,
  type SerialPortAdapter
} from './serial-flash-transport';
import { createSoftwareSimulatorFromProject } from './software-simulator';

export type DeviceTestWindowId = 'mtp-code' | 'sram' | 'sfr' | 'writer1' | 'writer2';

export interface RunProjectTestWindowOptions {
  createTransport?: () => FlashTransport | Promise<FlashTransport>;
  serialAdapter?: SerialPortAdapter;
  simulator?: SimulatorMode;
  byteLength?: number;
  writerIteration?: number;
  wordCount?: number;
}

export type RunProjectTestWindowResult =
  | {
        ok: true;
        code:
          | 'TEST_WINDOW_SNAPSHOT'
          | 'TEST_WRITER_PROGRAMMED'
          | 'TEST_WINDOW_SIMULATED'
          | 'TEST_WRITER_SIMULATED';
        execution: 'hardware' | 'simulation';
        windowId: DeviceTestWindowId;
      message: string;
      baseAddress: number;
      bytes: number[];
      logLines: string[];
    }
  | {
      ok: false;
      code:
        | 'TEST_PORT_UNAVAILABLE'
        | 'TEST_TRANSPORT_UNAVAILABLE'
        | 'TEST_WINDOW_READ_FAILED'
        | 'TEST_WRITER_PROGRAM_FAILED';
      windowId: DeviceTestWindowId;
      message: string;
      baseAddress: number;
      bytes: number[];
      logLines: string[];
      failedAt?: string;
    };

export async function runProjectTestWindow(
  projectPath: string,
  windowId: DeviceTestWindowId,
  options: RunProjectTestWindowOptions = {}
): Promise<RunProjectTestWindowResult> {
  const loaded = await loadProjectFromFile(projectPath);
  const baseAddress = getTestWindowBaseAddress(windowId);
  if (options.simulator === 'software') {
    return runSoftwareTestWindow(projectPath, windowId, options);
  }

  const transportResult = await createFlashTransport(loaded.project.flash, options);
  if (!transportResult.ok) {
    return {
      ok: false,
      code: transportResult.code,
      windowId,
      message: transportResult.message,
      baseAddress,
      bytes: [],
      logLines: []
    };
  }

  try {
    const service = new FlashService(transportResult.transport);

    if (windowId === 'writer1' || windowId === 'writer2') {
      const writerIteration = options.writerIteration ?? 1;
      const image = buildWriterTestImage(windowId, writerIteration, options.wordCount ?? 64);
      const result = await service.programMtp(image);
      if (!result.ok) {
        return {
          ok: false,
          code: 'TEST_WRITER_PROGRAM_FAILED',
          windowId,
          message: `Writer test failed at ${result.failedAt ?? 'unknown step'}.`,
          baseAddress,
          bytes: [...image.slice(0, 64)],
          logLines: service.getLog(),
          failedAt: result.failedAt
        };
      }

      return {
        ok: true,
        code: 'TEST_WRITER_PROGRAMMED',
        execution: 'hardware',
        windowId,
        message: `${formatTestWindowLabel(windowId)} programmed iteration ${writerIteration}.`,
        baseAddress,
        bytes: [...image.slice(0, 64)],
        logLines: service.getLog()
      };
    }

    const result = await readTestWindowSnapshot(service, windowId, options.byteLength);
    if (!result.ok) {
      return {
        ok: false,
        code: 'TEST_WINDOW_READ_FAILED',
        windowId,
        message: `${formatTestWindowLabel(windowId)} read command failed.`,
        baseAddress,
        bytes: [],
        logLines: service.getLog()
      };
    }

    return {
        ok: true,
        code: 'TEST_WINDOW_SNAPSHOT',
        execution: 'hardware',
      windowId,
      message: `${formatTestWindowLabel(windowId)} snapshot read.`,
      baseAddress,
      bytes: [...result.data],
      logLines: service.getLog()
    };
  } finally {
    await closeFlashTransport(transportResult.transport);
  }
}

async function runSoftwareTestWindow(
  projectPath: string,
  windowId: DeviceTestWindowId,
  options: RunProjectTestWindowOptions
): Promise<RunProjectTestWindowResult> {
  const baseAddress = getTestWindowBaseAddress(windowId);

  if (windowId === 'writer1' || windowId === 'writer2') {
    const writerIteration = options.writerIteration ?? 1;
    const image = buildWriterTestImage(windowId, writerIteration, options.wordCount ?? 64);
    return {
        ok: true,
        code: 'TEST_WRITER_SIMULATED',
        execution: 'simulation',
        windowId,
        message: `Simulation only: ${formatTestWindowLabel(windowId)} image generated for iteration ${writerIteration}; no device was programmed.`,
      baseAddress,
      bytes: [...image.slice(0, 64)],
      logLines: [`[sim] ${formatTestWindowLabel(windowId)} software image generated.`]
    };
  }

  if (windowId === 'mtp-code') {
    const loadedSimulator = await createSoftwareSimulatorFromProject(projectPath);
    if (!loadedSimulator.ok) {
      return {
        ok: false,
        code: 'TEST_WINDOW_READ_FAILED',
        windowId,
        message: loadedSimulator.message,
        baseAddress,
        bytes: [],
        logLines: loadedSimulator.logLines
      };
    }

    const byteLength = options.byteLength ?? 0x80;
    return {
        ok: true,
        code: 'TEST_WINDOW_SIMULATED',
        execution: 'simulation',
        windowId,
        message: 'Simulation only: MTP CODE image loaded from the local build output.',
      baseAddress,
      bytes: [...loadedSimulator.binary.slice(0, byteLength)],
      logLines: [...loadedSimulator.logLines, '[sim] MTP CODE snapshot loaded from build output.']
    };
  }

  const loadedSimulator = await createSoftwareSimulatorFromProject(projectPath);
  if (!loadedSimulator.ok) {
    return {
      ok: false,
      code: 'TEST_WINDOW_READ_FAILED',
      windowId,
      message: loadedSimulator.message,
      baseAddress,
      bytes: [],
      logLines: loadedSimulator.logLines
    };
  }

  const run = loadedSimulator.simulator.runUntilStop();
  if (!run.ok) {
    return {
      ok: false,
      code: 'TEST_WINDOW_READ_FAILED',
      windowId,
      message: run.message,
      baseAddress,
      bytes: [],
      logLines: [...loadedSimulator.logLines, `[sim] ${run.message}`]
    };
  }

  const snapshot = loadedSimulator.simulator.snapshot();
  const byteLength = options.byteLength ?? (windowId === 'sram' ? 0x40 : 0x80);
  const bytes = windowId === 'sram' ? snapshot.sram.slice(0, byteLength) : snapshot.sfr.slice(0, byteLength);

  return {
      ok: true,
      code: 'TEST_WINDOW_SIMULATED',
      execution: 'simulation',
      windowId,
      message: `Simulation only: ${formatTestWindowLabel(windowId)} snapshot generated by the instruction interpreter.`,
    baseAddress,
    bytes,
    logLines: [
      ...loadedSimulator.logLines,
      `[sim] Software simulator executed ${run.steps} instruction(s).`,
      `[sim] ${formatTestWindowLabel(windowId)} software snapshot generated.`
    ]
  };
}

export function buildWriterTestImage(
  windowId: 'writer1' | 'writer2',
  writerIteration: number,
  wordCount: number
): Uint8Array {
  if (!Number.isInteger(wordCount) || wordCount < 1 || wordCount > 1024) {
    throw new RangeError(`Writer word count must be 1..1024, got ${wordCount}.`);
  }
  if (!Number.isInteger(writerIteration) || writerIteration < 1) {
    throw new RangeError(`Writer iteration must be >= 1, got ${writerIteration}.`);
  }

  const wordValue =
    windowId === 'writer1'
      ? writerIteration & 0xffff
      : writerIteration % 2 === 1
        ? 0xffff
        : 0x0000;
  const image = new Uint8Array(wordCount * 2);
  for (let offset = 0; offset < image.length; offset += 2) {
    image[offset] = wordValue & 0xff;
    image[offset + 1] = (wordValue >> 8) & 0xff;
  }
  return image;
}

async function readTestWindowSnapshot(
  service: FlashService,
  windowId: 'mtp-code' | 'sram' | 'sfr',
  byteLength?: number
) {
  if (windowId === 'mtp-code') {
    return service.readMtpCode(0x0000, byteLength ?? 0x80);
  }
  if (windowId === 'sram') {
    return service.readSram(0x80, byteLength ?? 0x40);
  }
  return service.readSfr(0x0000, byteLength ?? 0x80);
}

function getTestWindowBaseAddress(windowId: DeviceTestWindowId): number {
  if (windowId === 'sram') return 0x80;
  return 0x0000;
}

async function createFlashTransport(
  flash: { comPort: string; baudRate: number },
  options: RunProjectTestWindowOptions
): Promise<
  | { ok: true; transport: FlashTransport }
  | { ok: false; code: 'TEST_PORT_UNAVAILABLE' | 'TEST_TRANSPORT_UNAVAILABLE'; message: string }
> {
  if (options.createTransport) {
    return { ok: true, transport: await options.createTransport() };
  }

  const adapter = options.serialAdapter ?? nodeSerialPortAdapter;
  const ports = await listSerialPorts(adapter);
  const selectedPort = flash.comPort || ports[0]?.path;

  if (!selectedPort) {
    return {
      ok: false,
      code: 'TEST_PORT_UNAVAILABLE',
      message: 'No serial port is available for device test mode.'
    };
  }

  try {
    return {
      ok: true,
      transport: await SerialFlashTransport.open(
        {
          path: selectedPort,
          baudRate: flash.baudRate || FLASH_PROTOCOL.DEFAULT_BAUD_RATE
        },
        adapter
      )
    };
  } catch (error) {
    return {
      ok: false,
      code: 'TEST_TRANSPORT_UNAVAILABLE',
      message: error instanceof Error ? error.message : 'Serial test transport is not configured yet.'
    };
  }
}

async function closeFlashTransport(transport: FlashTransport): Promise<void> {
  try {
    await transport.close?.();
  } catch {
    // Best-effort cleanup: preserve the original device-test result.
  }
}

function formatTestWindowLabel(windowId: DeviceTestWindowId): string {
  const labels: Record<DeviceTestWindowId, string> = {
    'mtp-code': 'MTP CODE',
    sram: 'SRAM',
    sfr: 'SFR',
    writer1: 'Writer1',
    writer2: 'Writer2'
  };
  return labels[windowId];
}
