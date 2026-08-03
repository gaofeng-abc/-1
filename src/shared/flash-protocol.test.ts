import { describe, expect, it } from 'vitest';
import {
  FLASH_COMMANDS,
  FLASH_STATUS,
  buildBreakpointClearPayload,
  buildBreakpointSetPayload,
  buildMtpReadPayload,
  buildMtpWritePayload,
  buildOfflineVerifyPayload,
  buildOfflineWritePayload,
  buildOptionReadPayload,
  buildOptionWritePayload,
  buildSfrReadPayload,
  buildSfrWritePayload,
  buildSramReadPayload,
  buildSramWritePayload,
  crc16Ccitt,
  decodeFlashFrame,
  encodeFlashFrame,
  formatFlashDeviceInfoSummary,
  formatFlashFrameLog,
  getFlashCommandName,
  getFlashResponseCommand,
  parseAckPayload,
  parseDeviceInfoPayload
} from './flash-protocol';

describe('HK burner protocol V2 frames', () => {
  it('matches documented CRC and frame examples', () => {
    expect(crc16Ccitt(Uint8Array.from([0xaa, 0x01, 0x00, 0x00]))).toBe(0x312d);
    expect(toHex(encodeFlashFrame(FLASH_COMMANDS.CMD_DEVICE_RESET))).toBe('AA0100002D31');
    expect(toHex(encodeFlashFrame(FLASH_COMMANDS.CMD_TARGET_POWER_RESET))).toBe('AA050000EDED');
    expect(toHex(encodeFlashFrame(FLASH_COMMANDS.CMD_MTP_READ, buildMtpReadPayload(0x0000, 0x0100)))).toBe(
      'AA21040000000001BCE6'
    );
  });

  it('decodes valid frames and rejects CRC or payload length errors', () => {
    expect(decodeFlashFrame(fromHex('AA810100007AE1'))).toEqual({
      ok: true,
      frame: {
        command: 0x81,
        payload: Uint8Array.from([0x00])
      },
      bytesConsumed: 7
    });

    expect(decodeFlashFrame(fromHex('AA810100007AE0'))).toEqual({
      ok: false,
      error: 'CRC_MISMATCH',
      bytesConsumed: 7
    });

    expect(decodeFlashFrame(new Uint8Array([0xaa, 0x20, 0x2d, 0x01]))).toEqual({
      ok: false,
      error: 'PAYLOAD_TOO_LARGE',
      bytesConsumed: 1
    });
  });

  it('builds little-endian MTP and OPTION payloads', () => {
    expect([...buildMtpWritePayload(0x0080, Uint8Array.from([0x12, 0x34]))]).toEqual([0x80, 0x00, 0x12, 0x34]);
    expect([...buildMtpReadPayload(0x0080, 0x0100)]).toEqual([0x80, 0x00, 0x00, 0x01]);
    expect([...buildOptionWritePayload(0x0004, Uint8Array.from([0xaa, 0x55]))]).toEqual([0x04, 0x00, 0xaa, 0x55]);
    expect([...buildOptionReadPayload(0x0004, 32)]).toEqual([0x04, 0x00, 0x20, 0x00]);
  });

  it('builds hardware breakpoint payloads with index zero and little-endian addresses', () => {
    expect([...buildBreakpointSetPayload(0x1234)]).toEqual([0x00, 0x34, 0x12]);
    expect([...buildBreakpointSetPayload(0x0200, 2)]).toEqual([0x02, 0x00, 0x02]);
    expect([...buildBreakpointClearPayload()]).toEqual([0x00]);
    expect([...buildBreakpointClearPayload(3)]).toEqual([0x03]);
  });

  it('builds SRAM and SFR bulk read/write payloads with little-endian addresses', () => {
    expect([...buildSramReadPayload(0x0080, 0x0040)]).toEqual([0x80, 0x00, 0x40, 0x00]);
    expect([...buildSramWritePayload(0x0080, Uint8Array.from([0x12, 0x34]))]).toEqual([0x80, 0x00, 0x12, 0x34]);
    expect([...buildSfrReadPayload(0x0000, 0x0080)]).toEqual([0x00, 0x00, 0x80, 0x00]);
    expect([...buildSfrWritePayload(0x0010, Uint8Array.from([0xaa]))]).toEqual([0x10, 0x00, 0xaa]);
  });

  it('builds offline write and CRC verify payloads', () => {
    const image = Uint8Array.from([0x01, 0x02, 0x03, 0x04]);

    expect([...buildOfflineWritePayload(0x0080, Uint8Array.from([0xaa, 0x55]))]).toEqual([0x80, 0x00, 0xaa, 0x55]);
    expect([...buildOfflineVerifyPayload(image)]).toEqual([
      0xff,
      crc16Ccitt(image) & 0xff,
      (crc16Ccitt(image) >> 8) & 0xff
    ]);
    expect([...buildOfflineVerifyPayload()]).toEqual([0xff]);
  });

  it('exposes response command and status helpers', () => {
    expect(getFlashResponseCommand(FLASH_COMMANDS.CMD_MTP_READ)).toBe(0xa1);
    expect(getFlashResponseCommand(FLASH_COMMANDS.CMD_DEBUG_READ_STATE)).toBe(0x88);
    expect(getFlashCommandName(FLASH_COMMANDS.CMD_MTP_WRITE)).toBe('CMD_MTP_WRITE');
    expect(
      getFlashCommandName(getFlashResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE), 'RX', FLASH_COMMANDS.CMD_MTP_WRITE)
    ).toBe('RSP_MTP_WRITE');
    expect(getFlashCommandName(getFlashResponseCommand(FLASH_COMMANDS.CMD_MTP_WRITE))).toBe('CMD_OFFLINE_ERASE');
    expect(getFlashCommandName(0x7f)).toBe('CMD_0x7F');
    expect(FLASH_STATUS[0x00]).toBe('ACK_SUCCESS');
    expect(FLASH_STATUS[0x05]).toBe('ERR_ADDRESS_OUT_OF_RANGE');
    expect(parseAckPayload(Uint8Array.from([0x00]))).toEqual({
      status: 0x00,
      statusName: 'ACK_SUCCESS',
      data: new Uint8Array()
    });
  });

  it('parses GET_DEVICE_INFO payload into chip label and firmware version', () => {
    const info = parseDeviceInfoPayload(Uint8Array.from([0x81, 0x64, 0x01]));
    expect(info).toMatchObject({
      chipId: 0x6481,
      chipLabel: 'HK64S810x',
      firmwareMajor: 1,
      firmwareMinor: 0,
      firmwareVersion: '1.0'
    });
    expect(formatFlashDeviceInfoSummary(info)).toBe('Chip: HK64S810x  Ver: 1.0');

    expect(parseDeviceInfoPayload(Uint8Array.from([0x34, 0x12, 0x02, 0x05]))).toMatchObject({
      chipLabel: 'ChipID 0x1234',
      firmwareVersion: '2.5'
    });

    expect(parseDeviceInfoPayload(Uint8Array.from([0x01, 0x00, 0x01, 0x00, 0x01, 0x00, 0x01, 0x00, 0x08, 0x03, 0x2c, 0x01]))).toMatchObject({
      chipId: 0x0001,
      chipLabel: 'HK64S8x Writer',
      hwMajor: 1,
      hwMinor: 0,
      firmwareVersion: '1.0',
      state: 1,
      mtpSizeBytes: 2048,
      maxBreakpoints: 3,
      maxPayloadLength: 300
    });
  });

  it('formats TX/RX protocol logs with command names, payload length, status, data, and CRC', () => {
    expect(
      formatFlashFrameLog('TX', FLASH_COMMANDS.CMD_OPTION_READ, buildOptionReadPayload(0, 11), undefined, {
        at: null
      })
    ).toBe('TX CMD_OPTION_READ cmd=0x41 len=4 payload=00000B00 crc=0x997D');
    expect(
      formatFlashFrameLog('RX', 0xc1, Uint8Array.from([0x00, 0xaa, 0x55]), FLASH_COMMANDS.CMD_OPTION_READ, {
        at: null
      })
    ).toBe('RX RSP_OPTION_READ cmd=0xC1 len=3 status=ACK_SUCCESS data=AA55 crc=0x2A28');
    expect(
      formatFlashFrameLog('RX', 0xc1, Uint8Array.from([0x05]), FLASH_COMMANDS.CMD_OPTION_READ, {
        at: null,
        elapsedMs: 12
      })
    ).toBe('RX RSP_OPTION_READ cmd=0xC1 len=1 status=ERR_ADDRESS_OUT_OF_RANGE data=- crc=0xDF43 elapsed=12ms');
  });

  it('prefixes flash logs with a local wall-clock timestamp by default', () => {
    const stamped = formatFlashFrameLog(
      'TX',
      FLASH_COMMANDS.CMD_OPTION_READ,
      buildOptionReadPayload(0, 11),
      undefined,
      { at: new Date(2026, 6, 16, 10, 35, 7, 42) }
    );
    expect(stamped.startsWith('[10:35:07.042] TX CMD_OPTION_READ')).toBe(true);
  });
});

function fromHex(value: string): Uint8Array {
  const bytes = value.match(/.{1,2}/g)?.map((byte) => Number.parseInt(byte, 16)) ?? [];
  return Uint8Array.from(bytes);
}

function toHex(value: Uint8Array): string {
  return [...value].map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join('');
}
