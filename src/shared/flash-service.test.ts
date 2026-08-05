import { describe, expect, it } from 'vitest';
import {
  FLASH_COMMANDS,
  buildBreakpointSetPayload,
  buildMtpReadPayload,
  buildMtpWritePayload,
  buildOptionReadPayload,
  buildOptionWritePayload,
  buildOfflineVerifyPayload,
  buildOfflineWritePayload,
  buildSfrReadPayload,
  buildSfrWritePayload,
  buildSramReadPayload,
  buildSramWritePayload,
  encodeFlashFrame
} from './flash-protocol';
import {
  FlashService,
  getBusyRetryDelayMs,
  getDefaultCommandTimeoutMs,
  type FlashTransport,
  type FlashTransportReadResult
} from './flash-service';

class MemoryFlashTransport implements FlashTransport {
  readonly writes: Uint8Array[] = [];
  readonly clearCount: number[] = [];
  readonly readTimeouts: Array<number | undefined> = [];
  private readonly reads: FlashTransportReadResult[];

  constructor(reads: FlashTransportReadResult[]) {
    this.reads = [...reads];
  }

  async clearInput(): Promise<void> {
    this.clearCount.push(this.writes.length);
  }

  async write(data: Uint8Array): Promise<void> {
    this.writes.push(data);
  }

  async readFrame(timeoutMs?: number): Promise<FlashTransportReadResult> {
    this.readTimeouts.push(timeoutMs);
    const next = this.reads.shift();
    if (!next) return { ok: false, error: 'TIMEOUT' };
    return next;
  }
}

describe('FlashService', () => {
  it('queries device info through CMD_GET_DEVICE_INFO', async () => {
    const transport = new MemoryFlashTransport([
      {
        ok: true,
        frame: {
          command: FLASH_COMMANDS.CMD_GET_DEVICE_INFO | 0x80,
          payload: Uint8Array.from([0x00, 0x64, 0x81, 0x01])
        }
      }
    ]);
    const service = new FlashService(transport);

    const result = await service.getDeviceInfo();

    expect(result).toMatchObject({
      ok: true,
      status: 0,
      data: Uint8Array.from([0x64, 0x81, 0x01])
    });
    expect(transport.writes[0]).toEqual(encodeFlashFrame(FLASH_COMMANDS.CMD_GET_DEVICE_INFO));
  });

  it('sends a command, ignores unrelated frames, parses ACK, and records TX/RX logs', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: 0x82, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: 0x81, payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport);

    const result = await service.sendCommand(FLASH_COMMANDS.CMD_DEVICE_RESET);

    expect(result).toEqual({
      ok: true,
      status: 0x00,
      statusName: 'ACK_SUCCESS',
      data: new Uint8Array()
    });
    expect(transport.clearCount).toEqual([0]);
    expect(transport.writes.map(toHex)).toEqual(['AA0100002D31']);
    const log = service.getLog();
    expect(log).toHaveLength(3);
    expect(log[0]).toMatch(/^\[\d{2}:\d{2}:\d{2}\.\d{3}\] TX CMD_DEVICE_RESET cmd=0x01 len=0 payload=- crc=0x312D$/);
    expect(log[1]).toMatch(/^\[\d{2}:\d{2}:\d{2}\.\d{3}\] RX ignored cmd=0x82 expected=0x81$/);
    expect(log[2]).toMatch(
      /^\[\d{2}:\d{2}:\d{2}\.\d{3}\] RX RSP_DEVICE_RESET cmd=0x81 len=1 status=ACK_SUCCESS data=- crc=0xE17A elapsed=\d+ms$/
    );
  });

  it('reports protocol status errors without treating them as successful ACKs', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: 0x85, payload: Uint8Array.from([0x05]) } }
    ]);
    const service = new FlashService(transport);

    const result = await service.sendCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);

    expect(result).toEqual({
      ok: false,
      status: 0x05,
      statusName: 'ERR_ADDRESS_OUT_OF_RANGE',
      data: new Uint8Array()
    });
  });

  it('retries a command after a transport timeout and records the retry', async () => {
    const transport = new MemoryFlashTransport([
      { ok: false, error: 'TIMEOUT' },
      { ok: true, frame: { command: 0x85, payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport, { retryDelayMs: 0 });

    const result = await service.sendCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);

    expect(result).toMatchObject({ ok: true, status: 0x00 });
    expect(transport.clearCount).toEqual([0, 1]);
    expect(transport.writes).toHaveLength(2);
    expect(service.getLog()).toContain('retry 1/3 after TIMEOUT');
  });

  it('returns the final transport error after all configured retries are exhausted', async () => {
    const transport = new MemoryFlashTransport([
      { ok: false, error: 'CRC_MISMATCH' },
      { ok: false, error: 'CRC_MISMATCH' },
      { ok: false, error: 'CRC_MISMATCH' },
      { ok: false, error: 'CRC_MISMATCH' }
    ]);
    const service = new FlashService(transport, { retryDelayMs: 0 });

    const result = await service.sendCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);

    expect(result).toEqual({ ok: false, transportError: 'CRC_MISMATCH' });
    expect(transport.writes).toHaveLength(4);
    expect(service.getLog()).toContain('retry 3/3 after CRC_MISMATCH');
  });

  it('uses command-specific read timeouts for normal, enter programming, erase, and MTP read commands', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: 0x85, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: 0x83, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: 0xa0, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: 0xa1, payload: Uint8Array.from([0x00, 0x12]) } }
    ]);
    const service = new FlashService(transport, { retryDelayMs: 0 });

    await expect(service.sendCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET)).resolves.toMatchObject({ ok: true });
    await expect(
      service.sendCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE, Uint8Array.from([0x00]))
    ).resolves.toMatchObject({ ok: true });
    await expect(service.sendCommand(FLASH_COMMANDS.CMD_OFFLINE_ERASE)).resolves.toMatchObject({ ok: true });
    await expect(service.sendCommand(FLASH_COMMANDS.CMD_MTP_READ, buildMtpReadPayload(0, 1))).resolves.toMatchObject({
      ok: true
    });

    expect(transport.readTimeouts).toEqual([500, 500, 500, 500]);
  });

  it('retries busy acknowledgements without reporting them as final failures', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: 0x85, payload: Uint8Array.from([0x06]) } },
      { ok: true, frame: { command: 0x85, payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport, { retryDelayMs: 0 });

    const result = await service.sendCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);

    expect(result).toMatchObject({ ok: true, status: 0x00 });
    expect(transport.writes).toHaveLength(2);
    expect(service.getLog()).toContain('retry busy 1/50 after ERR_DEVICE_BUSY delay=0ms');
  });

  it('applies configured commandTimeoutMs and maxTransportRetries', async () => {
    const transport = new MemoryFlashTransport([
      { ok: false, error: 'TIMEOUT' },
      { ok: false, error: 'TIMEOUT' }
    ]);
    const service = new FlashService(transport, {
      commandTimeoutMs: 500,
      maxTransportRetries: 1,
      retryDelayMs: 0
    });

    const result = await service.sendCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);

    expect(result).toEqual({ ok: false, transportError: 'TIMEOUT' });
    expect(transport.writes).toHaveLength(2);
    expect(transport.readTimeouts).toEqual([500, 500]);
    expect(service.getLog()).toContain('retry 1/1 after TIMEOUT');
  });

  it('uses linear busy backoff and returns ERR_DEVICE_BUSY after maxBusyRetries', async () => {
    const delays: number[] = [];
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: 0x85, payload: Uint8Array.from([0x06]) } },
      { ok: true, frame: { command: 0x85, payload: Uint8Array.from([0x06]) } },
      { ok: true, frame: { command: 0x85, payload: Uint8Array.from([0x06]) } }
    ]);
    const service = new FlashService(transport, {
      maxBusyRetries: 2,
      retryDelayMs: 10,
      minCommandIntervalMs: 0,
      delayFn: async (ms) => {
        delays.push(ms);
      }
    });

    const result = await service.sendCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);

    expect(result).toMatchObject({ ok: false, statusName: 'ERR_DEVICE_BUSY' });
    expect(transport.writes).toHaveLength(3);
    expect(delays).toEqual([10, 20]);
    expect(service.getLog()).toContain('retry busy 1/2 after ERR_DEVICE_BUSY delay=10ms');
    expect(service.getLog()).toContain('retry busy 2/2 after ERR_DEVICE_BUSY delay=20ms');
  });

  it('invokes onLog for each TX/RX frame line', async () => {
    const live: string[] = [];
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: 0x85, payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport, {
      onLog: (line) => live.push(line)
    });

    await service.sendCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);

    expect(live.length).toBeGreaterThanOrEqual(2);
    expect(live.some((line) => /\bTX\b/.test(line))).toBe(true);
    expect(live.some((line) => /\bRX\b/.test(line))).toBe(true);
    expect(live).toEqual(service.getLog());
  });

  it('exposes the default command timeout matrix', () => {
    expect(getDefaultCommandTimeoutMs(FLASH_COMMANDS.CMD_DEVICE_RESET)).toBe(500);
    expect(getDefaultCommandTimeoutMs(FLASH_COMMANDS.CMD_ENTER_PROG_MODE)).toBe(500);
    expect(getDefaultCommandTimeoutMs(FLASH_COMMANDS.CMD_MTP_ERASE)).toBe(500);
    expect(getDefaultCommandTimeoutMs(FLASH_COMMANDS.CMD_MTP_READ)).toBe(500);
    expect(getDefaultCommandTimeoutMs(FLASH_COMMANDS.CMD_DEVICE_RESET, 500)).toBe(500);
    expect(getDefaultCommandTimeoutMs(FLASH_COMMANDS.CMD_ENTER_PROG_MODE, 2500)).toBe(2500);
    expect(getDefaultCommandTimeoutMs(FLASH_COMMANDS.CMD_MTP_ERASE, 5000)).toBe(5000);
    expect(getBusyRetryDelayMs(1, 10)).toBe(10);
    expect(getBusyRetryDelayMs(3, 10)).toBe(30);
    expect(getBusyRetryDelayMs(100, 10, 50)).toBe(50);
    expect(getBusyRetryDelayMs(1, 0)).toBe(0);
  });

  it('programs MTP in 256-byte chunks and verifies read-back in 128-byte chunks', async () => {
    const image = Uint8Array.from({ length: 300 }, (_, index) => index & 0xff);
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE), payload: Uint8Array.from([0x00]) } },
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_READ),
          payload: Uint8Array.from([0x00, ...image.slice(0, 128)])
        }
      },
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_READ),
          payload: Uint8Array.from([0x00, ...image.slice(128, 256)])
        }
      },
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_READ),
          payload: Uint8Array.from([0x00, ...image.slice(256)])
        }
      },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET), payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport);
    const progressPhases: string[] = [];

    const result = await service.programMtp(image, {
      onProgress: (progress) => {
        progressPhases.push(progress.phase);
      }
    });

    expect(result.ok).toBe(true);
    expect(progressPhases[0]).toBe('connecting');
    expect(progressPhases).toContain('programming');
    expect(progressPhases).toContain('verifying');
    expect(progressPhases.at(-1)).toBe('completed');
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
      FLASH_COMMANDS.CMD_MTP_WRITE,
      FLASH_COMMANDS.CMD_MTP_WRITE,
      FLASH_COMMANDS.CMD_MTP_READ,
      FLASH_COMMANDS.CMD_MTP_READ,
      FLASH_COMMANDS.CMD_MTP_READ,
      FLASH_COMMANDS.CMD_TARGET_POWER_RESET
    ]);
    expect(service.getLog()).toContain('progress 256/300 (85%)');
    expect(service.getLog()).toContain('progress 300/300 (100%)');
    expect(service.getLog()).toContain('MTP verify OK');
    expect(service.getLog().some((line) => line.includes('chunkBytes=256'))).toBe(true);
    expect(transport.writes[1]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_MTP_WRITE, buildMtpWritePayload(0x0000, image.slice(0, 256)))
    );
    expect(transport.writes[2]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_MTP_WRITE, buildMtpWritePayload(0x0080, image.slice(256)))
    );
  });

  it('cancels MTP after the current frame and does not send later chunks or verify', async () => {
    const image = Uint8Array.from({ length: 300 }, (_, index) => index & 0xff);
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE), payload: Uint8Array.from([0x00]) } }
    ]);
    const phases: string[] = [];
    const service = new FlashService(transport, { minCommandIntervalMs: 0 });

    const result = await service.programMtp(image, {
      onProgress: (progress) => phases.push(progress.phase),
      isCancelled: () => transport.writes.length >= 2
    });

    expect(result).toMatchObject({ ok: false, cancelled: true, failedAt: 'cancelled' });
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
      FLASH_COMMANDS.CMD_MTP_WRITE
    ]);
    expect(phases.at(-1)).toBe('cancelled');
    expect(service.getLog()).toContain('Result=CANCELLED');
  });

  it('treats a missing post-program target reset acknowledgement as a warning', async () => {
    const image = Uint8Array.from([0x10, 0x20]);
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE), payload: Uint8Array.from([0x00]) } },
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_READ),
          payload: Uint8Array.from([0x00, ...image])
        }
      },
      { ok: false, error: 'TIMEOUT' },
      { ok: false, error: 'TIMEOUT' }
    ]);
    const service = new FlashService(transport, { retryDelayMs: 0, maxTransportRetries: 1 });
    const progressPhases: string[] = [];

    const result = await service.programMtp(image, {
      onProgress: (progress) => progressPhases.push(progress.phase)
    });

    expect(result.ok).toBe(true);
    expect(progressPhases.at(-1)).toBe('completed');
    expect(service.getLog()).toContain('MTP verify OK');
    expect(
      service.getLog().some((line) =>
        line.includes('warning: TARGET_POWER_RESET did not acknowledge after programming')
      )
    ).toBe(true);
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
      FLASH_COMMANDS.CMD_MTP_WRITE,
      FLASH_COMMANDS.CMD_MTP_READ,
      FLASH_COMMANDS.CMD_TARGET_POWER_RESET,
      FLASH_COMMANDS.CMD_TARGET_POWER_RESET
    ]);
  });

  it('logs the committed byte range when an MTP chunk write fails', async () => {
    const image = Uint8Array.from({ length: 300 }, (_, index) => index & 0xff);
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE), payload: Uint8Array.from([0x00]) } },
      { ok: false, error: 'TIMEOUT' },
      { ok: false, error: 'TIMEOUT' },
      { ok: false, error: 'TIMEOUT' },
      { ok: false, error: 'TIMEOUT' }
    ]);
    const service = new FlashService(transport, { retryDelayMs: 0, maxTransportRetries: 3 });

    const result = await service.programMtp(image, { verifyAfterProgram: false, resetAfterProgram: false });

    expect(result).toMatchObject({ ok: false, failedAt: 'mtp-write-128' });
    expect(
      service.getLog().some((line) =>
        line.includes('MTP write failed at word=0x0080') && line.includes('writtenRange=0x0000..0x00FF')
      )
    ).toBe(true);
  });

  it('reports MTP verify mismatches with address expected and actual values', async () => {
    const image = Uint8Array.from([0x10, 0x20]);
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE), payload: Uint8Array.from([0x00]) } },
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_READ),
          payload: Uint8Array.from([0x00, 0x10, 0xff])
        }
      }
    ]);
    const service = new FlashService(transport);

    const result = await service.programMtp(image);

    expect(result).toEqual({
      ok: false,
      failedAt: 'mtp-verify-1',
      verifyMismatch: { address: 1, expected: 0x20, actual: 0xff }
    });
    expect(service.getLog().some((line) => line.includes('verify mismatch address=0x0001'))).toBe(true);
  });

  it('programs MTP, switches to OPTION mode, writes OPTION bytes, and resets the target', async () => {
    const image = Uint8Array.from([0x00, 0x00]);
    const optionBytes = Uint8Array.from([0xaa, 0x55]);
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE), payload: Uint8Array.from([0x00]) } },
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_READ),
          payload: Uint8Array.from([0x00, ...image])
        }
      },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_OPTION_WRITE), payload: Uint8Array.from([0x00]) } },
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_OPTION_READ),
          payload: Uint8Array.from([0x00, ...optionBytes])
        }
      },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET), payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport);

    const result = await service.programMtp(image, {
      optionStartAddress: 2,
      optionBytes
    });

    expect(result.ok).toBe(true);
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
      FLASH_COMMANDS.CMD_MTP_WRITE,
      FLASH_COMMANDS.CMD_MTP_READ,
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
      FLASH_COMMANDS.CMD_OPTION_WRITE,
      FLASH_COMMANDS.CMD_OPTION_READ,
      FLASH_COMMANDS.CMD_TARGET_POWER_RESET
    ]);
    expect(service.getLog()).toContain('OPTION verify OK');
    expect(service.getLog()).toContain('reset: after-program (TARGET_POWER_RESET)');
    expect(transport.writes[3]).toEqual(encodeFlashFrame(FLASH_COMMANDS.CMD_ENTER_PROG_MODE, Uint8Array.from([0x01])));
    expect(transport.writes[4]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_OPTION_WRITE, buildOptionWritePayload(0x0002, optionBytes))
    );
  });

  it('optionally power-resets before MTP programming', async () => {
    const image = Uint8Array.from([0x10, 0x20]);
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE), payload: Uint8Array.from([0x00]) } },
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_READ),
          payload: Uint8Array.from([0x00, ...image])
        }
      },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET), payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport);

    const result = await service.programMtp(image, { resetBeforeProgram: true });

    expect(result.ok).toBe(true);
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_TARGET_POWER_RESET,
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
      FLASH_COMMANDS.CMD_MTP_WRITE,
      FLASH_COMMANDS.CMD_MTP_READ,
      FLASH_COMMANDS.CMD_TARGET_POWER_RESET
    ]);
    expect(service.getLog()).toContain('reset: before-program (TARGET_POWER_RESET)');
    expect(service.getLog()).toContain('reset: after-program (TARGET_POWER_RESET)');
  });

  it('optionally device-resets before MTP programming', async () => {
    const image = Uint8Array.from([0x10, 0x20]);
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_DEVICE_RESET), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE), payload: Uint8Array.from([0x00]) } },
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_READ),
          payload: Uint8Array.from([0x00, ...image])
        }
      },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET), payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport);

    const result = await service.programMtp(image, { deviceResetBeforeProgram: true });

    expect(result.ok).toBe(true);
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEVICE_RESET,
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
      FLASH_COMMANDS.CMD_MTP_WRITE,
      FLASH_COMMANDS.CMD_MTP_READ,
      FLASH_COMMANDS.CMD_TARGET_POWER_RESET
    ]);
    expect(service.getLog()).toContain('reset: before-program (DEVICE_RESET)');
    expect(service.getLog()).toContain('reset: after-program (TARGET_POWER_RESET)');
  });

  it('reads OPTION bytes through CMD_OPTION_READ after the caller prepared the session', async () => {
    const transport = new MemoryFlashTransport([
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_OPTION_READ),
          payload: Uint8Array.from([0x00, 0x12, 0x34])
        }
      }
    ]);
    const service = new FlashService(transport);

    const result = await service.readOption(0x0001, 2);

    expect(result).toEqual({
      ok: true,
      status: 0x00,
      statusName: 'ACK_SUCCESS',
      data: Uint8Array.from([0x12, 0x34])
    });
    expect(transport.writes[0]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_OPTION_READ, buildOptionReadPayload(0x0001, 2))
    );
  });

  it('enters OPTION programming mode before writing OPTION bytes', async () => {
    const transport = new MemoryFlashTransport([
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_ENTER_PROG_MODE),
          payload: Uint8Array.from([0x00])
        }
      },
      {
        ok: true,
        frame: {
          command: getResponseCommand(FLASH_COMMANDS.CMD_OPTION_WRITE),
          payload: Uint8Array.from([0x00])
        }
      }
    ]);
    const service = new FlashService(transport);

    const result = await service.writeOption(0x0002, Uint8Array.from([0xaa, 0x55]));

    expect(result.ok).toBe(true);
    expect(transport.writes[0]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_ENTER_PROG_MODE, Uint8Array.from([0x01]))
    );
    expect(transport.writes[1]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_OPTION_WRITE, buildOptionWritePayload(0x0002, Uint8Array.from([0xaa, 0x55])))
    );
  });

  it('enters hardware debug mode and reads the initial SFR/SRAM snapshot', async () => {
    const sfr = Uint8Array.from({ length: 128 }, (_value, index) => index);
    const sram = Uint8Array.from({ length: 128 }, (_value, index) => 0x80 + index);
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEBUG_ENTER, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEBUG_READ_STATE, payload: Uint8Array.from([0x00, ...sfr, ...sram]) } }
    ]);
    const service = new FlashService(transport);

    const result = await service.enterHardwareDebug();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...result.sfr.slice(0, 3)]).toEqual([0, 1, 2]);
    expect([...result.sram.slice(0, 3)]).toEqual([0x80, 0x81, 0x82]);
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEBUG_ENTER,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE
    ]);
  });

  it('sets, runs, stops, and clears the single hardware breakpoint using protocol commands', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_BREAKPOINT_SET, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_ICE_RUN, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEBUG_STOP, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEBUG_READ_STATE, payload: Uint8Array.from({ length: 257 }, (_value, index) => index === 0 ? 0 : index & 0xff) } },
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR_ALL, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEBUG_EXIT, payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport);

    await expect(service.setHardwareBreakpoint(0x1234)).resolves.toMatchObject({ ok: true });
    await expect(service.runHardwareDebug()).resolves.toMatchObject({ ok: true });
    await expect(service.stopHardwareDebug()).resolves.toMatchObject({ ok: true });
    await expect(service.clearHardwareBreakpoint()).resolves.toMatchObject({ ok: true });
    await expect(service.clearAllHardwareBreakpoints()).resolves.toMatchObject({ ok: true });
    await expect(service.exitHardwareDebug()).resolves.toMatchObject({ ok: true });

    expect(transport.writes[0]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_BREAKPOINT_SET, buildBreakpointSetPayload(0x1234))
    );
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_BREAKPOINT_SET,
      FLASH_COMMANDS.CMD_ICE_RUN,
      FLASH_COMMANDS.CMD_DEBUG_STOP,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR,
      FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR_ALL,
      FLASH_COMMANDS.CMD_DEBUG_EXIT
    ]);
  });

  it('steps one hardware instruction and reads the refreshed debug state', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_ICE_STEP, payload: Uint8Array.from([0x00]) } },
      {
        ok: true,
        frame: {
          command: FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
          payload: Uint8Array.from({ length: 257 }, (_value, index) => index === 0 ? 0 : index & 0xff)
        }
      }
    ]);
    const service = new FlashService(transport);

    const result = await service.stepHardwareDebug();

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...result.sfr.slice(0, 3)]).toEqual([1, 2, 3]);
    expect([...result.sram.slice(0, 3)]).toEqual([129, 130, 131]);
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_ICE_STEP,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE
    ]);
  });

  it('polls unsolicited 0x89 breakpoint stop frames without sending a request', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEVICE_RESET, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEBUG_BREAKPOINT_STOP, payload: Uint8Array.from([0x00, 0x34, 0x12]) } }
    ]);
    const service = new FlashService(transport);

    const result = await service.pollBreakpointStopReport();

    expect(result).toEqual({
      ok: true,
      status: 0,
      address: 0x1234
    });
    expect(transport.clearCount).toEqual([]);
    expect(transport.writes).toHaveLength(0);
  });

  it('treats a short poll timeout as a running session without sending a request', async () => {
    const transport = new MemoryFlashTransport([{ ok: false, error: 'TIMEOUT' }]);
    const service = new FlashService(transport);

    const result = await service.pollBreakpointStopReport(17);

    expect(result).toEqual({ ok: true, pending: true });
    expect(transport.readTimeouts).toEqual([17]);
    expect(transport.writes).toHaveLength(0);
  });

  it('reads MTP CODE, SRAM, and SFR snapshots with address/length payloads', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_MTP_READ), payload: Uint8Array.from([0x00, 0x10, 0x11]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_SRAM_READ), payload: Uint8Array.from([0x00, 0x80, 0x81]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_SFR_READ), payload: Uint8Array.from([0x00, 0x01, 0x02]) } }
    ]);
    const service = new FlashService(transport);

    await expect(service.readMtpCode(0x0000, 2)).resolves.toMatchObject({
      ok: true,
      data: Uint8Array.from([0x10, 0x11])
    });
    await expect(service.readSram(0x0080, 2)).resolves.toMatchObject({
      ok: true,
      data: Uint8Array.from([0x80, 0x81])
    });
    await expect(service.readSfr(0x0000, 2)).resolves.toMatchObject({
      ok: true,
      data: Uint8Array.from([0x01, 0x02])
    });

    expect(transport.writes[0]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_MTP_READ, buildMtpReadPayload(0x0000, 2))
    );
    expect(transport.writes[1]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_SRAM_READ, buildSramReadPayload(0x0080, 2))
    );
    expect(transport.writes[2]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_SFR_READ, buildSfrReadPayload(0x0000, 2))
    );
  });

  it('writes SRAM and SFR bytes with address/data payloads', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_SRAM_WRITE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_SFR_WRITE), payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport);

    await expect(service.writeSram(0x0080, Uint8Array.from([0x12, 0x34]))).resolves.toMatchObject({ ok: true });
    await expect(service.writeSfr(0x0010, Uint8Array.from([0xaa]))).resolves.toMatchObject({ ok: true });

    expect(transport.writes[0]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_SRAM_WRITE, buildSramWritePayload(0x0080, Uint8Array.from([0x12, 0x34])))
    );
    expect(transport.writes[1]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_SFR_WRITE, buildSfrWritePayload(0x0010, Uint8Array.from([0xaa])))
    );
  });

  it('programs offline code by erase, chunked write, and CRC verify', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_OFFLINE_ERASE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_OFFLINE_WRITE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_OFFLINE_WRITE), payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_OFFLINE_VERIFY), payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport);
    const image = Uint8Array.from({ length: 300 }, (_value, index) => index & 0xff);

    const result = await service.programOffline(image);

    expect(result.ok).toBe(true);
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_OFFLINE_ERASE,
      FLASH_COMMANDS.CMD_OFFLINE_WRITE,
      FLASH_COMMANDS.CMD_OFFLINE_WRITE,
      FLASH_COMMANDS.CMD_OFFLINE_VERIFY
    ]);
    expect(transport.writes[1]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_OFFLINE_WRITE, buildOfflineWritePayload(0x0000, image.slice(0, 256)))
    );
    expect(transport.writes[2]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_OFFLINE_WRITE, buildOfflineWritePayload(0x0080, image.slice(256)))
    );
    expect(transport.writes[3]).toEqual(
      encodeFlashFrame(FLASH_COMMANDS.CMD_OFFLINE_VERIFY, buildOfflineVerifyPayload(image))
    );
  });

  it('cancels offline programming before the first data write', async () => {
    const transport = new MemoryFlashTransport([
      { ok: true, frame: { command: getResponseCommand(FLASH_COMMANDS.CMD_OFFLINE_ERASE), payload: Uint8Array.from([0x00]) } }
    ]);
    const service = new FlashService(transport, { minCommandIntervalMs: 0 });
    const result = await service.programOffline(Uint8Array.from({ length: 300 }, (_, index) => index & 0xff), {
      isCancelled: () => transport.writes.length >= 1
    });

    expect(result).toMatchObject({ ok: false, cancelled: true, failedAt: 'cancelled' });
    expect(transport.writes.map((frame) => frame[1])).toEqual([FLASH_COMMANDS.CMD_OFFLINE_ERASE]);
  });
});

function getResponseCommand(command: number): number {
  return command | 0x80;
}

function toHex(value: Uint8Array): string {
  return [...value].map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join('');
}
