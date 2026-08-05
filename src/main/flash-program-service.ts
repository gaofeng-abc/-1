import { access, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import registerSetData from '../../docs/register_set.json';
import {
  FLASH_COMMANDS,
  FLASH_PROTOCOL,
  formatFlashDeviceInfoSummary,
  parseDeviceInfoPayload,
  type FlashDeviceInfo
} from '../shared/flash-protocol';
import {
  FlashService,
  type FlashCommandResult,
  type FlashProgramProgress,
  type FlashTransport
} from '../shared/flash-service';
import { getOptionRegisters, parseOptionByteValue, describeOptionByteMismatch, formatOptionVerifyMismatch } from '../shared/option-registers';
import type { HkProjectV2 } from '../shared/project-schema';
import { loadProjectFromFile } from './project-service';
import { nodeSerialPortAdapter } from './serialport-adapter';
import {
  SerialFlashTransport,
  listSerialPorts,
  type SerialPortAdapter
} from './serial-flash-transport';
import {
  createProjectInputFingerprint,
  readProjectBuildManifest
} from './build-manifest';

export interface ProgramProjectMtpOptions {
  createTransport?: () => FlashTransport | Promise<FlashTransport>;
  optionBytes?: number[] | Uint8Array;
  optionStartAddress?: number;
  serialAdapter?: SerialPortAdapter;
  /** Override project flash.resetBeforeMtp for this call. */
  resetBeforeProgram?: boolean;
  onProgress?: (progress: FlashProgramProgress) => void;
  isCancelled?: () => boolean;
}

export type TargetResetMode = 'power' | 'software';

export interface ResetProjectTargetOptions extends ProgramProjectMtpOptions {
  /** power = TARGET_POWER_RESET (Writer); software = DEVICE_RESET (Debug). Default power. */
  mode?: TargetResetMode;
}

export interface ReadProjectOptionOptions extends ProgramProjectMtpOptions {
  startAddress?: number;
  byteLength?: number;
}

export interface WriteProjectOptionOptions extends ProgramProjectMtpOptions {
  startAddress?: number;
}

export type ProgramProjectMtpResult =
  | {
      ok: true;
      code: 'FLASH_PROGRAMMED';
      message: string;
      logLines: string[];
      portPath?: string;
      deviceInfoHex?: string;
      chipLabel?: string;
      firmwareVersion?: string;
    }
  | {
      ok: false;
      code:
        | 'FLASH_BIN_MISSING'
        | 'FLASH_BUILD_UNVERIFIED'
        | 'FLASH_BUILD_STALE'
        | 'FLASH_MTP_CAPACITY'
        | 'FLASH_PORT_UNAVAILABLE'
        | 'FLASH_TRANSPORT_UNAVAILABLE'
        | 'FLASH_PROGRAM_CANCELLED'
        | 'FLASH_PROGRAM_FAILED';
      message: string;
      logLines: string[];
      failedAt?: string;
      portPath?: string;
      deviceInfoHex?: string;
      chipLabel?: string;
      firmwareVersion?: string;
    };

export type ProgramProjectOfflineResult =
  | {
      ok: true;
      code: 'FLASH_OFFLINE_PROGRAMMED';
      message: string;
      logLines: string[];
    }
  | {
      ok: false;
      code:
        | 'FLASH_BIN_MISSING'
        | 'FLASH_BUILD_UNVERIFIED'
        | 'FLASH_BUILD_STALE'
        | 'FLASH_MTP_CAPACITY'
        | 'FLASH_PORT_UNAVAILABLE'
        | 'FLASH_TRANSPORT_UNAVAILABLE'
        | 'FLASH_OFFLINE_PROGRAM_CANCELLED'
        | 'FLASH_OFFLINE_PROGRAM_FAILED';
      message: string;
      logLines: string[];
      failedAt?: string;
    };

export type ResetProjectTargetResult =
  | {
      ok: true;
      code: 'FLASH_TARGET_RESET';
      message: string;
      mode: TargetResetMode;
      logLines: string[];
    }
  | {
      ok: false;
      code: 'FLASH_PORT_UNAVAILABLE' | 'FLASH_TRANSPORT_UNAVAILABLE' | 'FLASH_TARGET_RESET_FAILED';
      message: string;
      mode?: TargetResetMode;
      logLines: string[];
    };

export type ReadProjectOptionResult =
  | {
      ok: true;
      code: 'FLASH_OPTION_READ';
      message: string;
      startAddress: number;
      values: number[];
      logLines: string[];
    }
  | {
      ok: false;
      code: 'FLASH_PORT_UNAVAILABLE' | 'FLASH_TRANSPORT_UNAVAILABLE' | 'FLASH_OPTION_READ_FAILED';
      message: string;
      startAddress: number;
      values: number[];
      logLines: string[];
    };

export type WriteProjectOptionResult =
  | {
      ok: true;
      code: 'FLASH_OPTION_WRITTEN';
      message: string;
      startAddress: number;
      values: number[];
      logLines: string[];
    }
  | {
      ok: false;
      code: 'FLASH_PORT_UNAVAILABLE' | 'FLASH_TRANSPORT_UNAVAILABLE' | 'FLASH_OPTION_WRITE_FAILED';
      message: string;
      startAddress: number;
      values: number[];
      logLines: string[];
      verifyMismatch?: {
        address: number;
        expected: number;
        actual: number;
        registerName?: string;
        changedBits: string[];
      };
    };

export async function programProjectMtp(
  projectPath: string,
  options: ProgramProjectMtpOptions = {}
): Promise<ProgramProjectMtpResult> {
  const loaded = await loadProjectFromFile(projectPath);
  const projectRoot = dirname(projectPath);
  const binPath = await findProjectBin(
    projectPath,
    projectRoot,
    loaded.project.name,
    loaded.project.build.buildPath,
    loaded.project
  );

  if (!binPath) {
    return {
      ok: false,
      code: 'FLASH_BIN_MISSING',
      message: 'Build output BIN was not found. Build the project before downloading.',
      logLines: []
    };
  }

  const image = await readFile(binPath);
  const mtpImage = padMtpImageForProgramming(new Uint8Array(image), loaded.project.target.mtpBytes);
  const capacityError = validateMtpImageCapacity(mtpImage, loaded.project.target.mtpBytes);
  if (capacityError) return capacityError;
  const buildVerification = await verifyProjectBuild(projectPath, loaded.project);
  if (!buildVerification.ok) return buildVerification;
  if (options.isCancelled?.()) {
    return {
      ok: false,
      code: 'FLASH_PROGRAM_CANCELLED',
      message: '\u5df2\u53d6\u6d88\u70e7\u5f55\u3002',
      logLines: []
    };
  }

  const session = await createPreparedFlashSession(loaded.project.flash, options);
  if (!session.ok) {
    return {
      ok: false,
      code: session.code,
      message: session.message,
      logLines: session.logLines,
      portPath: session.portPath
    };
  }

  try {
    const optionProgramming = createOptionProgrammingPayload(loaded.project.flash.programOptionAfterMtp, options);
    const deviceCapacityError = validateMtpImageCapacity(
      mtpImage,
      getEffectiveMtpCapacity(loaded.project.target.mtpBytes, session.deviceInfo.mtpSizeBytes),
      buildVerification.warning
    );
    if (deviceCapacityError) {
      return {
        ...deviceCapacityError,
        portPath: session.portPath,
        deviceInfoHex: formatDeviceInfoHex(session.deviceInfo.raw),
        chipLabel: session.deviceInfo.chipLabel,
        firmwareVersion: session.deviceInfo.firmwareVersion,
        logLines: [
          ...deviceCapacityError.logLines,
          ...session.logLines,
          ...session.service.getLog()
        ]
      };
    }

    const result = await session.service.programMtp(mtpImage, {
      ...optionProgramming,
      maxPayloadLength: session.deviceInfo.maxPayloadLength,
      // Read-back verification is opt-in. This keeps legacy projects usable
      // while preserving strict verification for projects that explicitly enable it.
      verifyAfterProgram: loaded.project.flash.verifyAfterMtp === true,
      deviceResetBeforeProgram: true,
      resetBeforeProgram: options.resetBeforeProgram ?? loaded.project.flash.resetBeforeMtp ?? false,
      onProgress: options.onProgress,
      isCancelled: options.isCancelled
    });

    if (!result.ok) {
      if (result.cancelled) {
        return {
          ok: false,
          code: 'FLASH_PROGRAM_CANCELLED',
          message: '\u5df2\u53d6\u6d88\u70e7\u5f55\u3002',
          failedAt: result.failedAt,
          logLines: [
            ...(buildVerification.warning ? [buildVerification.warning] : []),
            ...session.logLines,
            ...session.service.getLog()
          ],
          portPath: session.portPath,
          deviceInfoHex: formatDeviceInfoHex(session.deviceInfo.raw),
          chipLabel: session.deviceInfo.chipLabel,
          firmwareVersion: session.deviceInfo.firmwareVersion
        };
      }
      const mismatch = result.verifyMismatch;
      const mismatchText = mismatch
        ? ` Verify mismatch at 0x${mismatch.address.toString(16).toUpperCase().padStart(4, '0')}`
          + ` expected=0x${mismatch.expected.toString(16).toUpperCase().padStart(2, '0')}`
          + ` actual=0x${mismatch.actual.toString(16).toUpperCase().padStart(2, '0')}.`
        : '';
      return {
        ok: false,
        code: 'FLASH_PROGRAM_FAILED',
        message: `\u70e7\u5f55\u5931\u8d25: ${result.failedAt ?? 'unknown step'}.${mismatchText}`,
        failedAt: result.failedAt,
        logLines: [
          ...(buildVerification.warning ? [buildVerification.warning] : []),
          ...session.logLines,
          ...session.service.getLog()
        ],
        portPath: session.portPath,
        deviceInfoHex: formatDeviceInfoHex(session.deviceInfo.raw),
        chipLabel: session.deviceInfo.chipLabel,
        firmwareVersion: session.deviceInfo.firmwareVersion
      };
    }

    return {
      ok: true,
      code: 'FLASH_PROGRAMMED',
      message: '\u70e7\u5f55\u6210\u529f',
      logLines: [
        ...(buildVerification.warning ? [buildVerification.warning] : []),
        ...session.logLines,
        ...session.service.getLog()
      ],
      portPath: session.portPath,
      deviceInfoHex: formatDeviceInfoHex(session.deviceInfo.raw),
      chipLabel: session.deviceInfo.chipLabel,
      firmwareVersion: session.deviceInfo.firmwareVersion
    };
  } finally {
    await closeFlashTransport(session.transport);
  }
}

export async function programProjectOffline(
  projectPath: string,
  options: ProgramProjectMtpOptions = {}
): Promise<ProgramProjectOfflineResult> {
  const loaded = await loadProjectFromFile(projectPath);
  const projectRoot = dirname(projectPath);
  const binPath = await findProjectBin(
    projectPath,
    projectRoot,
    loaded.project.name,
    loaded.project.build.buildPath,
    loaded.project
  );

  if (!binPath) {
    return {
      ok: false,
      code: 'FLASH_BIN_MISSING',
      message: 'Build output BIN was not found. Build the project before offline download.',
      logLines: []
    };
  }

  const image = await readFile(binPath);
  const capacityError = validateMtpImageCapacity(image, loaded.project.target.mtpBytes);
  if (capacityError) return { ...capacityError, code: 'FLASH_MTP_CAPACITY' };
  const buildVerification = await verifyProjectBuild(projectPath, loaded.project);
  if (!buildVerification.ok) return buildVerification;
  if (options.isCancelled?.()) {
    return {
      ok: false,
      code: 'FLASH_OFFLINE_PROGRAM_CANCELLED',
      message: '\u5df2\u53d6\u6d88\u79bb\u7ebf\u4e0b\u8f7d\u3002',
      logLines: []
    };
  }

  const transportResult = await createFlashTransport(loaded.project.flash, options);
  if (!transportResult.ok) {
    return {
      ok: false,
      code: transportResult.code,
      message: transportResult.message,
      logLines: []
    };
  }

  try {
    const service = createConfiguredFlashService(transportResult.transport, loaded.project.flash);
    const result = await service.programOffline(new Uint8Array(image), {
      onProgress: options.onProgress,
      isCancelled: options.isCancelled
    });

    if (!result.ok) {
      if (result.cancelled) {
        return {
          ok: false,
          code: 'FLASH_OFFLINE_PROGRAM_CANCELLED',
          message: '\u5df2\u53d6\u6d88\u79bb\u7ebf\u4e0b\u8f7d\u3002',
          failedAt: result.failedAt,
          logLines: [
            ...(buildVerification.warning ? [buildVerification.warning] : []),
            ...service.getLog()
          ]
        };
      }
      return {
        ok: false,
        code: 'FLASH_OFFLINE_PROGRAM_FAILED',
        message: `\u79bb\u7ebf\u4e0b\u8f7d\u5931\u8d25: ${result.failedAt ?? 'unknown step'}.`,
        failedAt: result.failedAt,
        logLines: [
          ...(buildVerification.warning ? [buildVerification.warning] : []),
          ...service.getLog()
        ]
      };
    }

    return {
      ok: true,
      code: 'FLASH_OFFLINE_PROGRAMMED',
      message: '\u79bb\u7ebf\u4e0b\u8f7d\u5b8c\u6210',
      logLines: [
        ...(buildVerification.warning ? [buildVerification.warning] : []),
        ...service.getLog()
      ]
    };
  } finally {
    await closeFlashTransport(transportResult.transport);
  }
}

export async function resetProjectTarget(
  projectPath: string,
  options: ResetProjectTargetOptions = {}
): Promise<ResetProjectTargetResult> {
  const mode: TargetResetMode = options.mode === 'software' ? 'software' : 'power';
  const loaded = await loadProjectFromFile(projectPath);
  const transportResult = await createFlashTransport(loaded.project.flash, options);
  if (!transportResult.ok) {
    return {
      ok: false,
      code: transportResult.code,
      message: transportResult.message,
      mode,
      logLines: []
    };
  }

  try {
    const service = createConfiguredFlashService(transportResult.transport, loaded.project.flash);
    const command =
      mode === 'software' ? FLASH_COMMANDS.CMD_DEVICE_RESET : FLASH_COMMANDS.CMD_TARGET_POWER_RESET;
    const startedAt = Date.now();
    const label = mode === 'software' ? 'DEVICE_RESET' : 'TARGET_POWER_RESET';
    const result = await service.sendCommand(command);
    const elapsedMs = Date.now() - startedAt;
    if (!result.ok) {
      return {
        ok: false,
        code: 'FLASH_TARGET_RESET_FAILED',
        message: `${mode === 'software' ? 'Software' : 'Power'} reset (${label}) failed.`,
        mode,
        logLines: [...service.getLog(), `Result=FAIL elapsed=${elapsedMs}ms`]
      };
    }

    return {
      ok: true,
      code: 'FLASH_TARGET_RESET',
      message:
        mode === 'software'
          ? 'Software reset (DEVICE_RESET) completed.'
          : 'Target power reset (TARGET_POWER_RESET) completed.',
      mode,
      logLines: [...service.getLog(), `Result=OK elapsed=${elapsedMs}ms`]
    };
  } finally {
    await closeFlashTransport(transportResult.transport);
  }
}

export async function readProjectOption(
  projectPath: string,
  options: ReadProjectOptionOptions = {}
): Promise<ReadProjectOptionResult> {
  const loaded = await loadProjectFromFile(projectPath);
  const startAddress = options.startAddress ?? 0;
  const byteLength = options.byteLength ?? 11;
  if (byteLength + 2 > FLASH_PROTOCOL.OPTION_MAX_PAYLOAD_LENGTH) {
    return {
      ok: false,
      code: 'FLASH_OPTION_READ_FAILED',
      message: `OPTION read payload exceeds ${FLASH_PROTOCOL.OPTION_MAX_PAYLOAD_LENGTH} bytes.`,
      startAddress,
      values: [],
      logLines: []
    };
  }
  const transportResult = await createFlashTransport(loaded.project.flash, options);
  if (!transportResult.ok) {
    return {
      ok: false,
      code: transportResult.code,
      message: transportResult.message,
      startAddress,
      values: [],
      logLines: []
    };
  }

  try {
    const service = createConfiguredFlashService(transportResult.transport, loaded.project.flash);
    const handshake = await prepareFlashSession(service);
    if (!handshake.ok) {
      return {
        ok: false,
        code: 'FLASH_OPTION_READ_FAILED',
        message: 'OPTION read handshake failed.',
        startAddress,
        values: [],
        logLines: service.getLog()
      };
    }
    const result = await service.readOption(startAddress, byteLength);
    if (!result.ok) {
      return {
        ok: false,
        code: 'FLASH_OPTION_READ_FAILED',
        message: 'OPTION read command failed.',
        startAddress,
        values: [],
        logLines: service.getLog()
      };
    }

    return {
      ok: true,
      code: 'FLASH_OPTION_READ',
      message: `OPTION read completed from 0x${startAddress.toString(16).toUpperCase().padStart(2, '0')}.`,
      startAddress,
      values: [...result.data],
      logLines: service.getLog()
    };
  } finally {
    await closeFlashTransport(transportResult.transport);
  }
}

export async function writeProjectOption(
  projectPath: string,
  values: number[],
  options: WriteProjectOptionOptions = {}
): Promise<WriteProjectOptionResult> {
  const loaded = await loadProjectFromFile(projectPath);
  const startAddress = options.startAddress ?? 0;
  const bytes = Uint8Array.from(values.map((value) => value & 0xff));
  if (bytes.length + 2 > FLASH_PROTOCOL.OPTION_MAX_PAYLOAD_LENGTH) {
    return {
      ok: false,
      code: 'FLASH_OPTION_WRITE_FAILED',
      message: `OPTION write payload exceeds ${FLASH_PROTOCOL.OPTION_MAX_PAYLOAD_LENGTH} bytes.`,
      startAddress,
      values: [...bytes],
      logLines: []
    };
  }
  const transportResult = await createFlashTransport(loaded.project.flash, options);
  if (!transportResult.ok) {
    return {
      ok: false,
      code: transportResult.code,
      message: transportResult.message,
      startAddress,
      values: [...bytes],
      logLines: []
    };
  }

  try {
    const service = createConfiguredFlashService(transportResult.transport, loaded.project.flash);
    const handshake = await prepareFlashSession(service);
    if (!handshake.ok) {
      return {
        ok: false,
        code: 'FLASH_OPTION_WRITE_FAILED',
        message: 'OPTION write handshake failed.',
        startAddress,
        values: [...bytes],
        logLines: service.getLog()
      };
    }
    const result = await service.writeOption(startAddress, bytes);
    if (!result.ok) {
      return {
        ok: false,
        code: 'FLASH_OPTION_WRITE_FAILED',
        message: 'OPTION write command failed.',
        startAddress,
        values: [...bytes],
        logLines: service.getLog()
      };
    }

    const readback = await service.readOption(startAddress, bytes.length);
    if (!readback.ok) {
      return {
        ok: false,
        code: 'FLASH_OPTION_WRITE_FAILED',
        message: 'OPTION write succeeded but readback verification failed.',
        startAddress,
        values: [...bytes],
        logLines: service.getLog()
      };
    }

    const actual = [...(readback.data ?? [])];
    const optionRegisters = getOptionRegisters(registerSetData);
    for (let index = 0; index < bytes.length; index += 1) {
      const expectedByte = bytes[index] ?? 0;
      const actualByte = actual[index] ?? 0;
      if (expectedByte === actualByte) continue;
      const address = startAddress + index;
      const mismatch = describeOptionByteMismatch(address, expectedByte, actualByte, optionRegisters);
      const message = `${formatOptionVerifyMismatch(mismatch)}.`;
      return {
        ok: false,
        code: 'FLASH_OPTION_WRITE_FAILED',
        message,
        startAddress,
        values: [...bytes],
        verifyMismatch: mismatch,
        logLines: [...service.getLog(), formatOptionVerifyMismatch(mismatch)]
      };
    }

    return {
      ok: true,
      code: 'FLASH_OPTION_WRITTEN',
      message:
        `OPTION write verified from 0x${startAddress.toString(16).toUpperCase().padStart(2, '0')}`
        + ` (${bytes.length} byte(s)).`,
      startAddress,
      values: [...bytes],
      logLines: [...service.getLog(), 'OPTION verify OK']
    };
  } finally {
    await closeFlashTransport(transportResult.transport);
  }
}

export type FlashConnectionTestResult =
  | {
      ok: true;
      code: 'FLASH_CONNECTION_OK';
      message: string;
      portPath: string;
      deviceInfoHex: string;
      chipLabel: string;
      firmwareVersion: string;
      deviceInfo: FlashDeviceInfo;
      logLines: string[];
    }
  | {
      ok: false;
      code:
        | 'FLASH_PORT_UNAVAILABLE'
        | 'FLASH_PORT_OCCUPIED'
        | 'FLASH_TRANSPORT_UNAVAILABLE'
        | 'FLASH_CONNECTION_TIMEOUT'
        | 'FLASH_CONNECTION_CRC'
        | 'FLASH_CONNECTION_BUSY'
        | 'FLASH_CONNECTION_NACK'
        | 'FLASH_CONNECTION_FAILED';
      message: string;
      portPath?: string;
      logLines: string[];
    };

type FlashHandshakeFailure = {
  transportError?: string;
  statusName?: string;
  status?: number;
};

export function classifyFlashConnectionFailure(result: {
  transportError?: string;
  statusName?: string;
  status?: number;
}): {
  code:
    | 'FLASH_CONNECTION_TIMEOUT'
    | 'FLASH_CONNECTION_CRC'
    | 'FLASH_CONNECTION_BUSY'
    | 'FLASH_CONNECTION_NACK'
    | 'FLASH_CONNECTION_FAILED';
  message: string;
} {
  const transportError = result.transportError;
  if (transportError === 'TIMEOUT') {
    return {
      code: 'FLASH_CONNECTION_TIMEOUT',
      message:
        'No response from the programmer (timeout). Check COM port selection, baud rate, power, and cabling.'
    };
  }
  if (transportError === 'CRC_MISMATCH') {
    return {
      code: 'FLASH_CONNECTION_CRC',
      message:
        'Serial response CRC check failed. Check baud rate, USB-UART quality, and EMI on the Writer link.'
    };
  }
  if (typeof transportError === 'string' && transportError.length > 0) {
    return {
      code: 'FLASH_CONNECTION_FAILED',
      message: `Serial transport error: ${transportError}.`
    };
  }

  const statusName = result.statusName ?? 'ERR_UNKNOWN';
  const statusHex =
    typeof result.status === 'number'
      ? `0x${result.status.toString(16).toUpperCase().padStart(2, '0')}`
      : 'unknown';
  if (statusName === 'ERR_DEVICE_BUSY') {
    return {
      code: 'FLASH_CONNECTION_BUSY',
      message: `Device is busy and rejected GET_DEVICE_INFO (${statusHex}). Stop the current operation and retry.`
    };
  }
  return {
    code: 'FLASH_CONNECTION_NACK',
    message: `Device rejected GET_DEVICE_INFO with ${statusName} (${statusHex}).`
  };
}

export async function testFlashConnection(
  projectPath: string,
  options: ProgramProjectMtpOptions = {}
): Promise<FlashConnectionTestResult> {
  try {
    return await runFlashConnectionTest(projectPath, options);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const occupied = isOccupiedSerialMessage(detail);
    return {
      ok: false,
      code: occupied ? 'FLASH_PORT_OCCUPIED' : 'FLASH_TRANSPORT_UNAVAILABLE',
      message: occupied
        ? `Cannot use serial port: ${detail}. Close other tools occupying the COM port and retry.`
        : `Connection test failed: ${detail}`,
      logLines: []
    };
  }
}

async function runFlashConnectionTest(
  projectPath: string,
  options: ProgramProjectMtpOptions = {}
): Promise<FlashConnectionTestResult> {
  const loaded = await loadProjectFromFile(projectPath);
  const startedAt = Date.now();
  const session = await createPreparedFlashSession(loaded.project.flash, options);
  if (!session.ok) {
    const occupied = isOccupiedSerialMessage(session.message);
    const classified = session.failure ? classifyFlashConnectionFailure(session.failure) : undefined;
    return {
      ok: false,
      code: occupied ? 'FLASH_PORT_OCCUPIED' : classified?.code ?? session.code,
      message:
        occupied
          ? `Cannot use serial port: ${session.message}. Close other tools occupying the COM port and retry.`
          : session.code === 'FLASH_PORT_UNAVAILABLE'
          ? 'No serial port is available. Connect the HK Writer / USB-UART adapter and refresh COM ports.'
          : classified?.message ?? session.message,
      portPath: session.portPath,
      logLines: session.logLines
    };
  }

  try {
    const elapsedMs = Date.now() - startedAt;
    const selectedPort = session.portPath;
    const deviceInfo = session.deviceInfo;
    const deviceInfoHex = formatDeviceInfoHex(deviceInfo.raw);
    const summary = formatFlashDeviceInfoSummary(deviceInfo);

    return {
      ok: true,
      code: 'FLASH_CONNECTION_OK',
      message:
        deviceInfoHex.length > 0
          ? `Connected on ${selectedPort}. ${summary} (${deviceInfoHex})`
          : `Connected on ${selectedPort}. Device acknowledged GET_DEVICE_INFO.`,
      portPath: selectedPort,
      deviceInfoHex,
      chipLabel: deviceInfo.chipLabel,
      firmwareVersion: deviceInfo.firmwareVersion,
      deviceInfo,
      logLines: [...session.logLines, ...session.service.getLog(), `Result=OK elapsed=${elapsedMs}ms`]
    };
  } finally {
    await closeFlashTransport(session.transport);
  }
}

function isOccupiedSerialMessage(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('access') ||
    normalized.includes('busy') ||
    normalized.includes('occupied') ||
    normalized.includes('not open') ||
    normalized.includes('permission')
  );
}

function createConfiguredFlashService(
  transport: FlashTransport,
  flash: HkProjectV2['flash']
): FlashService {
  const commandTimeoutMs = Number.isFinite(flash.timeoutMs)
    ? Math.max(50, Math.min(30000, Math.trunc(flash.timeoutMs ?? FLASH_PROTOCOL.COMMAND_TIMEOUT_MS)))
    : FLASH_PROTOCOL.COMMAND_TIMEOUT_MS;
  const maxTransportRetries = Number.isFinite(flash.retryCount)
    ? Math.max(0, Math.min(20, Math.trunc(flash.retryCount ?? FLASH_PROTOCOL.TRANSPORT_RETRY_COUNT)))
    : FLASH_PROTOCOL.TRANSPORT_RETRY_COUNT;
  return new FlashService(transport, {
    commandTimeoutMs,
    maxTransportRetries,
    minCommandIntervalMs: FLASH_PROTOCOL.MIN_COMMAND_INTERVAL_MS
  });
}

async function prepareFlashSession(
  service: FlashService
): Promise<{ ok: true; deviceInfo: FlashDeviceInfo } | { ok: false; failure: FlashHandshakeFailure }> {
  const reset = await service.sendCommand(FLASH_COMMANDS.CMD_DEVICE_RESET);
  if (!reset.ok) {
    return { ok: false, failure: getFlashCommandFailure(reset) };
  }

  const deviceInfo = await service.getDeviceInfo();
  if (!deviceInfo.ok) {
    return { ok: false, failure: getFlashCommandFailure(deviceInfo) };
  }

  return {
    ok: true,
    deviceInfo: parseDeviceInfoPayload(deviceInfo.data ?? new Uint8Array())
  };
}

type PreparedFlashSession =
  | {
      ok: true;
      transport: FlashTransport;
      service: FlashService;
      portPath: string;
      deviceInfo: FlashDeviceInfo;
      logLines: string[];
    }
  | {
      ok: false;
      code: 'FLASH_PORT_UNAVAILABLE' | 'FLASH_TRANSPORT_UNAVAILABLE';
      message: string;
      logLines: string[];
      portPath?: string;
      failure?: FlashHandshakeFailure;
    };

async function createPreparedFlashSession(
  flash: HkProjectV2['flash'],
  options: ProgramProjectMtpOptions
): Promise<PreparedFlashSession> {
  if (options.createTransport) {
    const portPath = flash.comPort || '(custom transport)';
    const resultPortPath = flash.comPort ? portPath : undefined;
    let transport: FlashTransport;
    try {
      transport = await options.createTransport();
    } catch (error) {
      return {
        ok: false,
        code: 'FLASH_TRANSPORT_UNAVAILABLE',
        message: getTransportOpenErrorDetail(error),
        logLines: [],
        portPath: resultPortPath
      };
    }

    const service = createConfiguredFlashService(transport, flash);
    let handshake: Awaited<ReturnType<typeof prepareFlashSession>>;
    try {
      handshake = await prepareFlashSession(service);
    } catch (error) {
      const logLines = service.getLog();
      await closeFlashTransport(transport);
      return {
        ok: false,
        code: 'FLASH_TRANSPORT_UNAVAILABLE',
        message: getTransportOpenErrorDetail(error),
        logLines,
        portPath: resultPortPath
      };
    }
    if (handshake.ok) {
      return {
        ok: true,
        transport,
        service,
        portPath,
        deviceInfo: handshake.deviceInfo,
        logLines: []
      };
    }

    const logLines = service.getLog();
    await closeFlashTransport(transport);
      return {
        ok: false,
        code: 'FLASH_TRANSPORT_UNAVAILABLE',
        message: 'Flash connection handshake failed with the custom transport.',
        logLines,
        portPath: resultPortPath,
        failure: handshake.failure
      };
  }

  const adapter = options.serialAdapter ?? nodeSerialPortAdapter;
  const ports = await listSerialPorts(adapter);
  const candidates = getFlashPortCandidates(flash, ports);

  if (candidates.length === 0) {
    return {
      ok: false,
      code: 'FLASH_PORT_UNAVAILABLE',
      message: 'No serial port is available for MTP download.',
      logLines: []
    };
  }

  const autoProbe = shouldAutoProbeFlashPorts(flash);
  const logLines = autoProbe
    ? [`[flash] Auto-detecting serial port: ${candidates.join(', ')}`]
    : [];
  let lastMessage = '';
  let lastFailure: FlashHandshakeFailure | undefined;

  for (const portPath of candidates) {
    let transport: FlashTransport;
    try {
      transport = await openSerialFlashTransport(portPath, flash, adapter);
    } catch (error) {
      const message = formatSerialOpenFailure(portPath, error);
      lastMessage = message;
      logLines.push(`[flash] ${portPath}: ${message}`);
      if (!autoProbe) {
        return {
          ok: false,
          code: 'FLASH_TRANSPORT_UNAVAILABLE',
          message,
          logLines,
          portPath
        };
      }
      continue;
    }

    const service = createConfiguredFlashService(transport, flash);
    let handshake: Awaited<ReturnType<typeof prepareFlashSession>>;
    try {
      handshake = await prepareFlashSession(service);
    } catch (error) {
      const message = formatSerialOpenFailure(portPath, error);
      lastMessage = message;
      logLines.push(`[flash] ${portPath}: ${message}`);
      await closeFlashTransport(transport);
      if (!autoProbe) {
        return {
          ok: false,
          code: 'FLASH_TRANSPORT_UNAVAILABLE',
          message,
          logLines,
          portPath
        };
      }
      continue;
    }
    if (handshake.ok) {
      if (autoProbe) {
        logLines.push(`[flash] Auto-connected ${portPath}.`);
      }
      return {
        ok: true,
        transport,
        service,
        portPath,
        deviceInfo: handshake.deviceInfo,
        logLines
      };
    }

    const handshakeLog = service.getLog();
    lastFailure = handshake.failure;
    lastMessage = `Connection test failed on ${portPath}: device did not acknowledge GET_DEVICE_INFO.`;
    logLines.push(`[flash] ${portPath}: GET_DEVICE_INFO handshake failed.`);
    await closeFlashTransport(transport);
    if (!autoProbe) {
      return {
        ok: false,
        code: 'FLASH_TRANSPORT_UNAVAILABLE',
        message: lastMessage,
        logLines: [...logLines, ...handshakeLog],
        portPath
      };
    }
  }

  return {
    ok: false,
    code: 'FLASH_TRANSPORT_UNAVAILABLE',
    message: `Unable to auto-detect a responsive HK Writer serial port.${lastMessage ? ` Last error: ${lastMessage}` : ''}`,
    logLines,
    failure: lastFailure
  };
}

function getFlashCommandFailure(result: FlashCommandResult): FlashHandshakeFailure {
  if ('transportError' in result) {
    return { transportError: result.transportError };
  }

  return {
    status: result.status,
    statusName: result.statusName
  };
}

async function closeFlashTransport(transport: FlashTransport): Promise<void> {
  try {
    await transport.close?.();
  } catch {
    // Best-effort cleanup: the original flash/test result is more useful than a close failure.
  }
}

async function createFlashTransport(
  flash: HkProjectV2['flash'],
  options: ProgramProjectMtpOptions
): Promise<
  | { ok: true; transport: FlashTransport; portPath: string }
  | { ok: false; code: 'FLASH_PORT_UNAVAILABLE' | 'FLASH_TRANSPORT_UNAVAILABLE'; message: string }
> {
  if (options.createTransport) {
    return {
      ok: true,
      transport: await options.createTransport(),
      portPath: flash.comPort || '(custom transport)'
    };
  }

  const adapter = options.serialAdapter ?? nodeSerialPortAdapter;
  const ports = await listSerialPorts(adapter);
  const candidates = getFlashPortCandidates(flash, ports);
  if (candidates.length === 0) {
    return {
      ok: false,
      code: 'FLASH_PORT_UNAVAILABLE',
      message: 'No serial port is available for MTP download.'
    };
  }

  const autoProbe = shouldAutoProbeFlashPorts(flash);
  let lastMessage = '';

  for (const selectedPort of candidates) {
    try {
      return {
        ok: true,
        portPath: selectedPort,
        transport: await openSerialFlashTransport(selectedPort, flash, adapter)
      };
    } catch (error) {
      lastMessage = formatSerialOpenFailure(selectedPort, error);
      if (!autoProbe) break;
    }
  }

  return {
    ok: false,
    code: 'FLASH_TRANSPORT_UNAVAILABLE',
    message: lastMessage || 'Serial flash transport is not configured yet.'
  };
}

async function openSerialFlashTransport(
  portPath: string,
  flash: HkProjectV2['flash'],
  adapter: SerialPortAdapter
): Promise<FlashTransport> {
  const baudRate = Number(flash.baudRate) > 0 ? Number(flash.baudRate) : 115200;
  return SerialFlashTransport.open(
    {
      path: portPath,
      baudRate,
      stopBits: flash.stopBits ?? 1,
      parity: flash.parity ?? 'none',
      readTimeoutMs: flash.timeoutMs
    },
    adapter
  );
}

function getFlashPortCandidates(
  flash: HkProjectV2['flash'],
  ports: Array<{ path: string }>
): string[] {
  const selectedPort = flash.comPort?.trim();
  const candidates: string[] = [];
  const addCandidate = (portPath: string | undefined): void => {
    const normalized = portPath?.trim();
    if (normalized && !candidates.includes(normalized)) {
      candidates.push(normalized);
    }
  };

  addCandidate(selectedPort);
  if ((flash.portMode ?? 'auto') !== 'manual' || !selectedPort) {
    for (const port of ports) {
      addCandidate(port.path);
    }
  }

  return candidates;
}

function shouldAutoProbeFlashPorts(flash: HkProjectV2['flash']): boolean {
  return (flash.portMode ?? 'auto') !== 'manual' || !flash.comPort?.trim();
}

function getTransportOpenErrorDetail(error: unknown): string {
  return error instanceof Error ? error.message : 'Serial flash transport is not configured yet.';
}

function formatSerialOpenFailure(portPath: string, error: unknown): string {
  const detail = getTransportOpenErrorDetail(error);
  return detail.toLowerCase().includes('not open') || detail.toLowerCase().includes('access')
    ? `Cannot open ${portPath}: ${detail}. Close other serial tools (including another IDE instance) and retry.`
    : detail;
}

async function findProjectBin(
  projectPath: string,
  projectRoot: string,
  projectName: string,
  buildPath: string,
  project: HkProjectV2
): Promise<string | null> {
  const manifest = await readProjectBuildManifest(projectPath, project);
  if (manifest?.finalBinPath) {
    const finalPath = join(projectRoot, manifest.finalBinPath);
    if (await exists(finalPath)) return finalPath;
  }

  const projectBinPath = join(projectRoot, buildPath, `${projectName}.bin`);
  if (await exists(projectBinPath)) return projectBinPath;

  return null;
}

async function verifyProjectBuild(
  projectPath: string,
  project: Awaited<ReturnType<typeof loadProjectFromFile>>['project']
): Promise<
  | { ok: true; warning?: string }
  | {
      ok: false;
      code: 'FLASH_BUILD_UNVERIFIED' | 'FLASH_BUILD_STALE';
      message: string;
      logLines: [];
    }
> {
  const manifest = await readProjectBuildManifest(projectPath, project);
  if (!manifest) {
    return {
      ok: false,
      code: 'FLASH_BUILD_UNVERIFIED',
      message: 'No verified successful build is available. Rebuild the project before downloading.',
      logLines: []
    };
  }

  const currentFingerprint = await createProjectInputFingerprint(projectPath, project);
  if (manifest.inputFingerprint !== currentFingerprint) {
    const message =
      'Project sources or settings changed after the last successful build. Rebuild before downloading.';
    if ((project.flash.staleBuildPolicy ?? 'block') === 'warn') {
      return {
        ok: true,
        warning: `FLASH_BUILD_STALE: ${message} Proceeding because staleBuildPolicy=warn.`
      };
    }
    return {
      ok: false,
      code: 'FLASH_BUILD_STALE',
      message,
      logLines: []
    };
  }

  return { ok: true };
}

function validateMtpImageCapacity(
  image: Uint8Array,
  mtpBytes: number,
  warning?: string
): Extract<ProgramProjectMtpResult, { ok: false }> | null {
  if (image.byteLength <= mtpBytes) return null;
  return {
    ok: false,
    code: 'FLASH_MTP_CAPACITY',
    message: `BIN image is ${image.byteLength} byte(s), exceeding target MTP capacity ${mtpBytes} byte(s).`,
    logLines: warning ? [warning] : []
  };
}

function getEffectiveMtpCapacity(projectMtpBytes: number, deviceMtpSizeBytes: number): number {
  if (Number.isInteger(deviceMtpSizeBytes) && deviceMtpSizeBytes > 0) {
    if (deviceMtpSizeBytes < projectMtpBytes && deviceMtpSizeBytes < 1024) {
      return projectMtpBytes;
    }
    return Math.min(projectMtpBytes, deviceMtpSizeBytes);
  }
  return projectMtpBytes;
}

function formatDeviceInfoHex(data: Uint8Array): string {
  return [...data]
    .map((byte) => byte.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

function padMtpImageForProgramming(image: Uint8Array, capacityBytes: number): Uint8Array {
  if (image.byteLength === 0) return image;
  const evenLength = image.byteLength + (image.byteLength % 2);
  const chunkLength = FLASH_PROTOCOL.MTP_CHUNK_BYTES;
  const paddedLength = Math.ceil(evenLength / chunkLength) * chunkLength;
  const boundedLength = paddedLength <= capacityBytes ? paddedLength : evenLength;
  if (boundedLength === image.byteLength) return image;

  const padded = new Uint8Array(boundedLength);
  padded.fill(0xff);
  padded.set(image, 0);
  return padded;
}

function createOptionProgrammingPayload(
  enabled: boolean,
  options: ProgramProjectMtpOptions
): { optionStartAddress?: number; optionBytes?: Uint8Array } {
  if (options.optionBytes) {
    return {
      optionStartAddress: options.optionStartAddress ?? 0,
      optionBytes: Uint8Array.from(options.optionBytes)
    };
  }

  if (!enabled) {
    return {};
  }

  const defaults = getDefaultOptionBytes();
  return {
    optionStartAddress: defaults.startAddress,
    optionBytes: defaults.values
  };
}

function getDefaultOptionBytes(): { startAddress: number; values: Uint8Array } {
  const registers = getOptionRegisters(registerSetData);
  if (registers.length === 0) {
    return { startAddress: 0, values: new Uint8Array() };
  }

  const startAddress = Math.min(...registers.map((register) => register.addressInt));
  const endAddress = Math.max(...registers.map((register) => register.addressInt));
  const values = new Uint8Array(endAddress - startAddress + 1);

  for (const register of registers) {
    values[register.addressInt - startAddress] = parseOptionByteValue(register.resetValue);
  }

  return { startAddress, values };
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
