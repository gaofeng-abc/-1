export const FLASH_PROTOCOL = {
  SOF: 0xaa,
  MAX_PAYLOAD_LENGTH: 300,
  MAX_FRAME_LENGTH: 306,
  DEFAULT_BAUD_RATE: 115200,
  MIN_COMMAND_INTERVAL_MS: 32,
  COMMAND_TIMEOUT_MS: 500,
  TRANSPORT_RETRY_COUNT: 3,
  OPTION_MAX_PAYLOAD_LENGTH: 32,
  /** MTP write chunk size in bytes (128 words). */
  MTP_CHUNK_BYTES: 256,
  /** Conservative read-back chunk size accepted by older writer firmware. */
  MTP_VERIFY_CHUNK_BYTES: 128
} as const;

export type FlashBytes = Uint8Array<ArrayBufferLike>;

export const FLASH_COMMANDS = {
  CMD_DEVICE_RESET: 0x01,
  CMD_GET_DEVICE_INFO: 0x02,
  CMD_ENTER_PROG_MODE: 0x03,
  CMD_TARGET_POWER_RESET: 0x05,
  CMD_MTP_WRITE: 0x20,
  CMD_MTP_READ: 0x21,
  CMD_MTP_ERASE: 0x22,
  CMD_OPTION_WRITE: 0x40,
  CMD_OPTION_READ: 0x41,
  CMD_SRAM_WRITE: 0x60,
  CMD_SRAM_READ: 0x61,
  CMD_SFR_WRITE: 0x62,
  CMD_SFR_READ: 0x63,
  CMD_DEBUG_ENTER: 0x80,
  CMD_DEBUG_EXIT: 0x81,
  CMD_ICE_RUN: 0x82,
  CMD_ICE_STEP: 0x83,
  CMD_BREAKPOINT_SET: 0x84,
  CMD_BREAKPOINT_CLEAR: 0x85,
  CMD_BREAKPOINT_CLEAR_ALL: 0x86,
  CMD_DEBUG_STOP: 0x87,
  CMD_DEBUG_READ_STATE: 0x88,
  CMD_DEBUG_BREAKPOINT_STOP: 0x89,
  CMD_OFFLINE_ERASE: 0xa0,
  CMD_OFFLINE_WRITE: 0xa1,
  CMD_OFFLINE_VERIFY: 0xa2
} as const;

export const FLASH_STATUS: Record<number, string> = {
  0x00: 'ACK_SUCCESS',
  0x01: 'ERR_FRAME_HEADER',
  0x02: 'ERR_CRC_ERROR',
  0x03: 'ERR_CMD_UNSUPPORTED',
  0x04: 'ERR_DATA_LENGTH',
  0x05: 'ERR_ADDRESS_OUT_OF_RANGE',
  0x06: 'ERR_DEVICE_BUSY',
  0x07: 'ERR_WRITE_FAILED',
  0xff: 'ERR_UNKNOWN'
};

const FLASH_COMMAND_NAMES = Object.entries(FLASH_COMMANDS).reduce<Record<number, string>>((names, [name, command]) => {
  names[command] = name;
  return names;
}, {});

const FLASH_RESPONSE_NAMES = Object.entries(FLASH_COMMANDS).reduce<Record<number, string>>((names, [name, command]) => {
  names[getFlashResponseCommand(command)] = name.replace(/^CMD_/, 'RSP_');
  return names;
}, {});

export interface FlashFrame {
  command: number;
  payload: FlashBytes;
}

export type DecodeFlashFrameResult =
  | {
      ok: true;
      frame: FlashFrame;
      bytesConsumed: number;
    }
  | {
      ok: false;
      error: 'NEED_MORE_DATA' | 'FRAME_HEADER_NOT_FOUND' | 'PAYLOAD_TOO_LARGE' | 'CRC_MISMATCH';
      bytesConsumed: number;
    };

export interface FlashAckPayload {
  status: number;
  statusName: string;
  data: FlashBytes;
}

export function crc16Ccitt(bytes: FlashBytes): number {
  let crc = 0xffff;

  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }

  return crc;
}

export function encodeFlashFrame(command: number, payload: FlashBytes = new Uint8Array()): FlashBytes {
  assertByte(command, 'command');
  assertPayloadLength(payload.length);

  const frameWithoutCrc = new Uint8Array(4 + payload.length);
  frameWithoutCrc[0] = FLASH_PROTOCOL.SOF;
  frameWithoutCrc[1] = command;
  writeUint16Le(frameWithoutCrc, 2, payload.length);
  frameWithoutCrc.set(payload, 4);

  const crc = crc16Ccitt(frameWithoutCrc);
  const frame = new Uint8Array(frameWithoutCrc.length + 2);
  frame.set(frameWithoutCrc, 0);
  writeUint16Le(frame, frameWithoutCrc.length, crc);
  return frame;
}

export function decodeFlashFrame(buffer: FlashBytes): DecodeFlashFrameResult {
  const sofIndex = buffer.indexOf(FLASH_PROTOCOL.SOF);
  if (sofIndex < 0) {
    return { ok: false, error: 'FRAME_HEADER_NOT_FOUND', bytesConsumed: buffer.length };
  }

  if (sofIndex > 0) {
    return { ok: false, error: 'FRAME_HEADER_NOT_FOUND', bytesConsumed: sofIndex };
  }

  if (buffer.length < 4) {
    return { ok: false, error: 'NEED_MORE_DATA', bytesConsumed: 0 };
  }

  const payloadLength = readUint16Le(buffer, 2);
  if (payloadLength > FLASH_PROTOCOL.MAX_PAYLOAD_LENGTH) {
    return { ok: false, error: 'PAYLOAD_TOO_LARGE', bytesConsumed: 1 };
  }

  const frameLength = 1 + 1 + 2 + payloadLength + 2;
  if (buffer.length < frameLength) {
    return { ok: false, error: 'NEED_MORE_DATA', bytesConsumed: 0 };
  }

  const expectedCrc = readUint16Le(buffer, frameLength - 2);
  const actualCrc = crc16Ccitt(buffer.slice(0, frameLength - 2));
  if (actualCrc !== expectedCrc) {
    return { ok: false, error: 'CRC_MISMATCH', bytesConsumed: frameLength };
  }

  return {
    ok: true,
    frame: {
      command: buffer[1],
      payload: buffer.slice(4, 4 + payloadLength)
    },
    bytesConsumed: frameLength
  };
}

export function getFlashResponseCommand(command: number): number {
  return command | 0x80;
}

export function getFlashCommandName(command: number, direction: 'TX' | 'RX' = 'TX', requestCommand?: number): string {
  if (direction === 'RX' && typeof requestCommand === 'number') {
    const requestName = FLASH_COMMAND_NAMES[requestCommand];
    if (requestName) return requestName.replace(/^CMD_/, 'RSP_');
  }

  const names = direction === 'RX' ? FLASH_RESPONSE_NAMES : FLASH_COMMAND_NAMES;
  return names[command] ?? `CMD_${formatByte(command)}`;
}

export interface FlashFrameLogOptions {
  /** Wall-clock stamp for the log line. Defaults to now. Pass null to omit. */
  at?: Date | null;
  /** Round-trip elapsed milliseconds (typically on RX). */
  elapsedMs?: number;
}

export function formatFlashFrameLog(
  direction: 'TX' | 'RX',
  command: number,
  payload: FlashBytes,
  requestCommand?: number,
  options: FlashFrameLogOptions = {}
): string {
  const frame = encodeFlashFrame(command, payload);
  const crc = readUint16Le(frame, frame.length - 2);
  const stamp =
    options.at === null
      ? ''
      : `${formatFlashLogTimestamp(options.at ?? new Date())} `;
  const prefix = `${stamp}${direction} ${getFlashCommandName(command, direction, requestCommand)} cmd=${formatByte(command)} len=${payload.length}`;
  const elapsed =
    typeof options.elapsedMs === 'number' && Number.isFinite(options.elapsedMs)
      ? ` elapsed=${Math.max(0, Math.round(options.elapsedMs))}ms`
      : '';

  if (direction === 'RX') {
    const ack = parseAckPayload(payload);
    return `${prefix} status=${ack.statusName} data=${toHexOrDash(ack.data)} crc=${formatWord(crc)}${elapsed}`;
  }

  return `${prefix} payload=${toHexOrDash(payload)} crc=${formatWord(crc)}${elapsed}`;
}

export function formatFlashLogTimestamp(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  const millis = String(date.getMilliseconds()).padStart(3, '0');
  return `[${hours}:${minutes}:${seconds}.${millis}]`;
}

export function parseAckPayload(payload: FlashBytes): FlashAckPayload {
  const status = payload[0] ?? 0xff;
  return {
    status,
    statusName: FLASH_STATUS[status] ?? 'ERR_UNKNOWN',
    data: payload.slice(1)
  };
}

/** Known chip/device IDs returned by CMD_GET_DEVICE_INFO (LE uint16). */
export const FLASH_CHIP_ID_LABELS: Record<number, string> = {
  0x0001: 'HK64S8x Writer',
  0x6481: 'HK64S810x',
  0x6480: 'HK64S80x',
  0x6410: 'HK64S10x'
};

export interface FlashDeviceInfo {
  chipId: number;
  chipLabel: string;
  hwMajor: number;
  hwMinor: number;
  firmwareMajor: number;
  firmwareMinor: number;
  firmwareVersion: string;
  state: number;
  mtpSizeBytes: number;
  maxBreakpoints: number;
  maxPayloadLength: number;
  raw: FlashBytes;
}

/**
 * Parse GET_DEVICE_INFO ACK data bytes:
 *   [0..1] chip/device ID LE
 *   [2]    hardware major
 *   [3]    hardware minor
 *   [4]    firmware major
 *   [5]    firmware minor
 *   [6]    programmer state
 *   [7..8] MTP size in bytes LE
 *   [9]    maximum hardware breakpoints
 *   [10..11] maximum command payload length LE
 *
 * Legacy compact responses containing only ID + firmware bytes are also accepted.
 */
export function parseDeviceInfoPayload(data: FlashBytes): FlashDeviceInfo {
  const chipId = data.length >= 2 ? (data[0] | (data[1] << 8)) & 0xffff : 0;
  const hasExtendedFields = data.length >= 12;
  const hwMajor = hasExtendedFields ? data[2] ?? 0 : 0;
  const hwMinor = hasExtendedFields ? data[3] ?? 0 : 0;
  const firmwareMajor = hasExtendedFields ? (data[4] ?? 0) : (data[2] ?? 0);
  const firmwareMinor = hasExtendedFields ? (data[5] ?? 0) : (data[3] ?? 0);
  const state = hasExtendedFields ? data[6] ?? 0 : 0;
  const mtpSizeBytes = hasExtendedFields ? readUint16Le(data, 7) : 0;
  const maxBreakpoints = hasExtendedFields ? data[9] ?? 0 : 0;
  const chipLabel =
    FLASH_CHIP_ID_LABELS[chipId] ??
    (chipId > 0 ? `ChipID 0x${chipId.toString(16).toUpperCase().padStart(4, '0')}` : 'Unknown');

  return {
    chipId,
    chipLabel,
    hwMajor,
    hwMinor,
    firmwareMajor,
    firmwareMinor,
    firmwareVersion: `${firmwareMajor}.${firmwareMinor}`,
    state,
    mtpSizeBytes,
    maxBreakpoints,
    maxPayloadLength: readAdvertisedMaxPayloadLength(data),
    raw: data
  };
}

export function formatFlashDeviceInfoSummary(info: FlashDeviceInfo): string {
  return `Chip: ${info.chipLabel}  Ver: ${info.firmwareVersion}`;
}

export function buildMtpWritePayload(wordAddress: number, data: FlashBytes): FlashBytes {
  return buildAddressAndDataPayload(wordAddress, data);
}

export function buildMtpReadPayload(wordAddress: number, byteLength: number): FlashBytes {
  return buildAddressAndLengthPayload(wordAddress, byteLength);
}

export function buildOptionWritePayload(address: number, data: FlashBytes): FlashBytes {
  return buildAddressAndDataPayload(address, data);
}

export function buildOptionReadPayload(address: number, byteLength: number): FlashBytes {
  return buildAddressAndLengthPayload(address, byteLength);
}

export function buildSramWritePayload(address: number, data: FlashBytes): FlashBytes {
  return buildAddressAndDataPayload(address, data);
}

export function buildSramReadPayload(address: number, byteLength: number): FlashBytes {
  return buildAddressAndLengthPayload(address, byteLength);
}

export function buildSfrWritePayload(address: number, data: FlashBytes): FlashBytes {
  return buildAddressAndDataPayload(address, data);
}

export function buildSfrReadPayload(address: number, byteLength: number): FlashBytes {
  return buildAddressAndLengthPayload(address, byteLength);
}

export function buildOfflineWritePayload(wordAddress: number, data: FlashBytes): FlashBytes {
  return buildAddressAndDataPayload(wordAddress, data);
}

export function buildOfflineVerifyPayload(image?: FlashBytes): FlashBytes {
  if (!image) return Uint8Array.from([0xff]);

  const crc = crc16Ccitt(image);
  return Uint8Array.from([0xff, crc & 0xff, (crc >> 8) & 0xff]);
}

export function buildBreakpointSetPayload(address: number, index = 0): FlashBytes {
  assertByte(index, 'breakpoint index');
  const payload = new Uint8Array(3);
  payload[0] = index;
  writeUint16Le(payload, 1, address);
  return payload;
}

export function buildBreakpointClearPayload(index = 0): FlashBytes {
  assertByte(index, 'breakpoint index');
  return Uint8Array.from([index]);
}

function buildAddressAndDataPayload(address: number, data: FlashBytes): FlashBytes {
  const payload = new Uint8Array(2 + data.length);
  writeUint16Le(payload, 0, address);
  payload.set(data, 2);
  assertPayloadLength(payload.length);
  return payload;
}

function buildAddressAndLengthPayload(address: number, byteLength: number): FlashBytes {
  const payload = new Uint8Array(4);
  writeUint16Le(payload, 0, address);
  writeUint16Le(payload, 2, byteLength);
  return payload;
}

function readUint16Le(bytes: FlashBytes, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readAdvertisedMaxPayloadLength(data: FlashBytes): number {
  if (data.length >= 12) {
    const extendedValue = readUint16Le(data, 10);
    if (extendedValue >= 2 && extendedValue <= FLASH_PROTOCOL.MAX_PAYLOAD_LENGTH) {
      return extendedValue;
    }
    return FLASH_PROTOCOL.MAX_PAYLOAD_LENGTH;
  }

  for (let offset = 4; offset + 1 < data.length; offset += 1) {
    const candidate = readUint16Le(data, offset);
    if (candidate >= 2 && candidate <= FLASH_PROTOCOL.MAX_PAYLOAD_LENGTH) {
      return candidate;
    }
  }

  return FLASH_PROTOCOL.MAX_PAYLOAD_LENGTH;
}

function writeUint16Le(bytes: FlashBytes, offset: number, value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
    throw new RangeError(`Expected uint16 value, got ${value}.`);
  }
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >> 8) & 0xff;
}

function assertPayloadLength(length: number): void {
  if (length > FLASH_PROTOCOL.MAX_PAYLOAD_LENGTH) {
    throw new RangeError(`Payload length ${length} exceeds protocol limit ${FLASH_PROTOCOL.MAX_PAYLOAD_LENGTH}.`);
  }
}

function assertByte(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 0xff) {
    throw new RangeError(`Expected ${label} byte, got ${value}.`);
  }
}

function formatByte(value: number): string {
  return `0x${(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

function formatWord(value: number): string {
  return `0x${(value & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

function toHexOrDash(value: FlashBytes): string {
  if (value.length === 0) return '-';
  return [...value].map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join('');
}
