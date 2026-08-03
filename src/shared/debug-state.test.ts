import { describe, expect, it } from 'vitest';
import {
  parseBreakpointStopPayload,
  parseDebugReadStatePayload
} from './debug-state';

describe('debug state protocol payloads', () => {
  it('parses a 0x88 business payload with 128 SFR bytes and 128 SRAM bytes', () => {
    const sfr = Uint8Array.from({ length: 128 }, (_value, index) => index);
    const sram = Uint8Array.from({ length: 128 }, (_value, index) => 0x80 + index);
    const result = parseDebugReadStatePayload(Uint8Array.from([...sfr, ...sram]));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.status).toBe(0);
    expect(result.sfrBaseAddress).toBe(0x00);
    expect(result.sramBaseAddress).toBe(0x80);
    expect([...result.sfr.slice(0, 4)]).toEqual([0, 1, 2, 3]);
    expect([...result.sram.slice(0, 4)]).toEqual([0x80, 0x81, 0x82, 0x83]);
    expect(result.warning).toBeUndefined();
  });

  it('accepts 0x88 wire payloads that still include the leading status byte', () => {
    const sfr = Uint8Array.from({ length: 128 }, () => 0x11);
    const sram = Uint8Array.from({ length: 128 }, () => 0x22);
    const result = parseDebugReadStatePayload(Uint8Array.from([0x00, ...sfr, ...sram]));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.status).toBe(0);
    expect(result.sfr).toHaveLength(128);
    expect(result.sram).toHaveLength(128);
  });

  it('accepts 0x88 payloads with a little-endian PC before SFR and SRAM bytes', () => {
    const sfr = Uint8Array.from({ length: 128 }, () => 0x33);
    const sram = Uint8Array.from({ length: 128 }, () => 0x44);
    const withStatus = parseDebugReadStatePayload(Uint8Array.from([0x00, 0x34, 0x12, ...sfr, ...sram]));
    const withoutStatus = parseDebugReadStatePayload(Uint8Array.from([0x78, 0x56, ...sfr, ...sram]));

    expect(withStatus).toMatchObject({
      ok: true,
      status: 0,
      pc: 0x1234
    });
    expect(withStatus.ok && withStatus.sfr).toHaveLength(128);
    expect(withStatus.ok && withStatus.sram).toHaveLength(128);
    expect(withoutStatus).toMatchObject({
      ok: true,
      status: 0,
      pc: 0x5678
    });
  });

  it('accepts the legacy 255-byte 0x88 payload with a compatibility warning', () => {
    const result = parseDebugReadStatePayload(Uint8Array.from({ length: 255 }, (_value, index) => index));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.sfr).toHaveLength(127);
    expect(result.sram).toHaveLength(128);
    expect(result.warning).toBe('Legacy debug state payload has 127 SFR bytes.');
  });

  it('rejects unsupported 0x88 payload lengths', () => {
    const result = parseDebugReadStatePayload(Uint8Array.from([0x00, 0x01]));

    expect(result).toEqual({
      ok: false,
      error: 'DEBUG_STATE_LENGTH_INVALID',
      message: 'Expected 255, 256, 257, 258, or 259 bytes for debug state, got 2.'
    });
  });

  it('parses 0x89 breakpoint stop payloads with optional little-endian PC', () => {
    expect(parseBreakpointStopPayload(Uint8Array.from([0x00, 0x34, 0x12]))).toEqual({
      ok: true,
      status: 0,
      address: 0x1234
    });

    expect(parseBreakpointStopPayload(Uint8Array.from([0x00]))).toEqual({
      ok: true,
      status: 0,
      address: null
    });
  });

  it('rejects 0x89 breakpoint reports with non-success status codes', () => {
    expect(parseBreakpointStopPayload(Uint8Array.from([0x06, 0x34, 0x12]))).toEqual({
      ok: false,
      status: 0x06,
      error: 'DEBUG_BREAKPOINT_STATUS_FAILED',
      message: 'Breakpoint stop report returned status 0x06.'
    });
  });
});
