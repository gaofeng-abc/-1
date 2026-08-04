import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FLASH_COMMANDS,
  buildMtpReadPayload,
  buildSfrReadPayload,
  buildSramReadPayload,
  encodeFlashFrame
} from '../shared/flash-protocol';
import type { FlashTransport, FlashTransportReadResult } from '../shared/flash-service';
import { createProjectOnDisk, saveProjectToFile } from './project-service';
import {
  buildWriterTestImage,
  runProjectTestWindow
} from './device-test-service';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-test-window-'));
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

class MemoryTransport implements FlashTransport {
  readonly writes: Uint8Array[] = [];
  closeCount = 0;
  private readonly reads: FlashTransportReadResult[];

  constructor(reads: FlashTransportReadResult[]) {
    this.reads = [...reads];
  }

  async clearInput(): Promise<void> {}

  async write(data: Uint8Array): Promise<void> {
    this.writes.push(data);
  }

  async readFrame(): Promise<FlashTransportReadResult> {
    return this.reads.shift() ?? { ok: false, error: 'TIMEOUT' };
  }

  async close(): Promise<void> {
    this.closeCount += 1;
  }
}

describe('device test service', () => {
  it('reads MTP CODE, SRAM, and SFR windows with documented default ranges', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ReadWindows');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_MTP_READ, [0x10, 0x11, 0x12]),
      ack(FLASH_COMMANDS.CMD_SRAM_READ, [0x80, 0x81]),
      ack(FLASH_COMMANDS.CMD_SFR_READ, [0x01, 0x02])
    ]);

    const mtp = await runProjectTestWindow(created.projectPath, 'mtp-code', {
      createTransport: () => transport,
      byteLength: 3
    });
    const sram = await runProjectTestWindow(created.projectPath, 'sram', {
      createTransport: () => transport,
      byteLength: 2
    });
    const sfr = await runProjectTestWindow(created.projectPath, 'sfr', {
      createTransport: () => transport,
      byteLength: 2
    });

    expect(mtp).toMatchObject({
      ok: true,
      code: 'TEST_WINDOW_SNAPSHOT',
      execution: 'hardware',
      windowId: 'mtp-code',
      baseAddress: 0x0000,
      bytes: [0x10, 0x11, 0x12]
    });
    expect(sram).toMatchObject({
      ok: true,
      code: 'TEST_WINDOW_SNAPSHOT',
      execution: 'hardware',
      windowId: 'sram',
      baseAddress: 0x80,
      bytes: [0x80, 0x81]
    });
    expect(sfr).toMatchObject({
      ok: true,
      code: 'TEST_WINDOW_SNAPSHOT',
      execution: 'hardware',
      windowId: 'sfr',
      baseAddress: 0x00,
      bytes: [0x01, 0x02]
    });
    expect(transport.writes[0]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_MTP_READ, buildMtpReadPayload(0x0000, 3))
    );
    expect(transport.writes[1]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_SRAM_READ, buildSramReadPayload(0x80, 2))
    );
    expect(transport.writes[2]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_SFR_READ, buildSfrReadPayload(0x0000, 2))
    );
    expect(transport.closeCount).toBe(3);
  });

  it('builds Writer1 and Writer2 MTP test images from protocol rules', () => {
    expect([...buildWriterTestImage('writer1', 3, 2)]).toEqual([0x03, 0x00, 0x03, 0x00]);
    expect([...buildWriterTestImage('writer2', 1, 2)]).toEqual([0xff, 0xff, 0xff, 0xff]);
    expect([...buildWriterTestImage('writer2', 2, 2)]).toEqual([0x00, 0x00, 0x00, 0x00]);
  });

  it('builds software MTP CODE snapshots from the current project without a serial transport', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareMtp');

    const result = await runProjectTestWindow(created.projectPath, 'mtp-code', {
      simulator: 'software',
      byteLength: 3
    });

    expect(result).toMatchObject({
      ok: true,
      code: 'TEST_WINDOW_SIMULATED',
      execution: 'simulation',
      windowId: 'mtp-code',
      baseAddress: 0x0000,
      bytes: [0x6c, 0x72, 0x35]
    });
    expect(result.logLines).toContain('[sim] MTP CODE snapshot loaded from build output.');
  });

  it('returns zeroed software data windows for a minimal project', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareDataWindows');
    created.project.files = [{ path: 'src/main.asm', type: 'asm', role: 'main' }];
    await writeFile(
      join(tempRoot, 'src', 'main.asm'),
      `ORG 0x0000
       RET
       END`,
      'utf8'
    );
    await saveProjectToFile(created.projectPath, created.project);

    const sram = await runProjectTestWindow(created.projectPath, 'sram', {
      simulator: 'software',
      byteLength: 4
    });
    const sfr = await runProjectTestWindow(created.projectPath, 'sfr', {
      simulator: 'software',
      byteLength: 4
    });

    expect(sram).toMatchObject({
      ok: true,
      code: 'TEST_WINDOW_SIMULATED',
      execution: 'simulation',
      windowId: 'sram',
      baseAddress: 0x80,
      bytes: [0x00, 0x00, 0x00, 0x00]
    });
    expect(sfr).toMatchObject({
      ok: true,
      code: 'TEST_WINDOW_SIMULATED',
      execution: 'simulation',
      windowId: 'sfr',
      baseAddress: 0x00,
      bytes: [0x00, 0x00, 0x00, 0x00]
    });
  });

  it('executes the current build image for software SRAM and SFR snapshots', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareInstructionWindows');
    created.project.files = [{ path: 'src/main.asm', type: 'asm', role: 'main' }];
    await writeFile(
      join(tempRoot, 'src', 'main.asm'),
      `ORG 0x0000
       MOV A, #0x44
       MOV 0x80, A
       MOV A, #0x55
       MOV 0x10, A
       RET
       END`,
      'utf8'
    );
    await saveProjectToFile(created.projectPath, created.project);

    const sram = await runProjectTestWindow(created.projectPath, 'sram', {
      simulator: 'software',
      byteLength: 2
    });
    const sfr = await runProjectTestWindow(created.projectPath, 'sfr', {
      simulator: 'software',
      byteLength: 0x12
    });

    expect(sram).toMatchObject({
      ok: true,
      code: 'TEST_WINDOW_SIMULATED',
      execution: 'simulation',
      windowId: 'sram',
      baseAddress: 0x80,
      bytes: [0x44, 0x00]
    });
    expect(sfr.ok && sfr.bytes.slice(0x10, 0x12)).toEqual([0x55, 0x00]);
    expect(sfr.ok && sfr.logLines).toContain('[sim] Software simulator executed 5 instruction(s).');
  });

  it('generates software Writer test images without a serial transport', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareWriter');

    const result = await runProjectTestWindow(created.projectPath, 'writer2', {
      simulator: 'software',
      writerIteration: 2,
      wordCount: 2
    });

    expect(result).toMatchObject({
      ok: true,
      code: 'TEST_WRITER_SIMULATED',
      execution: 'simulation',
      windowId: 'writer2',
      baseAddress: 0,
      bytes: [0x00, 0x00, 0x00, 0x00]
    });
    expect(result.logLines).toContain('[sim] Writer2 software image generated.');
  });

  it('runs Writer test windows through the MTP programming flow and returns the tested image', async () => {
    const created = await createProjectOnDisk(tempRoot, 'WriterWindow');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
      ack(FLASH_COMMANDS.CMD_MTP_WRITE),
      ack(FLASH_COMMANDS.CMD_MTP_READ, [0xff, 0xff, 0xff, 0xff]),
      ack(FLASH_COMMANDS.CMD_TARGET_POWER_RESET)
    ]);

    const result = await runProjectTestWindow(created.projectPath, 'writer2', {
      createTransport: () => transport,
      writerIteration: 1,
      wordCount: 2
    });

    expect(result).toMatchObject({
      ok: true,
      code: 'TEST_WRITER_PROGRAMMED',
      windowId: 'writer2',
      baseAddress: 0,
      bytes: [0xff, 0xff, 0xff, 0xff]
    });
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
      FLASH_COMMANDS.CMD_MTP_WRITE,
      FLASH_COMMANDS.CMD_MTP_READ,
      FLASH_COMMANDS.CMD_TARGET_POWER_RESET
    ]);
    expect(transport.closeCount).toBe(1);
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
