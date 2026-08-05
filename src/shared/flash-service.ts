import {
  FLASH_COMMANDS,
  FLASH_PROTOCOL,
  buildBreakpointClearPayload,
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
  encodeFlashFrame,
  formatFlashFrameLog,
  formatFlashLogTimestamp,
  getFlashResponseCommand,
  parseAckPayload,
  type FlashAckPayload,
  type FlashBytes,
  type FlashFrame
} from './flash-protocol';
import {
  parseBreakpointStopPayload,
  parseDebugReadStatePayload,
  type BreakpointStopPayload,
  type DebugReadState
} from './debug-state';

export type FlashTransportReadResult =
  | { ok: true; frame: FlashFrame }
  | { ok: false; error: FlashTransportError };

export interface FlashTransport {
  clearInput(): Promise<void>;
  write(data: FlashBytes): Promise<void>;
  readFrame(timeoutMs?: number): Promise<FlashTransportReadResult>;
  close?(): Promise<void>;
}

export type FlashCommandResult =
  | ({ ok: true } & FlashAckPayload)
  | ({ ok: false } & FlashAckPayload)
  | { ok: false; transportError: FlashTransportError };

export type FlashTransportError =
  | 'TIMEOUT'
  | 'CRC_MISMATCH'
  | 'FRAME_HEADER_NOT_FOUND'
  | 'PAYLOAD_TOO_LARGE'
  | 'SERIAL_ERROR';

export class FlashOperationCancelledError extends Error {
  constructor() {
    super('Flash operation cancelled.');
    this.name = 'FlashOperationCancelledError';
  }
}

export interface ProgramMtpResult {
  ok: boolean;
  failedAt?: string;
  cancelled?: boolean;
  /** Present when read-back verification fails. */
  verifyMismatch?: {
    address: number;
    expected: number;
    actual: number;
  };
}

export interface ProgramMtpOptions {
  optionStartAddress?: number;
  optionBytes?: FlashBytes;
  /** Maximum payload length advertised by GET_DEVICE_INFO. */
  maxPayloadLength?: number;
  /** When false, skip MTP read-back verification after programming. Default true. */
  verifyAfterProgram?: boolean;
  /** Optional TARGET_POWER_RESET before entering programming mode. Default false. */
  resetBeforeProgram?: boolean;
  /** Optional DEVICE_RESET before entering programming mode. Default false. */
  deviceResetBeforeProgram?: boolean;
  /** TARGET_POWER_RESET after programming (and optional OPTION write). Default true. */
  resetAfterProgram?: boolean;
  /** Live progress for UI (modal / panel). */
  onProgress?: (progress: FlashProgramProgress) => void;
  /** Set by the main process when the user cancels the active operation. */
  isCancelled?: () => boolean;
}

export interface FlashProgramProgress {
  phase: 'connecting' | 'programming' | 'verifying' | 'option' | 'resetting' | 'completed' | 'failed' | 'cancelled'
    | 'offline-erase' | 'offline-write' | 'offline-verify';
  written: number;
  total: number;
  percent: number;
}

export interface FlashServiceOptions {
  maxTransportRetries?: number;
  maxBusyRetries?: number;
  retryDelayMs?: number;
  /** Cap for busy linear backoff delays (ms). */
  maxBusyRetryDelayMs?: number;
  /** Base timeout for ordinary commands (ms). Long ops still use higher floors. */
  commandTimeoutMs?: number;
  /** Minimum interval between transmitted commands/retries. Default 32ms. */
  minCommandIntervalMs?: number;
  /** Optional live log sink (also kept in getLog()). */
  onLog?: (line: string) => void;
  /** Injectable delay for tests (defaults to setTimeout). */
  delayFn?: (ms: number) => Promise<void>;
}

export type HardwareDebugStateResult =
  | DebugReadState
  | {
      ok: false;
      failedAt: 'debug-enter' | 'debug-step' | 'debug-stop' | 'debug-read-state' | 'debug-state-parse';
      message: string;
    };

export type BreakpointStopPollResult =
  | BreakpointStopPayload
  | { ok: true; pending: true }
  | {
      ok: false;
      transportError?: FlashTransportError;
      message: string;
    };

export class FlashService {
  private readonly logLines: string[] = [];
  private activeProgrammingMode: 'mtp' | 'option' | null = null;
  private lastCommandSentAt = 0;
  private activeCancellationCheck: (() => boolean) | null = null;

  constructor(
    private readonly transport: FlashTransport,
    private readonly options: FlashServiceOptions = {}
  ) {}

  getLog(): string[] {
    return [...this.logLines];
  }

  private appendLog(line: string): void {
    this.logLines.push(line);
    this.options.onLog?.(line);
  }

  private async wait(ms: number): Promise<void> {
    if (this.options.delayFn) {
      await this.options.delayFn(ms);
      return;
    }
    await delay(ms);
  }

  private getCommandTimeoutMs(command: number): number {
    return getDefaultCommandTimeoutMs(command, this.options.commandTimeoutMs ?? 300);
  }

  private throwIfCancelled(): void {
    if (this.activeCancellationCheck?.()) {
      throw new FlashOperationCancelledError();
    }
  }

  async sendCommand(command: number, payload: FlashBytes = new Uint8Array()): Promise<FlashCommandResult> {
    const expectedCommand = getFlashResponseCommand(command);
    const maxTransportRetries = this.options.maxTransportRetries ?? 3;
    const maxBusyRetries = this.options.maxBusyRetries ?? 50;
    const retryDelayMs = this.options.retryDelayMs ?? 10;
    const maxBusyRetryDelayMs = this.options.maxBusyRetryDelayMs ?? 500;
    let transportRetries = 0;
    let busyRetries = 0;

    while (true) {
      this.throwIfCancelled();
      await this.transport.clearInput();
      const frame = encodeFlashFrame(command, payload);
      const minCommandIntervalMs =
        this.options.minCommandIntervalMs ?? FLASH_PROTOCOL.MIN_COMMAND_INTERVAL_MS;
      const remainingIntervalMs =
        this.lastCommandSentAt === 0
          ? 0
          : minCommandIntervalMs - (Date.now() - this.lastCommandSentAt);
      if (remainingIntervalMs > 0) {
        await this.wait(remainingIntervalMs);
      }
      const startedAt = Date.now();
      await this.transport.write(frame);
      this.lastCommandSentAt = startedAt;
      this.appendLog(formatFlashFrameLog('TX', command, payload, undefined, { at: new Date(startedAt) }));

      while (true) {
        this.throwIfCancelled();
        const received = await this.transport.readFrame(this.getCommandTimeoutMs(command));
        this.throwIfCancelled();
        if (!received.ok) {
          this.appendLog(
            `${formatFlashLogTimestamp(new Date())} RX error ${received.error} elapsed=${Date.now() - startedAt}ms`
          );
          if (transportRetries < maxTransportRetries) {
            transportRetries += 1;
            this.appendLog(`retry ${transportRetries}/${maxTransportRetries} after ${received.error}`);
            await this.wait(retryDelayMs);
            break;
          }
          return { ok: false, transportError: received.error };
        }

        if (received.frame.command !== expectedCommand) {
          this.appendLog(
            `${formatFlashLogTimestamp(new Date())} RX ignored cmd=${formatByte(received.frame.command)} expected=${formatByte(expectedCommand)}`
          );
          continue;
        }

        this.appendLog(
          formatFlashFrameLog('RX', received.frame.command, received.frame.payload, command, {
            at: new Date(),
            elapsedMs: Date.now() - startedAt
          })
        );
        const ack = parseAckPayload(received.frame.payload);
        if (ack.status === 0) {
          return { ok: true, ...ack };
        }
        if (ack.statusName === 'ERR_DEVICE_BUSY' && busyRetries < maxBusyRetries) {
          busyRetries += 1;
          const busyDelayMs = getBusyRetryDelayMs(busyRetries, retryDelayMs, maxBusyRetryDelayMs);
          this.appendLog(
            `retry busy ${busyRetries}/${maxBusyRetries} after ERR_DEVICE_BUSY delay=${busyDelayMs}ms`
          );
          await this.wait(busyDelayMs);
          break;
        }
        return { ok: false, ...ack };
      }
    }
  }

  async getDeviceInfo(): Promise<FlashCommandResult> {
    return this.sendCommand(FLASH_COMMANDS.CMD_GET_DEVICE_INFO);
  }

  async programMtp(image: FlashBytes, options: ProgramMtpOptions = {}): Promise<ProgramMtpResult> {
    const previousCancellationCheck = this.activeCancellationCheck;
    this.activeCancellationCheck = options.isCancelled ?? null;
    try {
      return await this.programMtpInternal(image, options);
    } catch (error) {
      if (!(error instanceof FlashOperationCancelledError)) throw error;
      this.appendLog('Result=CANCELLED');
      options.onProgress?.({ phase: 'cancelled', written: 0, total: image.length, percent: 0 });
      return { ok: false, cancelled: true, failedAt: 'cancelled' };
    } finally {
      this.activeCancellationCheck = previousCancellationCheck;
    }
  }

  private async programMtpInternal(image: FlashBytes, options: ProgramMtpOptions = {}): Promise<ProgramMtpResult> {
    const startedAt = Date.now();
    const report = (
      phase: FlashProgramProgress['phase'],
      written: number,
      total: number
    ): void => {
      const percent = total === 0 ? (phase === 'completed' ? 100 : 0) : Math.floor((written * 100) / total);
      options.onProgress?.({ phase, written, total, percent });
    };
    const fail = (failedAt: string, extra?: ProgramMtpResult): ProgramMtpResult => {
      this.appendLog(`Result=FAIL elapsed=${Date.now() - startedAt}ms failedAt=${failedAt}`);
      report('failed', 0, image.length);
      return extra ?? { ok: false, failedAt };
    };

    report('connecting', 0, image.length);
    this.throwIfCancelled();

    if (options.deviceResetBeforeProgram) {
      this.appendLog('reset: before-program (DEVICE_RESET)');
      report('resetting', 0, image.length);
      const deviceReset = await this.sendCommand(FLASH_COMMANDS.CMD_DEVICE_RESET);
      if (!deviceReset.ok) return fail('device-reset-before-program');
      this.activeProgrammingMode = null;
    }

    if (options.resetBeforeProgram) {
      this.appendLog('reset: before-program (TARGET_POWER_RESET)');
      report('resetting', 0, image.length);
      const preReset = await this.sendCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);
      if (!preReset.ok) return fail('reset-before-program');
      this.activeProgrammingMode = null;
    }

    const enter = await this.enterProgrammingMode('mtp');
    if (!enter.ok) return fail('enter-mtp-mode');

    const totalBytes = image.length;
    const chunkBytes = getMtpDataChunkBytes(options.maxPayloadLength);
    this.appendLog(`MTP program start bytes=${totalBytes} chunkBytes=${chunkBytes}`);
    report('programming', 0, totalBytes);

    for (let offset = 0; offset < image.length; offset += chunkBytes) {
      this.throwIfCancelled();
      const chunk: FlashBytes = Uint8Array.from(image.slice(offset, offset + chunkBytes));
      const wordAddress = offset / 2;
      const result = await this.sendCommand(
        FLASH_COMMANDS.CMD_MTP_WRITE,
        buildMtpWritePayload(wordAddress, chunk)
      );
      if (!result.ok) {
        const writtenEnd = Math.max(0, offset - 1);
        this.appendLog(
          `MTP write failed at word=0x${wordAddress.toString(16).toUpperCase().padStart(4, '0')}`
          + ` chunkBytes=${chunk.length}`
          + ` writtenRange=0x0000..0x${writtenEnd.toString(16).toUpperCase().padStart(4, '0')}`
          + ` (${offset} byte(s) committed before failure)`
        );
        return fail(`mtp-write-${wordAddress}`);
      }

      const written = Math.min(offset + chunk.length, totalBytes);
      const percent = totalBytes === 0 ? 100 : Math.floor((written * 100) / totalBytes);
      this.appendLog(`progress ${written}/${totalBytes} (${percent}%)`);
      report('programming', written, totalBytes);
    }

    if (options.verifyAfterProgram !== false && totalBytes > 0) {
      this.throwIfCancelled();
      report('verifying', totalBytes, totalBytes);
      const verify = await this.verifyMtpImage(
        image,
        Math.min(chunkBytes, FLASH_PROTOCOL.MTP_VERIFY_CHUNK_BYTES)
      );
      if (!verify.ok) {
        return fail(verify.failedAt ?? 'mtp-verify', verify);
      }
      this.appendLog('MTP verify OK');
    }

    if (options.optionBytes && options.optionBytes.length > 0) {
      this.throwIfCancelled();
      report('option', totalBytes, totalBytes);
      const enterOption = await this.enterProgrammingMode('option');
      if (!enterOption.ok) return fail('enter-option-mode');

      const optionStart = options.optionStartAddress ?? 0;
      const optionWrite = await this.sendCommand(
        FLASH_COMMANDS.CMD_OPTION_WRITE,
        buildOptionWritePayload(optionStart, options.optionBytes)
      );
      if (!optionWrite.ok) return fail('option-write');

      const optionVerify = await this.readOption(optionStart, options.optionBytes.length);
      if (!optionVerify.ok) return fail('option-verify-read');
      const actual = optionVerify.data ?? new Uint8Array();
      for (let index = 0; index < options.optionBytes.length; index += 1) {
        this.throwIfCancelled();
        const expectedByte = options.optionBytes[index] ?? 0;
        const actualByte = actual[index] ?? 0;
        if (expectedByte === actualByte) continue;
        const address = optionStart + index;
        this.appendLog(
          `OPTION verify mismatch address=0x${address.toString(16).toUpperCase().padStart(2, '0')}`
          + ` expected=0x${expectedByte.toString(16).toUpperCase().padStart(2, '0')}`
          + ` actual=0x${actualByte.toString(16).toUpperCase().padStart(2, '0')}`
        );
        return fail(`option-verify-${address}`, {
          ok: false,
          failedAt: `option-verify-${address}`,
          verifyMismatch: { address, expected: expectedByte, actual: actualByte }
        });
      }
      this.appendLog('OPTION verify OK');
    }

    if (options.resetAfterProgram !== false) {
      this.throwIfCancelled();
      this.appendLog('reset: after-program (TARGET_POWER_RESET)');
      report('resetting', totalBytes, totalBytes);
      const reset = await this.sendCommand(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);
      if (!reset.ok) {
        this.appendLog(
          'warning: TARGET_POWER_RESET did not acknowledge after programming; '
          + 'MTP data was already written and verified.'
        );
      }
      this.activeProgrammingMode = null;
    }

    this.appendLog(formatFlashThroughputSummary(totalBytes, Date.now() - startedAt));
    this.appendLog(`Result=OK elapsed=${Date.now() - startedAt}ms`);
    report('completed', totalBytes, totalBytes);
    return { ok: true };
  }

  async verifyMtpImage(
    image: FlashBytes,
    chunkBytes: number = FLASH_PROTOCOL.MTP_CHUNK_BYTES
  ): Promise<ProgramMtpResult> {
    for (let offset = 0; offset < image.length; offset += chunkBytes) {
      const expected = image.slice(offset, offset + chunkBytes);
      const wordAddress = offset / 2;
      const read = await this.sendCommand(
        FLASH_COMMANDS.CMD_MTP_READ,
        buildMtpReadPayload(wordAddress, expected.length)
      );
      if (!read.ok) {
        return { ok: false, failedAt: `mtp-verify-read-${wordAddress}` };
      }

      const actual = read.data ?? new Uint8Array();
      for (let index = 0; index < expected.length; index += 1) {
        const expectedByte = expected[index] ?? 0;
        const actualByte = actual[index] ?? 0;
        if (expectedByte === actualByte) continue;
        const address = offset + index;
        this.appendLog(
          `verify mismatch address=0x${address.toString(16).toUpperCase().padStart(4, '0')}`
          + ` expected=0x${expectedByte.toString(16).toUpperCase().padStart(2, '0')}`
          + ` actual=0x${actualByte.toString(16).toUpperCase().padStart(2, '0')}`
        );
        return {
          ok: false,
          failedAt: `mtp-verify-${address}`,
          verifyMismatch: {
            address,
            expected: expectedByte,
            actual: actualByte
          }
        };
      }
    }

    return { ok: true };
  }

  async programOffline(image: FlashBytes, options: Pick<ProgramMtpOptions, 'onProgress' | 'isCancelled'> = {}): Promise<ProgramMtpResult> {
    const previousCancellationCheck = this.activeCancellationCheck;
    this.activeCancellationCheck = options.isCancelled ?? null;
    try {
      return await this.programOfflineInternal(image, options);
    } catch (error) {
      if (!(error instanceof FlashOperationCancelledError)) throw error;
      this.appendLog('Result=CANCELLED');
      options.onProgress?.({ phase: 'cancelled', written: 0, total: image.length, percent: 0 });
      return { ok: false, cancelled: true, failedAt: 'cancelled' };
    } finally {
      this.activeCancellationCheck = previousCancellationCheck;
    }
  }

  private async programOfflineInternal(
    image: FlashBytes,
    options: Pick<ProgramMtpOptions, 'onProgress' | 'isCancelled'> = {}
  ): Promise<ProgramMtpResult> {
    const startedAt = Date.now();
    const totalBytes = image.length;
    const report = (
      phase: FlashProgramProgress['phase'],
      written: number,
      total: number
    ): void => {
      const percent = total === 0 ? (phase === 'completed' ? 100 : 0) : Math.floor((written * 100) / total);
      options.onProgress?.({ phase, written, total, percent });
    };
    const fail = (failedAt: string): ProgramMtpResult => {
      this.appendLog(`Result=FAIL elapsed=${Date.now() - startedAt}ms failedAt=${failedAt}`);
      report('failed', 0, totalBytes);
      return { ok: false, failedAt };
    };

    report('offline-erase', 0, totalBytes);
    this.throwIfCancelled();
    const erase = await this.sendCommand(FLASH_COMMANDS.CMD_OFFLINE_ERASE);
    if (!erase.ok) return fail('offline-erase');

    const chunkBytes = FLASH_PROTOCOL.MTP_CHUNK_BYTES;
    report('offline-write', 0, totalBytes);
    for (let offset = 0; offset < image.length; offset += chunkBytes) {
      this.throwIfCancelled();
      const chunk: FlashBytes = Uint8Array.from(image.slice(offset, offset + chunkBytes));
      const wordAddress = offset / 2;
      const result = await this.sendCommand(
        FLASH_COMMANDS.CMD_OFFLINE_WRITE,
        buildOfflineWritePayload(wordAddress, chunk)
      );
      if (!result.ok) return fail(`offline-write-${wordAddress}`);
      const written = Math.min(offset + chunk.length, totalBytes);
      report('offline-write', written, totalBytes);
    }

    report('offline-verify', totalBytes, totalBytes);
    this.throwIfCancelled();
    const verify = await this.sendCommand(
      FLASH_COMMANDS.CMD_OFFLINE_VERIFY,
      buildOfflineVerifyPayload(image)
    );
    if (!verify.ok) return fail('offline-verify');

    this.appendLog(formatFlashThroughputSummary(totalBytes, Date.now() - startedAt));
    this.appendLog(`Result=OK elapsed=${Date.now() - startedAt}ms`);
    report('completed', totalBytes, totalBytes);
    return { ok: true };
  }

  async readOption(address: number, byteLength: number): Promise<FlashCommandResult> {
    return this.sendCommand(
      FLASH_COMMANDS.CMD_OPTION_READ,
      buildOptionReadPayload(address, byteLength)
    );
  }

  async writeOption(address: number, data: FlashBytes): Promise<FlashCommandResult> {
    const enter = await this.enterProgrammingMode('option');
    if (!enter.ok) return enter;

    return this.sendCommand(
      FLASH_COMMANDS.CMD_OPTION_WRITE,
      buildOptionWritePayload(address, data)
    );
  }

  async readMtpCode(wordAddress: number, byteLength: number): Promise<FlashCommandResult> {
    return this.sendCommand(
      FLASH_COMMANDS.CMD_MTP_READ,
      buildMtpReadPayload(wordAddress, byteLength)
    );
  }

  async readSram(address: number, byteLength: number): Promise<FlashCommandResult> {
    return this.sendCommand(
      FLASH_COMMANDS.CMD_SRAM_READ,
      buildSramReadPayload(address, byteLength)
    );
  }

  async writeSram(address: number, data: FlashBytes): Promise<FlashCommandResult> {
    return this.sendCommand(
      FLASH_COMMANDS.CMD_SRAM_WRITE,
      buildSramWritePayload(address, data)
    );
  }

  async readSfr(address: number, byteLength: number): Promise<FlashCommandResult> {
    return this.sendCommand(
      FLASH_COMMANDS.CMD_SFR_READ,
      buildSfrReadPayload(address, byteLength)
    );
  }

  async writeSfr(address: number, data: FlashBytes): Promise<FlashCommandResult> {
    return this.sendCommand(
      FLASH_COMMANDS.CMD_SFR_WRITE,
      buildSfrWritePayload(address, data)
    );
  }

  async enterHardwareDebug(): Promise<HardwareDebugStateResult> {
    const enter = await this.sendCommand(FLASH_COMMANDS.CMD_DEBUG_ENTER);
    if (!enter.ok) {
      return {
        ok: false,
        failedAt: 'debug-enter',
        message: 'Enter hardware debug command failed.'
      };
    }

    return this.readHardwareDebugState();
  }

  async exitHardwareDebug(): Promise<FlashCommandResult> {
    return this.sendCommand(FLASH_COMMANDS.CMD_DEBUG_EXIT);
  }

  async runHardwareDebug(): Promise<FlashCommandResult> {
    return this.sendCommand(FLASH_COMMANDS.CMD_ICE_RUN);
  }

  async stepHardwareDebug(): Promise<HardwareDebugStateResult> {
    const step = await this.sendCommand(FLASH_COMMANDS.CMD_ICE_STEP);
    if (!step.ok) {
      return {
        ok: false,
        failedAt: 'debug-step',
        message: 'Step hardware debug command failed.'
      };
    }

    return this.readHardwareDebugState();
  }

  async stopHardwareDebug(): Promise<HardwareDebugStateResult> {
    const stop = await this.sendCommand(FLASH_COMMANDS.CMD_DEBUG_STOP);
    if (!stop.ok) {
      return {
        ok: false,
        failedAt: 'debug-stop',
        message: 'Stop hardware debug command failed.'
      };
    }

    return this.readHardwareDebugState();
  }

  async setHardwareBreakpoint(address: number): Promise<FlashCommandResult> {
    return this.sendCommand(
      FLASH_COMMANDS.CMD_BREAKPOINT_SET,
      buildBreakpointSetPayload(address)
    );
  }

  async clearHardwareBreakpoint(index = 0): Promise<FlashCommandResult> {
    return this.sendCommand(
      FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR,
      buildBreakpointClearPayload(index)
    );
  }

  async clearAllHardwareBreakpoints(): Promise<FlashCommandResult> {
    return this.sendCommand(FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR_ALL);
  }

  async readHardwareDebugState(): Promise<HardwareDebugStateResult> {
    const result = await this.sendCommand(FLASH_COMMANDS.CMD_DEBUG_READ_STATE);
    if (!result.ok) {
      return {
        ok: false,
        failedAt: 'debug-read-state',
        message: 'Read hardware debug state command failed.'
      };
    }

    const parsed = parseDebugReadStatePayload(result.data);
    if (!parsed.ok) {
      return {
        ok: false,
        failedAt: 'debug-state-parse',
        message: parsed.message
      };
    }

    return parsed;
  }

  async pollBreakpointStopReport(timeoutMs = 50): Promise<BreakpointStopPollResult> {
    while (true) {
      const received = await this.transport.readFrame(timeoutMs);
      if (!received.ok) {
        this.appendLog(`${formatFlashLogTimestamp(new Date())} RX error ${received.error}`);
        if (received.error === 'TIMEOUT') {
          return { ok: true, pending: true };
        }
        return {
          ok: false,
          transportError: received.error,
          message: 'Breakpoint stop report was not received.'
        };
      }

      if (received.frame.command !== FLASH_COMMANDS.CMD_DEBUG_BREAKPOINT_STOP) {
        this.appendLog(
          `${formatFlashLogTimestamp(new Date())} RX ignored unsolicited cmd=${formatByte(received.frame.command)} expected=${formatByte(FLASH_COMMANDS.CMD_DEBUG_BREAKPOINT_STOP)}`
        );
        continue;
      }

      this.appendLog(
        formatFlashFrameLog('RX', received.frame.command, received.frame.payload, undefined, {
          at: new Date()
        })
      );
      return parseBreakpointStopPayload(received.frame.payload);
    }
  }

  private async enterProgrammingMode(mode: 'mtp' | 'option'): Promise<FlashCommandResult> {
    if (this.activeProgrammingMode === mode) {
      return {
        ok: true,
        status: 0x00,
        statusName: 'ACK_SUCCESS',
        data: new Uint8Array()
      };
    }

    const result = await this.sendCommand(
      FLASH_COMMANDS.CMD_ENTER_PROG_MODE,
      Uint8Array.from([mode === 'mtp' ? 0x00 : 0x01])
    );
    if (result.ok) {
      this.activeProgrammingMode = mode;
    }
    return result;
  }
}

export function formatFlashThroughputSummary(bytes: number, elapsedMs: number): string {
  const safeBytes = Math.max(0, Math.round(bytes));
  const safeElapsedMs = Math.max(0, Math.round(elapsedMs));
  const throughput = safeElapsedMs > 0 ? (safeBytes * 1000) / safeElapsedMs : 0;
  return `Summary bytes=${safeBytes} elapsed=${safeElapsedMs}ms throughput=${throughput.toFixed(2)}B/s`;
}

function formatByte(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(2, '0')}`;
}

// Keep module-level helper for tests that need the default matrix without a service instance.
export function getDefaultCommandTimeoutMs(command: number, baseTimeoutMs = 300): number {
  void command;
  return Math.max(baseTimeoutMs, FLASH_PROTOCOL.COMMAND_TIMEOUT_MS);
}

export function getMtpDataChunkBytes(
  maxPayloadLength: number = FLASH_PROTOCOL.MAX_PAYLOAD_LENGTH
): number {
  const boundedPayloadLength = Math.min(
    FLASH_PROTOCOL.MAX_PAYLOAD_LENGTH,
    Math.max(4, Math.floor(maxPayloadLength))
  );
  const availableDataBytes = Math.min(
    FLASH_PROTOCOL.MTP_CHUNK_BYTES,
    boundedPayloadLength - 2
  );
  return Math.max(2, availableDataBytes - (availableDataBytes % 2));
}

/** Linear busy backoff: retryDelayMs * busyRetryIndex, capped. Index is 1-based. */
export function getBusyRetryDelayMs(
  busyRetryIndex: number,
  retryDelayMs: number,
  maxDelayMs = 500
): number {
  if (retryDelayMs <= 0 || busyRetryIndex <= 0) return 0;
  return Math.min(maxDelayMs, retryDelayMs * busyRetryIndex);
}

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toHex(value: Uint8Array): string {
  return [...value].map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join('');
}
