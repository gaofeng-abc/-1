import { describe, expect, it } from 'vitest';
import { optimizeGeneratedAsm } from './asm-optimizer';

describe('generated ASM optimizer', () => {
  it('reduces generated zero stores and fall-through jumps in size mode', () => {
    const result = optimizeGeneratedAsm(
      '    MOV A, #0x00\n    MOV PA, A\n    JMP finished\nfinished:\n    STOP\nEND\n',
      'size'
    );

    expect(result.asm).toContain('    CLR PA');
    expect(result.asm).not.toContain('MOV A, #0x00');
    expect(result.asm).not.toContain('JMP finished');
    expect(result.applied).toContain('folded zero store to CLR');
    expect(result.applied).toContain('removed jump to immediately following label');
  });

  it('threads unconditional generated jump targets in speed mode', () => {
    const result = optimizeGeneratedAsm(
      'start:\n    JMP relay\nrelay:\n    JMP target\ntarget:\n    STOP\nEND\n',
      'speed'
    );

    expect(result.asm).toContain('    JMP target');
    expect(result.asm).not.toContain('    JMP relay');
    expect(result.applied).toContain('threaded unconditional jump target');
  });
});
