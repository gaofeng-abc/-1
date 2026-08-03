import { describe, expect, it } from 'vitest';
import {
  CANNOT_EVALUATE,
  buildCodeWordRows,
  buildDebugVariableRows,
  buildMemoryHexRows,
  buildRegisterTreeRows,
  buildWatchRows,
  collectDebugVariableSymbols,
  evaluateWatchExpression,
  formatMemoryDumpAddress,
  formatMemoryHexLine,
  formatRegisterTreeProperty,
  formatRegisterTreeValue,
  normalizeWatchExpression,
  parseMemoryAddressInput,
  resolveMemoryViewBase
} from './debug-windows-model';

const sampleRegisters = [
  { name: 'STATUS', addressInt: 0x04, kind: 'SFR' },
  { name: 'PA_PIO', addressInt: 0x10, kind: 'SFR' },
  { name: 'PA_POE', addressInt: 0x11, kind: 'SFR' },
  { name: 'GP0', addressInt: 0x80, kind: 'GPR' }
];

describe('debug windows helpers', () => {
  it('formats register Property/Value like the ASM IDE tree', () => {
    expect(formatRegisterTreeProperty(0x10, 'PA_PIO')).toBe('0x10 PA_PIO');
    expect(formatRegisterTreeValue(0x3f)).toBe('0x3F 00111111');
  });

  it('formats memory dump addresses with 8 hex digits like the ASM IDE', () => {
    expect(formatMemoryDumpAddress(0x80)).toBe('0x00000080');
    expect(formatMemoryDumpAddress(0x0120)).toBe('0x00000120');
  });

  it('builds SFR-only register rows with change highlighting', () => {
    const sfrBytes = Array.from({ length: 0x20 }, () => 0);
    sfrBytes[0x10] = 0x01;
    const previous = [...sfrBytes];
    previous[0x10] = 0x00;

    const rows = buildRegisterTreeRows(sampleRegisters, sfrBytes, previous);

    expect(rows.map((row) => row.name)).toEqual(['STATUS', 'PA_PIO', 'PA_POE']);
    expect(rows.find((row) => row.name === 'PA_PIO')).toMatchObject({
      property: '0x10 PA_PIO',
      value: '0x01 00000001',
      changed: true
    });
    expect(rows.find((row) => row.name === 'STATUS')?.value).toBe('0x00 00000000');
  });

  it('shows cannot evaluate when SFR snapshot is missing a byte', () => {
    const rows = buildRegisterTreeRows(sampleRegisters, [], []);
    expect(rows.every((row) => row.value === CANNOT_EVALUATE)).toBe(true);
  });

  it('parses memory address input and resolves locked vs PC follow', () => {
    expect(parseMemoryAddressInput('80')).toBe(0x0080);
    expect(parseMemoryAddressInput('0x0120')).toBe(0x0120);

    expect(
      resolveMemoryViewBase({
        region: 'code',
        addressInput: '0x0000',
        locked: false,
        cursorAddress: 0x0120
      })
    ).toBe(0x0120);

    expect(
      resolveMemoryViewBase({
        region: 'code',
        addressInput: '0x0100',
        locked: true,
        cursorAddress: 0x0120
      })
    ).toBe(0x0100);
  });

  it('builds Keil-style memory hex rows from a region snapshot', () => {
    const bytes = Array.from({ length: 32 }, (_value, index) => index & 0xff);
    const previous = [...bytes];
    previous[1] = 0xff;

    const rows = buildMemoryHexRows({
      bytes,
      previousBytes: previous,
      regionBase: 0x80,
      viewBase: 0x80,
      bytesPerRow: 16,
      maxRows: 2
    });

    expect(rows).toHaveLength(2);
    expect(formatMemoryHexLine(rows[0]!)).toBe(
      '0x00000080: 00 01 02 03 04 05 06 07 08 09 0A 0B 0C 0D 0E 0F'
    );
    expect(rows[0]?.changedFlags[1]).toBe(true);
  });

  it('packs little-endian program bytes into ASM IDE code-window words', () => {
    const rows = buildCodeWordRows({
      bytes: [0x80, 0x33, 0x82, 0x33, 0x84, 0x33, 0x31, 0x72],
      viewAddress: 0x0000,
      wordsPerRow: 4,
      maxRows: 1
    });

    expect(rows).toEqual([{ address: 0x0000, words: [0x3380, 0x3382, 0x3384, 0x7231] }]);
  });

  it('evaluates watch expressions for PC, SFR names, and unknowns', () => {
    const sfrBytes = Array.from({ length: 0x20 }, () => 0);
    sfrBytes[0x10] = 0xa5;

    expect(
      evaluateWatchExpression('PC', {
        registers: sampleRegisters,
        sfrBytes,
        cursorAddress: 0x0120
      })
    ).toEqual({ name: 'PC', value: '0x0120', type: 'word', known: true });

    expect(
      evaluateWatchExpression('PA_PIO', {
        registers: sampleRegisters,
        sfrBytes,
        cursorAddress: 0x0120
      })
    ).toEqual({ name: 'PA_PIO', value: '0xA5', type: 'uchar', known: true });

    expect(
      evaluateWatchExpression('NO_SUCH_REG', {
        registers: sampleRegisters,
        sfrBytes,
        cursorAddress: null
      })
    ).toEqual({
      name: 'NO_SUCH_REG',
      value: CANNOT_EVALUATE,
      type: 'uchar',
      known: false
    });

    expect(
      evaluateWatchExpression('STATUS', {
        registers: sampleRegisters,
        sfrBytes: [],
        cursorAddress: null,
        enableRegisterWatch: false
      }).value
    ).toBe(CANNOT_EVALUATE);
  });

  it('builds watch rows and normalizes expression input', () => {
    expect(normalizeWatchExpression('  PA_PIO  ')).toBe('PA_PIO');
    expect(normalizeWatchExpression('   ')).toBeNull();

    const rows = buildWatchRows(['PC', 'PA_PIO'], {
      registers: sampleRegisters,
      sfrBytes: Array.from({ length: 0x20 }, () => 0x11),
      cursorAddress: 0x0001
    });

    expect(rows).toHaveLength(2);
    expect(rows[0]?.known).toBe(true);
    expect(rows[1]?.value).toBe('0x11');
  });

  it('reads compiler variable symbols from SRAM and marks changed values', () => {
    const symbols = collectDebugVariableSymbols([
      {
        symbolRefs: [
          { name: 'main.led', kind: 'variable', address: 0x80, size: 1, typeName: 'unsigned char' },
          { name: 'globalWord', kind: 'variable', address: 0x81, size: 2, typeName: 'unsigned int' },
          { name: 'main.led', kind: 'variable', address: 0x80, size: 1, typeName: 'unsigned char' }
        ]
      }
    ]);
    const rows = buildDebugVariableRows({
      symbols,
      sfrBytes: [],
      sramBytes: [0x05, 0x34, 0x12],
      previousSramBytes: [0x01, 0x34, 0x11]
    });

    expect(symbols).toHaveLength(2);
    expect(rows).toEqual([
      expect.objectContaining({ name: 'main.led', value: '0x05', changed: true }),
      expect.objectContaining({ name: 'globalWord', value: '0x1234', changed: true })
    ]);
  });
});
