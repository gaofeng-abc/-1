import { describe, expect, it } from 'vitest';
import { assembleAsm, mergeAsmResults } from './asm-assembler';

describe('HK ASM assembler', () => {
  it('relocates ORG addresses and merges multiple source units without overwriting bytes', () => {
    const first = assembleAsm('ORG 0\nMOV A,#0x11\nEND\n', { sourceName: 'first.asm' });
    const second = assembleAsm('ORG 0\nMOV A,#0x22\nEND\n', {
      sourceName: 'second.asm',
      baseAddress: 1
    });
    const merged = mergeAsmResults([first, second], { sourceName: 'project' });

    expect(first.diagnostics).toEqual([]);
    expect(second.diagnostics).toEqual([]);
    expect(merged.diagnostics).toEqual([]);
    expect(merged.words.map((word) => word.address)).toEqual([0, 1]);
    expect(Array.from(merged.binary)).toEqual([0x11, 0x72, 0x22, 0x72]);
  });

  it('reports overlap when two relocated units claim the same byte address', () => {
    const first = assembleAsm('ORG 0\nNOP\nEND\n', { sourceName: 'first.asm' });
    const second = assembleAsm('ORG 0\nRET\nEND\n', { sourceName: 'second.asm' });
    const merged = mergeAsmResults([first, second], { sourceName: 'project' });

    expect(merged.diagnostics).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'ASM_CODE_OVERLAP',
      sourceName: 'second.asm'
    }));
  });

  it('reports duplicate labels while preserving both symbol locations in the map', () => {
    const first = assembleAsm('ORG 0\nfirst:\nNOP\nEND\n', { sourceName: 'first.asm' });
    const second = assembleAsm('ORG 1\nfirst:\nRET\nEND\n', { sourceName: 'second.asm' });
    const merged = mergeAsmResults([first, second], { sourceName: 'project' });

    expect(merged.diagnostics).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'ASM_SYMBOL_DUPLICATE',
      sourceName: 'second.asm'
    }));
    expect(merged.symbols.first).toBeDefined();
    expect(merged.symbols['second.asm::first']).toBeDefined();
  });

  it('does not confuse accumulator A with a case-sensitive user symbol named a', () => {
    const result = assembleAsm(
      `a EQU 0x80
       ORG 0x0000
       MOV A, #0x01
       MOV a, A
       MOV A, a
       END`,
      { sourceName: 'accumulator-symbol.asm' }
    );

    expect(result.diagnostics).toEqual([]);
  });

  it('honors the project label case-sensitivity setting', () => {
    const result = assembleAsm(
      `VALUE EQU 0x2A
       ORG 0
       MOV A,#value
       END`,
      { sourceName: 'case-insensitive.asm', labelsCaseSensitive: false }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.symbols.value).toMatchObject({ value: 0x2a, kind: 'equ' });
    expect(result.words[0]?.value).toBe(0x722a);
  });

  it('assembles labels, ORG, EQU, DB/DW, and documented instructions', () => {
    const result = assembleAsm(
      `VALUE EQU 0x12
       ORG 0x0000
start:
       NOP
       OR A,#VALUE
       CALL done
       DB 0xAA, 0x55
done:
       RET
       DW 0x1234
       END`,
      { sourceName: 'main.asm' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.symbols).toMatchObject({
      VALUE: { value: 0x12, kind: 'equ' },
      start: { value: 0x0000, kind: 'label' },
      done: { value: 0x0004, kind: 'label' }
    });
    expect(result.words).toEqual([
      { address: 0x0000, value: 0x0000, sourceName: 'main.asm', sourceLine: 4 },
      { address: 0x0001, value: 0x4012, sourceName: 'main.asm', sourceLine: 5 },
      { address: 0x0002, value: 0xe004, sourceName: 'main.asm', sourceLine: 6 },
      { address: 0x0004, value: 0xa000, sourceName: 'main.asm', sourceLine: 9 },
      { address: 0x0005, value: 0x1234, sourceName: 'main.asm', sourceLine: 10 }
    ]);
    expect([...result.binary]).toEqual([
      0x00, 0x00,
      0x12, 0x40,
      0x04, 0xe0,
      0xaa, 0x55,
      0x00, 0xa0,
      0x34, 0x12
    ]);
    expect(result.hex).toContain(':0100000000FF');
    expect(result.map).toContain('done LABEL 0x0004');
    expect(result.lst).toContain('0001 4012 OR A,#VALUE');
    expect(result.sym).toContain('VALUE=0x0012');
  });

  it('reports unknown instructions with line and column information', () => {
    const result = assembleAsm('ORG 0\nLOAD A,#1\nEND', { sourceName: 'bad.asm' });

    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'ASM_INSTRUCTION_UNKNOWN',
      message: 'Unsupported instruction or directive: LOAD A,#1',
      sourceName: 'bad.asm',
      line: 2,
      column: 1
    });
  });

  it('reports invalid DB operands with column information', () => {
    const result = assembleAsm('ORG 0\n    DB 0x1FF\nEND', { sourceName: 'bad-db.asm' });

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'ASM_BYTE_INVALID',
        message: 'Invalid byte value 0x1FF.',
        sourceName: 'bad-db.asm',
        line: 2,
        column: 8
      })
    );
  });

  it('points DB diagnostics at the failing operand when multiple values are present', () => {
    const result = assembleAsm('ORG 0\nDB 0x01, 0x1FF, 0x02\nEND', { sourceName: 'bad-db-multi.asm' });

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'ASM_BYTE_INVALID',
        message: 'Invalid byte value 0x1FF.',
        sourceName: 'bad-db-multi.asm',
        line: 2,
        column: 10
      })
    );
  });

  it('points MOV diagnostics at the failing source operand', () => {
    const result = assembleAsm('ORG 0\nMOV A,#0x1FF\nEND', { sourceName: 'bad-mov.asm' });

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'ASM_OPERAND_RANGE',
        message: 'Operand 0x1FF is outside r8 range.',
        sourceName: 'bad-mov.asm',
        line: 2,
        column: 7
      })
    );
  });

  it('encodes documented MOV instructions emitted by the C frontend', () => {
    const result = assembleAsm(
      `R0 EQU 0x20
       ORG 0
       MOV A,#0x12
       MOV R0,A
       MOV A,R0
done:
       RET
       END`,
      { sourceName: 'generated.asm' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.symbols.done).toMatchObject({ value: 3, kind: 'label' });
    expect(result.words.map((word) => word.value)).toEqual([0x7212, 0x7120, 0x7020, 0xa000]);
  });

  it('encodes documented register-source arithmetic and bitwise instructions', () => {
    const result = assembleAsm(
      `R0 EQU 0x20
       ORG 0
       ADDR A,R0
       SUBR A,R0
       ANDR A,R0
       ORR A,R0
       XORR A,R0
       END`,
      { sourceName: 'generated.asm' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.words.map((word) => word.value)).toEqual([0x1220, 0x2220, 0x3220, 0x4220, 0x4520]);
  });

  it('encodes documented bit, shift, and skip register instructions', () => {
    const result = assembleAsm(
      `R0 EQU 0x80
       ORG 0
       RLR R0
       RRR R0
       DECSZR R0
       BSET R0,5
       BCLR R0,5
       BTSZ R0,5
       BTSNZ R0,5
       END`,
      { sourceName: 'generated.asm' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.words.map((word) => word.value)).toEqual([
      0x6380,
      0x6780,
      0x5780,
      0x5d80,
      0x4d80,
      0x7d80,
      0x9d80
    ]);
  });

  it('encodes TABL/TABH and DB string lookup table bytes', () => {
    const result = assembleAsm(
      `ORG 0x0100
       MOV A,#table
       TABL
       TABH
       ORG 0x0102
table:
       DB "ABC"
       DB 'D','E'
       END`,
      { sourceName: 'lookup.asm' }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.words.slice(0, 3).map((word) => word.value)).toEqual([0x7202, 0xa600, 0xa700]);
    expect(result.binary[0x0102 * 2]).toBe(0x41);
    expect(result.binary[0x0102 * 2 + 1]).toBe(0x42);
    expect(result.binary[0x0103 * 2]).toBe(0x43);
    expect(result.binary[0x0103 * 2 + 1]).toBe(0x00);
    expect(result.binary[0x0104 * 2]).toBe(0x44);
    expect(result.binary[0x0104 * 2 + 1]).toBe(0x45);
  });

  it('allows ADD A,#label to use a table label low byte but still rejects large numeric immediates', () => {
    const lowByteResult = assembleAsm(
      `ORG 0x0100
       ADD A,#table
       ORG 0x0123
table:
       DB 1
       END`,
      { sourceName: 'table-low-byte.asm' }
    );
    expect(lowByteResult.diagnostics).toEqual([]);
    expect(lowByteResult.words[0]?.value).toBe(0x1023);

    const numericResult = assembleAsm('ORG 0\nADD A,#0x123\nEND', { sourceName: 'bad-immediate.asm' });
    expect(numericResult.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'error',
        code: 'ASM_OPERAND_RANGE',
        message: 'Operand 0x123 is outside k8 range.'
      })
    );
  });

  it('warns when a lookup table label is loaded from a different page', () => {
    const result = assembleAsm(
      `ORG 0
       MOV A,#table
       TABL
       ORG 0x0102
table:
       DB 1
       END`,
      { sourceName: 'cross-page-table.asm' }
    );

    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        severity: 'warning',
        code: 'ASM_TABLE_PAGE_MISMATCH',
        message: 'Table label table is on page 0x01 but the lookup address load is on page 0x00; keep TABL/TABH lookup code and DB table in the same page.'
      })
    );
  });

  it('reports address overflow for CALL/JMP operands over 10 bits', () => {
    const result = assembleAsm('ORG 0\nCALL 0x500\nEND', { sourceName: 'bad.asm' });

    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'ASM_OPERAND_RANGE',
      message: 'Operand 0x500 is outside k10 range.',
      sourceName: 'bad.asm',
      line: 2,
      column: 6
    });
  });

  it('expands INCLUDE files and records source mappings for generated words', () => {
    const result = assembleAsm(
      `ORG 0
       INCLUDE "defs.inc"
       JMP done
done:
       RET
       END`,
      {
        sourceName: 'main.asm',
        resolveInclude: (includePath) => {
          if (includePath === 'defs.inc') return 'VALUE EQU 0x12\nNOP\nOR A,#VALUE\n';
          return null;
        }
      }
    );

    expect(result.diagnostics).toEqual([]);
    expect(result.words).toEqual([
      { address: 0x0000, value: 0x0000, sourceName: 'defs.inc', sourceLine: 2 },
      { address: 0x0001, value: 0x4012, sourceName: 'defs.inc', sourceLine: 3 },
      { address: 0x0002, value: 0xc003, sourceName: 'main.asm', sourceLine: 3 },
      { address: 0x0003, value: 0xa000, sourceName: 'main.asm', sourceLine: 5 }
    ]);
    expect(result.sourceMap).toEqual([
      { address: 0x0000, sourceName: 'defs.inc', line: 2, text: 'NOP', machineBytes: [0x00, 0x00] },
      { address: 0x0001, sourceName: 'defs.inc', line: 3, text: 'OR A,#VALUE', machineBytes: [0x40, 0x12] },
      { address: 0x0002, sourceName: 'main.asm', line: 3, text: 'JMP done', machineBytes: [0xc0, 0x03] },
      { address: 0x0003, sourceName: 'main.asm', line: 5, text: 'RET', machineBytes: [0xa0, 0x00] }
    ]);
  });

  it('reports code address overflow against the selected MCU MTP range', () => {
    const result = assembleAsm(
      `ORG 0x03FF
       NOP
       RET
       END`,
      {
        sourceName: 'overflow.asm',
        codeRange: { start: 0x0000, end: 0x03ff }
      }
    );

    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'ASM_CODE_ADDRESS_RANGE',
      message: 'Instruction at MTP word address 0x0400 is outside code range 0x0000..0x03FF.',
      sourceName: 'overflow.asm',
      line: 3,
      column: 8
    });
  });
});
