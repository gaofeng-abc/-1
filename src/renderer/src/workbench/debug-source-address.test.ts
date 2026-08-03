import { describe, expect, it } from 'vitest';
import { resolveSourceLineAddress, resolveSourceLineBreakpoint } from './debug-source-address';

describe('debug source address', () => {
  const sourceMap = [
    {
      address: 0x0120,
      sourceName: 'src/main.c',
      line: 10,
      text: 'MOV A, #0x01',
      machineBytes: [0x40, 0x01]
    },
    {
      address: 0x0121,
      sourceName: 'src/main.c',
      line: 10,
      text: 'MOV PA, A',
      machineBytes: [0x74, 0x10]
    },
    {
      address: 0x0200,
      sourceName: 'drivers/main.c',
      line: 10,
      text: 'RET',
      machineBytes: [0xa0, 0x00]
    }
  ];

  it('resolves the first generated MTP address for the active source line', () => {
    expect(resolveSourceLineAddress(sourceMap, 'src/main.c', 10)).toBe(0x0120);
  });

  it('does not confuse files that share a basename', () => {
    expect(resolveSourceLineAddress(sourceMap, 'drivers/main.c', 10)).toBe(0x0200);
  });

  it('returns null when the line has no generated code', () => {
    expect(resolveSourceLineAddress(sourceMap, 'src/main.c', 99)).toBeNull();
  });

  it('rejects lines above the first and below the last executable line', () => {
    expect(resolveSourceLineBreakpoint(sourceMap, 'src/main.c', 9)).toBeNull();
    expect(resolveSourceLineBreakpoint(sourceMap, 'src/main.c', 11)).toBeNull();
  });

  it('resolves a gap only when it is inside the executable source range', () => {
    const sourceMapWithGap = [
      ...sourceMap,
      {
        address: 0x0130,
        sourceName: 'src/main.c',
        line: 12,
        text: 'RET',
        machineBytes: [0xa0, 0x00]
      }
    ];

    expect(resolveSourceLineBreakpoint(sourceMapWithGap, 'src/main.c', 11)).toEqual({
      address: 0x0130,
      line: 12,
      exact: false
    });
  });
});
