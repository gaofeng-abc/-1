import type { FlashBytes } from './flash-protocol';

export interface DebugReadState {
  ok: true;
  status: number;
  pc?: number;
  sfrBaseAddress: 0x00;
  sramBaseAddress: 0x80;
  sfr: FlashBytes;
  sram: FlashBytes;
  warning?: string;
}

export interface DebugStateParseError {
  ok: false;
  error: 'DEBUG_STATE_LENGTH_INVALID';
  message: string;
}

export type BreakpointStopPayload =
  | {
      ok: true;
      status: 0;
      address: number | null;
    }
  | {
      ok: false;
      status: number;
      error: 'DEBUG_BREAKPOINT_STATUS_FAILED';
      message: string;
    };

export function parseDebugReadStatePayload(payload: FlashBytes): DebugReadState | DebugStateParseError {
  if (payload.length === 259) {
    return {
      ok: true,
      status: payload[0],
      pc: readLittleEndianWord(payload, 1),
      sfrBaseAddress: 0x00,
      sramBaseAddress: 0x80,
      sfr: payload.slice(3, 131),
      sram: payload.slice(131, 259)
    };
  }

  if (payload.length === 258) {
    return {
      ok: true,
      status: 0,
      pc: readLittleEndianWord(payload, 0),
      sfrBaseAddress: 0x00,
      sramBaseAddress: 0x80,
      sfr: payload.slice(2, 130),
      sram: payload.slice(130, 258)
    };
  }

  if (payload.length === 257) {
    return {
      ok: true,
      status: payload[0],
      sfrBaseAddress: 0x00,
      sramBaseAddress: 0x80,
      sfr: payload.slice(1, 129),
      sram: payload.slice(129, 257)
    };
  }

  if (payload.length === 256) {
    return {
      ok: true,
      status: 0,
      sfrBaseAddress: 0x00,
      sramBaseAddress: 0x80,
      sfr: payload.slice(0, 128),
      sram: payload.slice(128, 256)
    };
  }

  if (payload.length === 255) {
    return {
      ok: true,
      status: 0,
      sfrBaseAddress: 0x00,
      sramBaseAddress: 0x80,
      sfr: payload.slice(0, 127),
      sram: payload.slice(127, 255),
      warning: 'Legacy debug state payload has 127 SFR bytes.'
    };
  }

  return {
    ok: false,
    error: 'DEBUG_STATE_LENGTH_INVALID',
    message: `Expected 255, 256, 257, 258, or 259 bytes for debug state, got ${payload.length}.`
  };
}

export function parseBreakpointStopPayload(payload: FlashBytes): BreakpointStopPayload {
  const status = payload[0] ?? 0xff;
  if (status !== 0) {
    return {
      ok: false,
      status,
      error: 'DEBUG_BREAKPOINT_STATUS_FAILED',
      message: `Breakpoint stop report returned status 0x${status.toString(16).toUpperCase().padStart(2, '0')}.`
    };
  }

  const address = payload.length >= 3 ? payload[1] | (payload[2] << 8) : null;

  return {
    ok: true,
    status: 0,
    address
  };
}

function readLittleEndianWord(payload: FlashBytes, offset: number): number {
  return ((payload[offset] ?? 0) | ((payload[offset + 1] ?? 0) << 8)) & 0xffff;
}
