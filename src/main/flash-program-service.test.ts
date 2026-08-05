import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FLASH_COMMANDS,
  buildOptionReadPayload,
  buildOptionWritePayload,
  encodeFlashFrame
} from '../shared/flash-protocol';
import { formatFlashThroughputSummary, type FlashTransport, type FlashTransportReadResult } from '../shared/flash-service';
import { buildProject } from './build-service';
import { createProjectOnDisk } from './project-service';
import {
  programProjectMtp,
  programProjectOffline,
  readProjectOption,
  resetProjectTarget,
  writeProjectOption,
  classifyFlashConnectionFailure,
  testFlashConnection
} from './flash-program-service';
import type { SerialPortLike } from './serial-flash-transport';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-flash-'));
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

class MemoryTransport implements FlashTransport {
  readonly writes: Uint8Array[] = [];
  closeCount = 0;
  readonly readTimeouts: Array<number | undefined> = [];
  private readonly reads: FlashTransportReadResult[];

  constructor(reads: FlashTransportReadResult[]) {
    this.reads = [...reads];
  }

  async clearInput(): Promise<void> {}

  async write(data: Uint8Array): Promise<void> {
    this.writes.push(data);
  }

  async readFrame(timeoutMs?: number): Promise<FlashTransportReadResult> {
    this.readTimeouts.push(timeoutMs);
    return this.reads.shift() ?? { ok: false, error: 'TIMEOUT' };
  }

  async close(): Promise<void> {
    this.closeCount += 1;
  }
}

class ScriptedSerialPort extends EventEmitter implements SerialPortLike {
  readonly writes: Uint8Array[] = [];
  closeCount = 0;
  private readonly reads: FlashTransportReadResult[];

  constructor(reads: FlashTransportReadResult[]) {
    super();
    this.reads = [...reads];
  }

  write(data: Uint8Array, callback: (error?: Error | null) => void): void {
    this.writes.push(data);
    callback(null);
    const next = this.reads.shift();
    if (next?.ok) {
      this.emit('data', encodeFlashFrame(next.frame.command, next.frame.payload));
    }
  }

  drain(callback: (error?: Error | null) => void): void {
    callback(null);
  }

  flush(callback: (error?: Error | null) => void): void {
    callback(null);
  }

  close(callback?: (error?: Error | null) => void): void {
    this.closeCount += 1;
    callback?.(null);
  }
}

class FailingDrainSerialPort extends ScriptedSerialPort {
  override drain(callback: (error?: Error | null) => void): void {
    callback(new Error('Draining connection (FlushFileBuffers): Unknown error code 1'));
  }
}

describe('flash program service', () => {
  it('reports a missing BIN artifact before touching transport', async () => {
    const created = await createProjectOnDisk(tempRoot, 'NoBuild');

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => {
        throw new Error('transport should not be created');
      }
    });

    expect(result).toEqual({
      ok: false,
      code: 'FLASH_BIN_MISSING',
      message: 'Build output BIN was not found. Build the project before downloading.',
      logLines: []
    });
  });

  it('returns an explicit unavailable error when no serial transport is configured', async () => {
    const created = await createProjectOnDisk(tempRoot, 'NoTransport');
    await buildProject(created.projectPath);

    const result = await programProjectMtp(created.projectPath, {
      serialAdapter: {
        list: async () => [],
        open: () => {
          throw new Error('no port should open');
        }
      }
    });

    expect(result).toEqual({
      ok: false,
      code: 'FLASH_PORT_UNAVAILABLE',
      message: 'No serial port is available for MTP download.',
      logLines: []
    });
  });

  it('programs the built BIN through FlashService when a transport is provided', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Program');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        { ...created.project, flash: { ...created.project.flash, verifyAfterMtp: true } },
        null,
        2
      ),
      'utf8'
    );
    await buildProject(created.projectPath);
    const image = await readFile(join(tempRoot, 'build', 'main.bin'));
    const mtpImage = padTestMtpImage(image);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO),
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ...mtpWriteAcks(mtpImage),
      ...mtpReadAcks(mtpImage),
      ack(FLASH_COMMANDS.CMD_TARGET_POWER_RESET)
    ]);

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => transport
    });

    expect(result.ok).toBe(true);
    expect(result.logLines.some((line) => /\bTX\b/.test(line))).toBe(true);
    expect(result.logLines).toContainEqual(
      expect.stringMatching(/^Summary bytes=\d+ elapsed=\d+ms throughput=\d+\.\d{2}B\/s$/)
    );
    expect(transport.writes.map((frame) => frame[1]).slice(0, 4)).toEqual([
      FLASH_COMMANDS.CMD_DEVICE_RESET,
      FLASH_COMMANDS.CMD_GET_DEVICE_INFO,
      FLASH_COMMANDS.CMD_DEVICE_RESET,
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE
    ]);
    expect(transport.writes.map((frame) => frame[1])).toContain(FLASH_COMMANDS.CMD_ENTER_PROG_MODE);
    expect(transport.writes.map((frame) => frame[1])).toContain(FLASH_COMMANDS.CMD_MTP_WRITE);
    expect(transport.writes.map((frame) => frame[1])).toContain(FLASH_COMMANDS.CMD_MTP_READ);
    expect(transport.writes.map((frame) => frame[1])).not.toContain(FLASH_COMMANDS.CMD_OPTION_WRITE);
    expect(transport.writes.map((frame) => frame[1])).not.toContain(FLASH_COMMANDS.CMD_OPTION_READ);
    expect(transport.writes.map((frame) => frame[1])).toContain(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);
    expect(transport.closeCount).toBe(1);
    expect(image).toBeInstanceOf(Buffer);
  });

  it('allows projects to explicitly skip MTP read-back verification', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ProgramWithoutReadback');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          flash: {
            ...created.project.flash,
            verifyAfterMtp: false
          }
        },
        null,
        2
      ),
      'utf8'
    );
    await buildProject(created.projectPath);
    const image = await readFile(join(tempRoot, 'build', 'main.bin'));
    const mtpImage = padTestMtpImage(image);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO),
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ...mtpWriteAcks(mtpImage),
      ack(FLASH_COMMANDS.CMD_TARGET_POWER_RESET)
    ]);

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => transport
    });

    expect(result.ok).toBe(true);
    expect(transport.writes.map((frame) => frame[1])).not.toContain(FLASH_COMMANDS.CMD_MTP_READ);
  });

  it('maps a cancelled MTP session and closes the transport without verifying or resetting', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CancelledMtp');
    await buildProject(created.projectPath);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO),
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ack(FLASH_COMMANDS.CMD_MTP_WRITE)
    ]);

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => transport,
      isCancelled: () => transport.writes.some((frame) => frame[1] === FLASH_COMMANDS.CMD_MTP_WRITE)
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'FLASH_PROGRAM_CANCELLED',
      failedAt: 'cancelled'
    });
    expect(result.logLines).toContain('Result=CANCELLED');
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEVICE_RESET,
      FLASH_COMMANDS.CMD_GET_DEVICE_INFO,
      FLASH_COMMANDS.CMD_DEVICE_RESET,
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
      FLASH_COMMANDS.CMD_MTP_WRITE
    ]);
    expect(transport.closeCount).toBe(1);
  });

  it('auto-probes serial ports until GET_DEVICE_INFO responds before MTP programming', async () => {
    const created = await createProjectOnDisk(tempRoot, 'AutoProbe');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          flash: {
            ...created.project.flash,
            comPort: 'COM3',
            portMode: 'auto',
            verifyAfterMtp: true
          }
        },
        null,
        2
      ),
      'utf8'
    );
    await buildProject(created.projectPath);
    const image = await readFile(join(tempRoot, 'build', 'main.bin'));
    const mtpImage = padTestMtpImage(image);
    const badPort = new ScriptedSerialPort([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      nack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO)
    ]);
    const goodPort = new ScriptedSerialPort([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO, extendedDeviceInfoBytes()),
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ...mtpWriteAcks(mtpImage, 254),
      ...mtpReadAcks(mtpImage),
      ack(FLASH_COMMANDS.CMD_TARGET_POWER_RESET)
    ]);
    const ports = { COM3: badPort, COM6: goodPort };
    const openedPorts: string[] = [];

    const result = await programProjectMtp(created.projectPath, {
      serialAdapter: {
        list: async () => [
          { path: 'COM3', manufacturer: 'Other', serialNumber: '' },
          { path: 'COM6', manufacturer: 'HK Writer', serialNumber: '' }
        ],
        open: (options) => {
          openedPorts.push(options.path);
          const port = ports[options.path as keyof typeof ports];
          if (!port) throw new Error(`No scripted port for ${options.path}`);
          return port;
        }
      }
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.portPath).toBe('COM6');
    expect(openedPorts).toEqual(['COM3', 'COM6']);
    expect(result.logLines).toContain('[flash] COM3: GET_DEVICE_INFO handshake failed.');
    expect(result.logLines).toContain('[flash] Auto-connected COM6.');
    expect(badPort.closeCount).toBe(1);
    expect(goodPort.closeCount).toBe(1);
  });

  it('converts a native serial drain exception into a transport result', async () => {
    const created = await createProjectOnDisk(tempRoot, 'DrainFailure');
    await buildProject(created.projectPath);
    const failingPort = new FailingDrainSerialPort([]);

    const result = await programProjectMtp(created.projectPath, {
      serialAdapter: {
        list: async () => [{ path: 'COM2', manufacturer: 'Bridge', serialNumber: '' }],
        open: () => failingPort
      }
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'FLASH_TRANSPORT_UNAVAILABLE'
    });
    expect(result.logLines.join('\n')).toContain('Draining connection');
    expect(failingPort.closeCount).toBe(1);
  });

  it('classifies an automatic connection handshake NACK with the protocol status', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ConnectionNack');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      nack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO, 0x15)
    ]);

    const result = await testFlashConnection(created.projectPath, {
      createTransport: () => transport
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'FLASH_CONNECTION_NACK',
      message: 'Device rejected GET_DEVICE_INFO with ERR_UNKNOWN (0x15).'
    });
    expect(transport.closeCount).toBe(1);
  });

  it('uses project serial timeout and retry settings for the flash service', async () => {
    const created = await createProjectOnDisk(tempRoot, 'FlashSettings');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          flash: {
            ...created.project.flash,
            timeoutMs: 777,
            retryCount: 1,
            verifyAfterMtp: true
          }
        },
        null,
        2
      ),
      'utf8'
    );
    await buildProject(created.projectPath);
    const image = await readFile(join(tempRoot, 'build', 'main.bin'));
    const mtpImage = padTestMtpImage(image);
    const transport = new MemoryTransport([
      { ok: false, error: 'TIMEOUT' },
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO),
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ...mtpWriteAcks(mtpImage),
      ...mtpReadAcks(mtpImage),
      ack(FLASH_COMMANDS.CMD_TARGET_POWER_RESET)
    ]);

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => transport
    });

    expect(result.ok).toBe(true);
    expect(transport.readTimeouts.filter((timeout) => timeout !== undefined)).toEqual(
      expect.arrayContaining([777])
    );
    expect(transport.readTimeouts.every((timeout) => timeout === 777)).toBe(true);
    expect(result.logLines).toContain('retry 1/1 after TIMEOUT');
  });

  it('ignores suspicious sub-1KB MTP size reports from the writer handshake', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SuspiciousMtpSize');
    await buildProject(created.projectPath);
    const image = Uint8Array.from({ length: 1024 }, (_value, index) => index & 0xff);
    await writeFile(join(tempRoot, 'build', 'main.bin'), image);
    const projectImage = await readFile(join(tempRoot, 'build', 'SuspiciousMtpSize.bin'));
    const mtpImage = padTestMtpImage(projectImage);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO, extendedDeviceInfoBytes({ mtpBytes: 300 })),
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ...mtpWriteAcks(mtpImage, 254),
      ...mtpReadAcks(mtpImage),
      ack(FLASH_COMMANDS.CMD_TARGET_POWER_RESET)
    ]);

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => transport
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.logLines.join('\n')).not.toContain('exceeding target MTP capacity 300 byte(s)');
    expect(transport.closeCount).toBe(1);
  });

  it('blocks MTP programming when the BIN exceeds target capacity before opening transport', async () => {
    const created = await createProjectOnDisk(tempRoot, 'MtpTooSmall');
    await buildProject(created.projectPath);
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          target: {
            ...created.project.target,
            mtpBytes: 1
          }
        },
        null,
        2
      ),
      'utf8'
    );

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => {
        throw new Error('transport should not be created for MTP overflow');
      }
    });

    expect(result).toEqual({
      ok: false,
      code: 'FLASH_MTP_CAPACITY',
      message: expect.stringContaining('exceeding target MTP capacity 1 byte(s).'),
      logLines: []
    });
  });

  it('writes the provided OPTION editor payload after MTP when project flash settings request it', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ProgramOptionAfterMtp');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          flash: {
            ...created.project.flash,
            programOptionAfterMtp: true,
            verifyAfterMtp: true
          }
        },
        null,
        2
      ),
      'utf8'
    );
    await buildProject(created.projectPath);
    const image = await readFile(join(tempRoot, 'build', 'main.bin'));
    const mtpImage = padTestMtpImage(image);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO),
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ...mtpWriteAcks(mtpImage),
      ...mtpReadAcks(mtpImage),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ack(FLASH_COMMANDS.CMD_OPTION_WRITE),
      {
        ok: true,
        frame: {
          command: FLASH_COMMANDS.CMD_OPTION_READ | 0x80,
          payload: Uint8Array.from([0x00, 0xaa, 0x55])
        }
      },
      ack(FLASH_COMMANDS.CMD_TARGET_POWER_RESET)
    ]);

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => transport,
      optionStartAddress: 2,
      optionBytes: [0xaa, 0x55]
    });

    expect(result.ok).toBe(true);
    expect(transport.writes.map((frame) => frame[1])).toEqual(
      expect.arrayContaining([
        FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
        FLASH_COMMANDS.CMD_MTP_WRITE,
        FLASH_COMMANDS.CMD_OPTION_WRITE,
        FLASH_COMMANDS.CMD_TARGET_POWER_RESET
      ])
    );
    const optionWriteIndex = transport.writes.findIndex(
      (frame) => frame[1] === FLASH_COMMANDS.CMD_OPTION_WRITE
    );
    expect(optionWriteIndex).toBeGreaterThan(0);
    expect(transport.writes[optionWriteIndex]).toEqual(
      encodeFlashFrame(
        FLASH_COMMANDS.CMD_OPTION_WRITE,
        buildOptionWritePayload(2, Uint8Array.from([0xaa, 0x55]))
      )
    );
    expect(transport.closeCount).toBe(1);
  });

  it('programs the built BIN through the offline download command flow', async () => {
    const created = await createProjectOnDisk(tempRoot, 'OfflineProgram');
    await buildProject(created.projectPath);
    const image = await readFile(join(tempRoot, 'build', 'main.bin'));
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_OFFLINE_ERASE),
      ...offlineWriteAcks(image),
      ack(FLASH_COMMANDS.CMD_OFFLINE_VERIFY)
    ]);

    const result = await programProjectOffline(created.projectPath, {
      createTransport: () => transport
    });

    expect(result.ok).toBe(true);
    expect(result.code).toBe('FLASH_OFFLINE_PROGRAMMED');
    expect(result.logLines).toContainEqual(
      expect.stringMatching(/^Summary bytes=\d+ elapsed=\d+ms throughput=\d+\.\d{2}B\/s$/)
    );
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_OFFLINE_ERASE,
      ...offlineWriteCommands(image),
      FLASH_COMMANDS.CMD_OFFLINE_VERIFY
    ]);
    expect(transport.closeCount).toBe(1);
  });

  it('maps a cancelled offline download and closes the transport before the first data write', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CancelledOffline');
    await buildProject(created.projectPath);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_OFFLINE_ERASE)
    ]);

    const result = await programProjectOffline(created.projectPath, {
      createTransport: () => transport,
      isCancelled: () => transport.writes.length >= 1
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'FLASH_OFFLINE_PROGRAM_CANCELLED',
      failedAt: 'cancelled'
    });
    expect(result.logLines).toContain('Result=CANCELLED');
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_OFFLINE_ERASE
    ]);
    expect(transport.closeCount).toBe(1);
  });

  it('downloads the project-level image instead of the first source BIN', async () => {
    const created = await createProjectOnDisk(tempRoot, 'MultiFlash');
    await writeFile(join(tempRoot, 'src', 'tail.asm'), 'ORG 0\nNOP\nRET\nEND\n', 'utf8');
    await writeFile(
      created.projectPath,
      JSON.stringify({
        ...created.project,
        files: [
          { path: 'src/main.c', type: 'c', role: 'main' },
          { path: 'src/tail.asm', type: 'asm', role: 'source' }
        ]
      }, null, 2),
      'utf8'
    );
    await buildProject(created.projectPath);
    const projectImage = await readFile(join(tempRoot, 'build', 'MultiFlash.bin'));
    await writeFile(join(tempRoot, 'build', 'main.bin'), Uint8Array.from([0xff]));

    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_OFFLINE_ERASE),
      ...offlineWriteAcks(projectImage),
      ack(FLASH_COMMANDS.CMD_OFFLINE_VERIFY)
    ]);
    const result = await programProjectOffline(created.projectPath, {
      createTransport: () => transport
    });

    expect(result.ok).toBe(true);
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_OFFLINE_ERASE,
      ...offlineWriteCommands(projectImage),
      FLASH_COMMANDS.CMD_OFFLINE_VERIFY
    ]);
    expect(transport.writes.some((frame) => frame.includes(projectImage[0]))).toBe(true);
  });

  it('formats flash throughput summaries with elapsed time and bytes per second', () => {
    expect(formatFlashThroughputSummary(300, 120)).toBe(
      'Summary bytes=300 elapsed=120ms throughput=2500.00B/s'
    );
    expect(formatFlashThroughputSummary(300, 0)).toBe(
      'Summary bytes=300 elapsed=0ms throughput=0.00B/s'
    );
  });

  it('rejects a previously built BIN after the C source changes', async () => {
    const created = await createProjectOnDisk(tempRoot, 'StaleSource');
    await buildProject(created.projectPath);
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      'int main(void) { PA = 1; PA = 0; return 0; }\n',
      'utf8'
    );

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => {
        throw new Error('transport should not be created for stale output');
      }
    });

    expect(result).toEqual({
      ok: false,
      code: 'FLASH_BUILD_STALE',
      message: 'Project sources or settings changed after the last successful build. Rebuild before downloading.',
      logLines: []
    });
  });

  it('warns and continues when staleBuildPolicy is warn', async () => {
    const created = await createProjectOnDisk(tempRoot, 'StaleWarn');
    await buildProject(created.projectPath);
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          flash: {
            ...created.project.flash,
            staleBuildPolicy: 'warn',
            verifyAfterMtp: true
          }
        },
        null,
        2
      ),
      'utf8'
    );
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      'int main(void) { PA = 1; return 0; }\n',
      'utf8'
    );
    const image = await readFile(join(tempRoot, 'build', 'main.bin'));
    const mtpImage = padTestMtpImage(image);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO),
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ...mtpWriteAcks(mtpImage),
      ...mtpReadAcks(mtpImage),
      ack(FLASH_COMMANDS.CMD_TARGET_POWER_RESET)
    ]);

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => transport
    });

    expect(result.ok).toBe(true);
    expect(result.logLines[0]).toContain('FLASH_BUILD_STALE');
    expect(result.logLines[0]).toContain('staleBuildPolicy=warn');
  });

  it('invalidates the previous successful build after a later build fails', async () => {
    const created = await createProjectOnDisk(tempRoot, 'FailedRebuild');
    await buildProject(created.projectPath);
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      'int main(void) { PA = missing; return 0; }\n',
      'utf8'
    );
    const failedBuild = await buildProject(created.projectPath);
    expect(failedBuild.success).toBe(false);

    const result = await programProjectMtp(created.projectPath, {
      createTransport: () => {
        throw new Error('transport should not be created after a failed build');
      }
    });

    expect(result).toEqual({
      ok: false,
      code: 'FLASH_BIN_MISSING',
      message: 'Build output BIN was not found. Build the project before downloading.',
      logLines: []
    });
  });

  it('resets the target through FlashService without requiring a BIN artifact', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ResetOnly');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_TARGET_POWER_RESET)
    ]);

    const result = await resetProjectTarget(created.projectPath, {
      createTransport: () => transport
    });

    expect(result.ok).toBe(true);
    expect(result.code).toBe('FLASH_TARGET_RESET');
    expect(result.ok && result.mode).toBe('power');
    expect(result.message).toContain('TARGET_POWER_RESET');
    expect(result.logLines.some((line) => /\bTX\b/.test(line))).toBe(true);
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_TARGET_POWER_RESET
    ]);
    expect(transport.closeCount).toBe(1);
  });

  it('issues DEVICE_RESET for software reset mode', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftReset');
    const transport = new MemoryTransport([ack(FLASH_COMMANDS.CMD_DEVICE_RESET)]);

    const result = await resetProjectTarget(created.projectPath, {
      mode: 'software',
      createTransport: () => transport
    });

    expect(result).toMatchObject({
      ok: true,
      code: 'FLASH_TARGET_RESET',
      mode: 'software'
    });
    expect(result.message).toContain('DEVICE_RESET');
    expect(transport.writes.map((frame) => frame[1])).toEqual([FLASH_COMMANDS.CMD_DEVICE_RESET]);
    expect(transport.closeCount).toBe(1);
  });

  it('reads OPTION bytes through FlashService without requiring a BIN artifact', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ReadOption');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO),
      {
        ok: true,
        frame: {
          command: FLASH_COMMANDS.CMD_OPTION_READ | 0x80,
          payload: Uint8Array.from([0x00, 0x12, 0x34, 0x56])
        }
      }
    ]);

    const result = await readProjectOption(created.projectPath, {
      byteLength: 3,
      createTransport: () => transport
    });

    expect(result).toMatchObject({
      ok: true,
      code: 'FLASH_OPTION_READ',
      startAddress: 0,
      values: [0x12, 0x34, 0x56]
    });
    expect(transport.writes[0]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_DEVICE_RESET)
    );
    expect(transport.writes[1]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_GET_DEVICE_INFO)
    );
    expect(transport.writes[2]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_OPTION_READ, buildOptionReadPayload(0, 3))
    );
    expect(transport.closeCount).toBe(1);
  });

  it('writes OPTION bytes and verifies them with readback', async () => {
    const created = await createProjectOnDisk(tempRoot, 'WriteOption');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ack(FLASH_COMMANDS.CMD_OPTION_WRITE),
      {
        ok: true,
        frame: {
          command: FLASH_COMMANDS.CMD_OPTION_READ | 0x80,
          payload: Uint8Array.from([0x00, 0x01, 0x02])
        }
      }
    ]);

    const result = await writeProjectOption(created.projectPath, [0x01, 0x02], {
      startAddress: 4,
      createTransport: () => transport
    });

    expect(result).toMatchObject({
      ok: true,
      code: 'FLASH_OPTION_WRITTEN',
      startAddress: 4,
      values: [0x01, 0x02],
      message: expect.stringContaining('verified')
    });
    expect(result.ok && result.logLines).toContain('OPTION verify OK');
    expect(transport.writes[0]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_DEVICE_RESET)
    );
    expect(transport.writes[1]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_GET_DEVICE_INFO)
    );
    expect(transport.writes[2]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_ENTER_PROG_MODE, Uint8Array.from([0x01]))
    );
    expect(transport.writes[3]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_OPTION_WRITE, buildOptionWritePayload(4, Uint8Array.from([0x01, 0x02])))
    );
    expect(transport.writes[4]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_OPTION_READ, buildOptionReadPayload(4, 2))
    );
    expect(transport.closeCount).toBe(1);
  });

  it('reports OPTION verify mismatches with register and bit field names', async () => {
    const created = await createProjectOnDisk(tempRoot, 'OptionMismatch');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      ack(FLASH_COMMANDS.CMD_GET_DEVICE_INFO),
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ack(FLASH_COMMANDS.CMD_OPTION_WRITE),
      {
        ok: true,
        frame: {
          command: FLASH_COMMANDS.CMD_OPTION_READ | 0x80,
          payload: Uint8Array.from([0x00, 0x04])
        }
      }
    ]);

    const result = await writeProjectOption(created.projectPath, [0x00], {
      startAddress: 0,
      createTransport: () => transport
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain('OPT_LVR');
    expect(result.message).toContain('bits=bit2/PROTECT');
    expect(result.verifyMismatch).toMatchObject({
      address: 0,
      expected: 0x00,
      actual: 0x04,
      registerName: 'OPT_LVR'
    });
    expect(transport.closeCount).toBe(1);
  });
});

describe('classifyFlashConnectionFailure', () => {
  it('maps timeout, CRC, busy, and NACK into distinct connection codes', () => {
    expect(classifyFlashConnectionFailure({ transportError: 'TIMEOUT' })).toMatchObject({
      code: 'FLASH_CONNECTION_TIMEOUT'
    });
    expect(classifyFlashConnectionFailure({ transportError: 'CRC_MISMATCH' })).toMatchObject({
      code: 'FLASH_CONNECTION_CRC'
    });
    expect(classifyFlashConnectionFailure({ statusName: 'ERR_DEVICE_BUSY', status: 0x02 })).toMatchObject({
      code: 'FLASH_CONNECTION_BUSY',
      message: expect.stringContaining('busy')
    });
    expect(classifyFlashConnectionFailure({ statusName: 'ERR_NACK', status: 0x15 })).toMatchObject({
      code: 'FLASH_CONNECTION_NACK',
      message: expect.stringContaining('ERR_NACK')
    });
  });
});

describe('testFlashConnection', () => {
  it('parses GET_DEVICE_INFO into chip label and firmware version', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ConnTest');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEVICE_RESET),
      {
        ok: true,
        frame: {
          command: FLASH_COMMANDS.CMD_GET_DEVICE_INFO | 0x80,
          payload: Uint8Array.from([0x00, 0x81, 0x64, 0x01])
        }
      }
    ]);

    const result = await testFlashConnection(created.projectPath, {
      createTransport: () => transport
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.message).toContain('Chip: HK64S810x  Ver: 1.0');
    expect(result.chipLabel).toBe('HK64S810x');
    expect(result.firmwareVersion).toBe('1.0');
    expect(result.deviceInfoHex).toBe('81 64 01');
    expect(result.logLines.some((line) => /\bTX\b/.test(line))).toBe(true);
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEVICE_RESET,
      FLASH_COMMANDS.CMD_GET_DEVICE_INFO
    ]);
    expect(transport.closeCount).toBe(1);
  });

  it('reports occupied COM port errors distinctly during connection test', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ConnOccupied');

    const result = await testFlashConnection(created.projectPath, {
      createTransport: () => {
        throw new Error('Access denied opening COM7');
      }
    });

    expect(result).toEqual({
      ok: false,
      code: 'FLASH_PORT_OCCUPIED',
      message: 'Cannot use serial port: Access denied opening COM7. Close other tools occupying the COM port and retry.',
      logLines: []
    });
  });
});

function ack(command: number, data: number[] = []): FlashTransportReadResult {
  return {
    ok: true,
    frame: {
      command: command | 0x80,
      payload: Uint8Array.from([0x00, ...data])
    }
  };
}

function nack(command: number, status = 0x15): FlashTransportReadResult {
  return {
    ok: true,
    frame: {
      command: command | 0x80,
      payload: Uint8Array.from([status])
    }
  };
}

function extendedDeviceInfoBytes(
  options: { mtpBytes?: number; maxPayloadLength?: number } = {}
): number[] {
  const mtpBytes = options.mtpBytes ?? 2048;
  const maxPayloadLength = options.maxPayloadLength ?? 256;
  return [
    0x81,
    0x64,
    0x00,
    0x00,
    0x01,
    0x00,
    0x00,
    mtpBytes & 0xff,
    (mtpBytes >> 8) & 0xff,
    0x02,
    maxPayloadLength & 0xff,
    (maxPayloadLength >> 8) & 0xff
  ];
}

/** One MTP_WRITE ack per protocol data chunk. */
function mtpWriteAcks(image: Uint8Array | Buffer, chunkBytes = 256): FlashTransportReadResult[] {
  const reads: FlashTransportReadResult[] = [];
  for (let offset = 0; offset < image.length; offset += chunkBytes) {
    reads.push(ack(FLASH_COMMANDS.CMD_MTP_WRITE));
  }
  return reads;
}

/** One MTP_READ frame containing the matching bytes per verification chunk. */
function mtpReadAcks(image: Uint8Array | Buffer, chunkBytes = 128): FlashTransportReadResult[] {
  const reads: FlashTransportReadResult[] = [];
  for (let offset = 0; offset < image.length; offset += chunkBytes) {
    reads.push(ack(FLASH_COMMANDS.CMD_MTP_READ, [...image.slice(offset, offset + chunkBytes)]));
  }
  return reads;
}

function offlineWriteAcks(image: Uint8Array | Buffer): FlashTransportReadResult[] {
  return offlineWriteCommands(image).map(() => ack(FLASH_COMMANDS.CMD_OFFLINE_WRITE));
}

function offlineWriteCommands(image: Uint8Array | Buffer): number[] {
  const commands: number[] = [];
  for (let offset = 0; offset < image.length; offset += 256) {
    commands.push(FLASH_COMMANDS.CMD_OFFLINE_WRITE);
  }
  return commands;
}

function padTestMtpImage(image: Uint8Array | Buffer): Uint8Array {
  const source = Uint8Array.from(image);
  if (source.length === 0) return source;
  const evenLength = source.length + (source.length % 2);
  const paddedLength = Math.ceil(evenLength / 256) * 256;
  const padded = new Uint8Array(paddedLength);
  padded.fill(0xff);
  padded.set(source, 0);
  return padded;
}
