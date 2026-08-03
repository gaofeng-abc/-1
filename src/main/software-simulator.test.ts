import { describe, expect, it } from 'vitest';
import { assembleAsm } from '../shared/compiler/asm-assembler';
import { SoftwareSimulator } from './software-simulator';

describe('SoftwareSimulator', () => {
  it('executes MOV, register arithmetic, SRAM/SFR writes, and RET', () => {
    const assembled = assembleAsm(
      `ORG 0x0000
       MOV A, #0x12
       MOV 0x80, A
       MOV A, #0x03
       ADDR A, 0x80
       MOV 0x10, A
       RET
       END`,
      { sourceName: 'sim.asm' }
    );
    expect(assembled.diagnostics).toEqual([]);

    const simulator = new SoftwareSimulator(assembled.binary);
    const firstStep = simulator.step();
    expect(firstStep).toMatchObject({
      ok: true,
      pcBefore: 0,
      pcAfter: 1,
      word: 0x7212
    });
    expect(simulator.snapshot()).toMatchObject({
      pc: 1,
      accumulator: 0x12,
      halted: false
    });

    const run = simulator.runUntilStop();
    const snapshot = simulator.snapshot();

    expect(run).toMatchObject({
      ok: true,
      reason: 'halted',
      steps: 5
    });
    expect(snapshot.halted).toBe(true);
    expect(snapshot.sram[0]).toBe(0x12);
    expect(snapshot.sfr[0x10]).toBe(0x15);
  });

  it('stops before executing an instruction at a configured breakpoint', () => {
    const assembled = assembleAsm(
      `ORG 0x0000
       MOV A, #0x12
       MOV 0x80, A
       MOV A, #0x34
       MOV 0x80, A
       RET
       END`,
      { sourceName: 'breakpoint.asm' }
    );
    expect(assembled.diagnostics).toEqual([]);

    const simulator = new SoftwareSimulator(assembled.binary);
    const run = simulator.runUntilStop({ breakpoints: [2] });
    const snapshot = simulator.snapshot();

    expect(run).toMatchObject({
      ok: true,
      reason: 'breakpoint',
      address: 2,
      steps: 2
    });
    expect(snapshot.pc).toBe(2);
    expect(snapshot.sram[0]).toBe(0x12);
    expect(snapshot.halted).toBe(false);
  });

  it('executes generated shift loops and bit skip instructions', () => {
    const assembled = assembleAsm(
      `ORG 0x0000
       MOV A, #0x01
       MOV 0x80, A
       MOV A, #0x03
       MOV 0x81, A
loop:
       RLR 0x80
       DECSZR 0x81
       JMP loop
       BSET 0x10,5
       BTSNZ 0x10,5
       JMP failed
       RRR 0x80
       RET
failed:
       STOP
       END`,
      { sourceName: 'shift-sim.asm' }
    );
    expect(assembled.diagnostics).toEqual([]);

    const simulator = new SoftwareSimulator(assembled.binary);
    const run = simulator.runUntilStop();
    const snapshot = simulator.snapshot();

    expect(run).toMatchObject({
      ok: true,
      reason: 'halted'
    });
    expect(snapshot.sram[0]).toBe(0x04);
    expect(snapshot.sram[1]).toBe(0x00);
    expect(snapshot.sfr[0x10]).toBe(0x20);
  });

  it('executes SZ and SZR skip instructions', () => {
    const assembled = assembleAsm(
      `ORG 0x0000
       MOV A, #0x00
       MOV 0x80, A
       SZ 0x80
       JMP failed
       MOV A, #0x12
       SZR 0x80
       JMP failed
       MOV 0x10, A
       RET
failed:
       STOP
       END`,
      { sourceName: 'skip-sim.asm' }
    );
    expect(assembled.diagnostics).toEqual([]);

    const simulator = new SoftwareSimulator(assembled.binary);
    const run = simulator.runUntilStop();
    const snapshot = simulator.snapshot();

    expect(run).toMatchObject({ ok: true, reason: 'halted' });
    expect(snapshot.accumulator).toBe(0x12);
    expect(snapshot.sfr[0x10]).toBe(0x12);
  });
});
