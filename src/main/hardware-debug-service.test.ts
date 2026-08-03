import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FLASH_COMMANDS } from '../shared/flash-protocol';
import type { FlashTransport, FlashTransportReadResult } from '../shared/flash-service';
import { createProjectOnDisk, saveProjectToFile } from './project-service';
import { HardwareDebugService } from './hardware-debug-service';
import { buildProject } from './build-service';
import type { SerialPortAdapter } from './serial-flash-transport';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-debug-'));
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

class MemoryTransport implements FlashTransport {
  readonly writes: Uint8Array[] = [];
  readonly clearCount: number[] = [];
  closeCount = 0;
  private readonly reads: FlashTransportReadResult[];

  constructor(reads: FlashTransportReadResult[]) {
    this.reads = [...reads];
  }

  async clearInput(): Promise<void> {
    this.clearCount.push(this.writes.length);
  }

  async write(data: Uint8Array): Promise<void> {
    this.writes.push(data);
  }

  async readFrame(): Promise<FlashTransportReadResult> {
    return this.reads.shift() ?? { ok: false, error: 'TIMEOUT' };
  }

  async close(): Promise<void> {
    this.closeCount += 1;
  }
}

async function pollSoftwareUntilStopped(
  service: HardwareDebugService,
  maxPolls = 1_000
): Promise<Awaited<ReturnType<HardwareDebugService['pollBreakpointStop']>>> {
  let result = await service.pollBreakpointStop();
  for (let poll = 0; poll < maxPolls && result.ok && result.status === 'Running'; poll += 1) {
    result = await service.pollBreakpointStop();
  }
  return result;
}

describe('HardwareDebugService', () => {
  it('keeps one debug transport alive across enter, breakpoint, run, poll, and exit', async () => {
    const created = await createProjectOnDisk(tempRoot, 'DebugSession');
    const initialSfr = bytes(128, 0x10);
    const initialSram = bytes(128, 0x80);
    const stoppedSfr = bytes(128, 0x20);
    const stoppedSram = bytes(128, 0xa0);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEBUG_ENTER),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [...initialSfr, ...initialSram]),
      ack(FLASH_COMMANDS.CMD_BREAKPOINT_SET),
      ack(FLASH_COMMANDS.CMD_ICE_RUN),
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEVICE_RESET, payload: Uint8Array.from([0x00]) } },
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEBUG_BREAKPOINT_STOP, payload: Uint8Array.from([0x00, 0x34, 0x12]) } },
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [...stoppedSfr, ...stoppedSram]),
      ack(FLASH_COMMANDS.CMD_DEBUG_EXIT)
    ]);
    const service = new HardwareDebugService({
      createTransport: () => transport
    });

    const entered = await service.enter(created.projectPath);
    const breakpoint = await service.setBreakpoint(0x1234);
    const running = await service.run();
    const stopped = await service.pollBreakpointStop();
    const exited = await service.exit();

    expect(entered).toMatchObject({
      ok: true,
      code: 'DEBUG_ENTERED',
      status: 'Stopped',
      sfr: [...initialSfr],
      sram: [...initialSram]
    });
    expect(breakpoint).toMatchObject({
      ok: true,
      code: 'DEBUG_BREAKPOINT_SET',
      address: 0x1234
    });
    expect(running).toMatchObject({
      ok: true,
      code: 'DEBUG_RUNNING',
      status: 'Running'
    });
    expect(stopped).toMatchObject({
      ok: true,
      code: 'DEBUG_BREAKPOINT_STOPPED',
      status: 'Breakpoint stopped',
      address: 0x1234,
      sfr: [...stoppedSfr],
      sram: [...stoppedSram]
    });
    expect(exited).toMatchObject({
      ok: true,
      code: 'DEBUG_EXITED',
      status: 'Stopped'
    });
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEBUG_ENTER,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_BREAKPOINT_SET,
      FLASH_COMMANDS.CMD_ICE_RUN,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_DEBUG_EXIT
    ]);
    expect(transport.closeCount).toBe(1);
  });

  it('steps one hardware instruction and refreshes PC, SFR, and SRAM state', async () => {
    const created = await createProjectOnDisk(tempRoot, 'StepDebugSession');
    const initialSfr = bytes(128, 0x10);
    const initialSram = bytes(128, 0x80);
    const steppedSfr = bytes(128, 0x30);
    const steppedSram = bytes(128, 0xb0);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEBUG_ENTER),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [0x00, 0x10, ...initialSfr, ...initialSram]),
      ack(FLASH_COMMANDS.CMD_ICE_STEP),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [0x01, 0x10, ...steppedSfr, ...steppedSram])
    ]);
    const service = new HardwareDebugService({
      createTransport: () => transport
    });

    const entered = await service.enter(created.projectPath);
    const stepped = await service.step();

    expect(entered).toMatchObject({
      ok: true,
      code: 'DEBUG_ENTERED',
      address: 0x1000
    });

    expect(stepped).toMatchObject({
      ok: true,
      code: 'DEBUG_STEPPED',
      status: 'Stopped',
      address: 0x1001,
      sfr: [...steppedSfr],
      sram: [...steppedSram]
    });
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEBUG_ENTER,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_ICE_STEP,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE
    ]);
  });

  it('groups real ICE steps by source line when a build source map is available', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SourceStepDebugSession');
    await writeFile(
      join(tempRoot, 'build', `${created.project.name}.sourcemap.json`),
      JSON.stringify([
        {
          address: 0x0000,
          sourceName: 'src/main.c',
          line: 2,
          text: 'MOV A, #0x01',
          machineBytes: [0x01, 0x00],
          diagnosticRefs: [],
          symbolRefs: []
        },
        {
          address: 0x0001,
          sourceName: 'src/main.c',
          line: 2,
          text: 'MOV PA_PIO, A',
          machineBytes: [0x02, 0x00],
          diagnosticRefs: [],
          symbolRefs: []
        },
        {
          address: 0x0002,
          sourceName: 'src/main.c',
          line: 3,
          text: 'JMP loop',
          machineBytes: [0x03, 0x00],
          diagnosticRefs: [],
          symbolRefs: []
        }
      ]),
      'utf8'
    );

    const stateData = (pc: number): number[] => [
      0x00,
      pc & 0xff,
      (pc >> 8) & 0xff,
      ...bytes(128, 0x00),
      ...bytes(128, 0x80)
    ];
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEBUG_ENTER),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, stateData(0x0000)),
      ack(FLASH_COMMANDS.CMD_ICE_STEP),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, stateData(0x0001)),
      ack(FLASH_COMMANDS.CMD_ICE_STEP),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, stateData(0x0002))
    ]);
    const service = new HardwareDebugService({ createTransport: () => transport });

    await service.enter(created.projectPath);
    const stepped = await service.step();

    expect(stepped).toMatchObject({
      ok: true,
      code: 'DEBUG_STEPPED',
      address: 0x0002,
      message: 'Hardware source step executed 2 ICE instruction(s).'
    });
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEBUG_ENTER,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_ICE_STEP,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_ICE_STEP,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE
    ]);
  });

  it('refreshes hardware debug state on demand', async () => {
    const created = await createProjectOnDisk(tempRoot, 'RefreshHardwareDebugSession');
    const initialSfr = bytes(128, 0x10);
    const initialSram = bytes(128, 0x80);
    const refreshedSfr = bytes(128, 0x30);
    const refreshedSram = bytes(128, 0xb0);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEBUG_ENTER),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [0x00, 0x10, ...initialSfr, ...initialSram]),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [0x34, 0x12, ...refreshedSfr, ...refreshedSram])
    ]);
    const service = new HardwareDebugService({
      createTransport: () => transport
    });

    await service.enter(created.projectPath);
    const refreshed = await service.refreshState();

    expect(refreshed).toMatchObject({
      ok: true,
      code: 'DEBUG_STATE_REFRESHED',
      status: 'Stopped',
      address: 0x1234,
      sfr: [...refreshedSfr],
      sram: [...refreshedSram]
    });
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEBUG_ENTER,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE
    ]);
  });

  it('uses a real temporary hardware breakpoint for hardware step-over and restores it', async () => {
    const created = await createProjectOnDisk(tempRoot, 'HardwareStepOver');
    await writeFile(
      join(tempRoot, 'build', `${created.project.name}.sourcemap.json`),
      JSON.stringify([
        {
          address: 0x0000,
          sourceName: 'src/main.c',
          line: 4,
          text: 'CALL delay',
          machineBytes: [0xe0, 0x04],
          diagnosticRefs: [],
          symbolRefs: [],
          asmSourceName: 'build/main.asm'
        },
        {
          address: 0x0001,
          sourceName: 'src/main.c',
          line: 5,
          text: 'PA_PIO = 0x55;',
          machineBytes: [0x72, 0x55],
          diagnosticRefs: [],
          symbolRefs: [],
          asmSourceName: 'build/main.asm'
        }
      ]),
      'utf8'
    );

    const stateData = (pc: number): number[] => [
      0x00,
      pc & 0xff,
      (pc >> 8) & 0xff,
      ...bytes(128, 0x10),
      ...bytes(128, 0x80)
    ];
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEBUG_ENTER),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, stateData(0x0000)),
      ack(FLASH_COMMANDS.CMD_BREAKPOINT_SET),
      ack(FLASH_COMMANDS.CMD_ICE_RUN),
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEBUG_BREAKPOINT_STOP, payload: Uint8Array.from([0x00, 0x01, 0x00]) } },
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, stateData(0x0001)),
      ack(FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR)
    ]);
    const service = new HardwareDebugService({ createTransport: () => transport });

    await service.enter(created.projectPath);
    const running = await service.stepOver();
    const stepped = await service.pollBreakpointStop();

    expect(running).toMatchObject({
      ok: true,
      code: 'DEBUG_RUNNING',
      status: 'Running',
      address: 0x0000
    });
    expect(stepped).toMatchObject({
      ok: true,
      code: 'DEBUG_STEPPED',
      status: 'Stopped',
      address: 0x0001,
      breakpoints: []
    });
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEBUG_ENTER,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_BREAKPOINT_SET,
      FLASH_COMMANDS.CMD_ICE_RUN,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR
    ]);
  });

  it('uses the refreshed debug-state PC when a 0x89 breakpoint report has no address', async () => {
    const created = await createProjectOnDisk(tempRoot, 'BreakpointStopPcFallback');
    const stateSfr = bytes(128, 0x20);
    const stateSram = bytes(128, 0xa0);
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEBUG_ENTER),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [...bytes(128, 0x00), ...bytes(128, 0x80)]),
      ack(FLASH_COMMANDS.CMD_BREAKPOINT_SET),
      ack(FLASH_COMMANDS.CMD_ICE_RUN),
      { ok: true, frame: { command: FLASH_COMMANDS.CMD_DEBUG_BREAKPOINT_STOP, payload: Uint8Array.from([0x00]) } },
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [0x56, 0x34, ...stateSfr, ...stateSram])
    ]);
    const service = new HardwareDebugService({
      createTransport: () => transport
    });

    await service.enter(created.projectPath);
    await service.setBreakpoint(0x1234);
    await service.run();
    const stopped = await service.pollBreakpointStop();

    expect(stopped).toMatchObject({
      ok: true,
      code: 'DEBUG_BREAKPOINT_STOPPED',
      status: 'Breakpoint stopped',
      address: 0x3456,
      sfr: [...stateSfr],
      sram: [...stateSram]
    });
  });

  it('keeps hardware debug running when a breakpoint report has not arrived yet', async () => {
    const created = await createProjectOnDisk(tempRoot, 'HardwarePollPending');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEBUG_ENTER),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [...bytes(128, 0x00), ...bytes(128, 0x80)]),
      ack(FLASH_COMMANDS.CMD_ICE_RUN),
      { ok: false, error: 'TIMEOUT' }
    ]);
    const service = new HardwareDebugService({
      createTransport: () => transport
    });

    await service.enter(created.projectPath);
    await service.run();
    const pending = await service.pollBreakpointStop();

    expect(pending).toMatchObject({
      ok: true,
      code: 'DEBUG_RUNNING',
      status: 'Running',
      silent: true,
      logLines: []
    });
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEBUG_ENTER,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_ICE_RUN
    ]);
  });

  it('steps a software debug session without a serial transport', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareStepDebugSession');
    const service = new HardwareDebugService();

    await service.enter(created.projectPath, { simulator: 'software' });
    const stepped = await service.step();

    expect(stepped).toMatchObject({
      ok: true,
      code: 'DEBUG_STEPPED',
      status: 'Stopped',
      address: 2,
      logLines: ['[sim] Software source step executed 2 instruction(s) from 0x0000.']
    });
    expect(stepped.ok && stepped.sfr?.slice(0, 4)).toEqual([0x00, 0x00, 0x00, 0x00]);
    expect(stepped.ok && stepped.sram?.slice(0, 4)).toEqual([0x00, 0x00, 0x00, 0x00]);
  });

  it('refreshes software debug state without a serial transport', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareRefreshDebugSession');
    const service = new HardwareDebugService();

    await service.enter(created.projectPath, { simulator: 'software' });
    await service.setBreakpoint(0x0001);
    const refreshed = await service.refreshState();

    expect(refreshed).toMatchObject({
      ok: true,
      code: 'DEBUG_STATE_REFRESHED',
      status: 'Stopped',
      address: 0,
      breakpoints: [0x0001],
      logLines: ['[sim] Software debug state refreshed at 0x0000.']
    });
    expect(refreshed.ok && refreshed.sfr?.slice(0, 4)).toEqual([0x00, 0x00, 0x00, 0x00]);
    expect(refreshed.ok && refreshed.sram?.slice(0, 4)).toEqual([0x00, 0x00, 0x00, 0x00]);
  });

  it('steps software instructions from the current build image and advances the PC', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareInstructionDebug');
    created.project.files = [{ path: 'src/main.asm', type: 'asm', role: 'main' }];
    await writeFile(
      join(tempRoot, 'src', 'main.asm'),
      `ORG 0x0000
       MOV A, #0x44
       MOV 0x80, A
       RET
       END`,
      'utf8'
    );
    await saveProjectToFile(created.projectPath, created.project);
    const service = new HardwareDebugService();

    const entered = await service.enter(created.projectPath, { simulator: 'software' });
    const firstStep = await service.step();
    const secondStep = await service.step();

    expect(entered).toMatchObject({
      ok: true,
      code: 'DEBUG_ENTERED',
      address: 0
    });
    expect(firstStep).toMatchObject({
      ok: true,
      code: 'DEBUG_STEPPED',
      address: 1
    });
    expect(secondStep).toMatchObject({
      ok: true,
      code: 'DEBUG_STEPPED',
      address: 2
    });
    expect(secondStep.ok && secondStep.sram?.[0]).toBe(0x44);
  });

  it('steps over a software CALL and returns to the instruction after delay', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareStepOverDebug');
    created.project.files = [{ path: 'src/main.asm', type: 'asm', role: 'main' }];
    await writeFile(
      join(tempRoot, 'src', 'main.asm'),
      `ORG 0x0000
       CALL delay
       MOV A, #0x55
       MOV 0x81, A
       RET
delay:
       MOV A, #0x42
       MOV 0x80, A
       RET
       END`,
      'utf8'
    );
    await saveProjectToFile(created.projectPath, created.project);
    const service = new HardwareDebugService();

    await service.enter(created.projectPath, { simulator: 'software' });
    const stepped = await service.stepOver();

    expect(stepped).toMatchObject({
      ok: true,
      code: 'DEBUG_STEPPED',
      address: 1,
      logLines: ['[sim] Step over executed 4 instruction(s) from 0x0000.']
    });
    expect(stepped.ok && stepped.sram?.[0]).toBe(0x42);
    expect(stepped.ok && stepped.sram?.[1]).toBe(0x00);
  });

  it('advances a source step to a different C line for a small nested loop', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareBlinkDebug');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `#include "hk64s8x.h"

void main(void)
{
    unsigned char i, j;

    PA_POE = 0x3F;
    for (i = 0; i < 2; i++) {
        for (j = 0; j < 2; j++) {
            PA_PIO = j;
        }
    }

    while (1) {
    }
}
`,
      'utf8'
    );

    const build = await buildProject(created.projectPath);
    const sourceLocationAt = (address: number): string | null => {
      const cEntries = build.sourceMap.filter((entry) => entry.asmSourceName !== undefined);
      const entries = cEntries.length > 0 ? cEntries : build.sourceMap;
      const entry = entries.find((candidate) => (candidate.address & 0xffff) === (address & 0xffff));
      return entry ? `${entry.sourceName}:${entry.line}` : null;
    };
    const service = new HardwareDebugService();
    const entered = await service.enter(created.projectPath, { simulator: 'software' });
    expect(entered.ok).toBe(true);

    let currentAddress = entered.ok ? entered.address ?? 0 : 0;
    let finalStep: Awaited<ReturnType<HardwareDebugService['step']>> | null = null;
    let crossedMappedSourceLines = false;
    for (let index = 0; index < 24; index += 1) {
      const before = sourceLocationAt(currentAddress);
      finalStep = await service.step();
      expect(finalStep.ok, finalStep.ok ? '' : finalStep.message).toBe(true);
      if (!finalStep.ok) break;

      currentAddress = finalStep.address ?? currentAddress;
      const after = sourceLocationAt(currentAddress);
      if (before && after) {
        expect(after).not.toBe(before);
        crossedMappedSourceLines = true;
      }
      if (finalStep.sfr?.[0x38] === 0x01) break;
    }

    expect(crossedMappedSourceLines).toBe(true);
    expect(finalStep?.ok && finalStep.sfr?.[0x35]).toBe(0x3f);
    expect(finalStep?.ok && finalStep.sfr?.[0x38]).toBe(0x01);
  });

  it('runs through the delay and repeatedly stops at the same C breakpoint with updated PA_PIO', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareBlinkBreakpoint');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `#include "hk64s8x.h"

void delay(void)
{
    unsigned char i, j;

    for (i = 0; i < 200; i++) {
        for (j = 0; j < 200; j++) {
            ;
        }
    }
}

void main(void)
{
    unsigned char led;

    PA_POE = 0x3F;
    PA_PIO = 0x00;
    led = 0x01;

    while (1) {
        for (led = 0x01; led <= 0x20; led <<= 1) {
            PA_PIO = led;
            delay();
        }
    }
}
`,
      'utf8'
    );
    const build = await buildProject(created.projectPath);
    const breakpoint = build.sourceMap.find(
      (entry) => entry.sourceName === 'src/main.c' && entry.line === 24
    );
    expect(breakpoint).toBeDefined();

    const service = new HardwareDebugService();
    await service.enter(created.projectPath, { simulator: 'software' });
    await service.setBreakpoint(breakpoint?.address ?? 0);

    const firstStart = await service.run();
    const first = await pollSoftwareUntilStopped(service);
    const secondStart = await service.run();
    const second = await pollSoftwareUntilStopped(service);
    const thirdStart = await service.run();
    const third = await pollSoftwareUntilStopped(service);

    expect(firstStart).toMatchObject({ ok: true, code: 'DEBUG_RUNNING', status: 'Running' });
    expect(first).toMatchObject({ ok: true, code: 'DEBUG_BREAKPOINT_STOPPED', status: 'Breakpoint stopped' });
    expect(first.ok && first.sfr?.[0x38]).toBe(0x00);
    expect(secondStart).toMatchObject({ ok: true, code: 'DEBUG_RUNNING', status: 'Running' });
    expect(second).toMatchObject({ ok: true, code: 'DEBUG_BREAKPOINT_STOPPED', status: 'Breakpoint stopped' });
    expect(second.ok && second.sfr?.[0x38]).toBe(0x01);
    expect(thirdStart).toMatchObject({ ok: true, code: 'DEBUG_RUNNING', status: 'Running' });
    expect(third).toMatchObject({ ok: true, code: 'DEBUG_BREAKPOINT_STOPPED', status: 'Breakpoint stopped' });
    expect(third.ok && third.sfr?.[0x38]).toBe(0x02);
  });

  it('rejects run and breakpoint operations before a hardware session is entered', async () => {
    const service = new HardwareDebugService({
      createTransport: () => new MemoryTransport([])
    });

    await expect(service.run()).resolves.toEqual({
      ok: false,
      code: 'DEBUG_SESSION_INACTIVE',
      message: 'Enter hardware debug mode before issuing debug commands.',
      logLines: []
    });
    await expect(service.setBreakpoint(0x0200)).resolves.toEqual({
      ok: false,
      code: 'DEBUG_SESSION_INACTIVE',
      message: 'Enter hardware debug mode before issuing debug commands.',
      logLines: []
    });
  });

  it('reports an occupied serial transport with the selected COM port', async () => {
    const created = await createProjectOnDisk(tempRoot, 'OccupiedDebugPort');
    const adapter: SerialPortAdapter = {
      list: async () => [{ path: 'COM8' }],
      open: async () => {
        throw new Error('Access denied');
      }
    };
    const service = new HardwareDebugService({ serialAdapter: adapter });

    await expect(service.enter(created.projectPath)).resolves.toEqual({
      ok: false,
      code: 'DEBUG_TRANSPORT_UNAVAILABLE',
      message:
        'Serial port COM8 is occupied or unavailable for hardware debug. Close other writer/debug/serial tools and retry. (Access denied)',
      logLines: []
    });
  });

  it('runs a software debug session without a serial transport', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareDebugSession');
    created.project.files = [{ path: 'src/main.asm', type: 'asm', role: 'main' }];
    await writeFile(
      join(tempRoot, 'src', 'main.asm'),
      `ORG 0x0000
       NOP
       NOP
       NOP
       RET
       END`,
      'utf8'
    );
    await saveProjectToFile(created.projectPath, created.project);
    const service = new HardwareDebugService();

    const entered = await service.enter(created.projectPath, { simulator: 'software' });
    const breakpoint = await service.setBreakpoint(0x0002);
    const running = await service.run();
    const stopped = await service.pollBreakpointStop();
    const exited = await service.exit();

    expect(entered).toMatchObject({
      ok: true,
      code: 'DEBUG_ENTERED',
      status: 'Stopped'
    });
    expect(entered.ok && entered.sfr?.slice(0, 4)).toEqual([0x00, 0x00, 0x00, 0x00]);
    expect(entered.ok && entered.sram?.slice(0, 4)).toEqual([0x00, 0x00, 0x00, 0x00]);
    expect(breakpoint).toMatchObject({
      ok: true,
      code: 'DEBUG_BREAKPOINT_SET',
      address: 0x0002
    });
    expect(running).toMatchObject({
      ok: true,
      code: 'DEBUG_RUNNING',
      status: 'Running'
    });
    expect(stopped).toMatchObject({
      ok: true,
      code: 'DEBUG_BREAKPOINT_STOPPED',
      status: 'Breakpoint stopped',
      address: 0x0002
    });
    expect(stopped.ok && stopped.sfr?.slice(0, 4)).toEqual([0x00, 0x00, 0x00, 0x00]);
    expect(stopped.ok && stopped.sram?.slice(0, 4)).toEqual([0x00, 0x00, 0x00, 0x00]);
    expect(exited).toMatchObject({
      ok: true,
      code: 'DEBUG_EXITED',
      status: 'Stopped'
    });
    expect(entered.logLines).toContain('[sim] Software debug mode entered.');
  });

  it('keeps a software run interruptible between bounded execution slices', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareRunStop');
    created.project.files = [{ path: 'src/main.asm', type: 'asm', role: 'main' }];
    await writeFile(
      join(tempRoot, 'src', 'main.asm'),
      `ORG 0x0000
loop:
       NOP
       JMP loop
       END`,
      'utf8'
    );
    await saveProjectToFile(created.projectPath, created.project);
    const service = new HardwareDebugService();

    await service.enter(created.projectPath, { simulator: 'software' });
    const running = await service.run();
    const slice = await service.pollBreakpointStop();
    const stopped = await service.stop();

    expect(running).toMatchObject({ ok: true, code: 'DEBUG_RUNNING', status: 'Running' });
    expect(slice).toMatchObject({ ok: true, code: 'DEBUG_RUNNING', status: 'Running' });
    expect(stopped).toMatchObject({ ok: true, code: 'DEBUG_STOPPED', status: 'Stopped' });
  });

  it('accumulates multiple software breakpoints and clears one by address', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SoftwareMultiBreakpoint');
    const service = new HardwareDebugService();

    await service.enter(created.projectPath, { simulator: 'software' });
    const first = await service.setBreakpoint(0x0001);
    const second = await service.setBreakpoint(0x0002);
    const cleared = await service.clearBreakpoint(0x0001);

    expect(first).toMatchObject({
      ok: true,
      code: 'DEBUG_BREAKPOINT_SET',
      address: 0x0001,
      breakpoints: [0x0001]
    });
    expect(second).toMatchObject({
      ok: true,
      code: 'DEBUG_BREAKPOINT_SET',
      address: 0x0002,
      breakpoints: [0x0001, 0x0002]
    });
    expect(cleared).toMatchObject({
      ok: true,
      code: 'DEBUG_BREAKPOINT_CLEARED',
      address: 0x0001,
      breakpoints: [0x0002]
    });
  });

  it('clears the previous breakpoint before replacing the single hardware breakpoint', async () => {
    const created = await createProjectOnDisk(tempRoot, 'SingleBreakpoint');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEBUG_ENTER),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [...bytes(128, 0x00), ...bytes(128, 0x80)]),
      ack(FLASH_COMMANDS.CMD_BREAKPOINT_SET),
      ack(FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR),
      ack(FLASH_COMMANDS.CMD_BREAKPOINT_SET)
    ]);
    const service = new HardwareDebugService({
      createTransport: () => transport
    });

    await service.enter(created.projectPath);
    await service.setBreakpoint(0x0100);
    const replaced = await service.setBreakpoint(0x0200);

    expect(replaced).toMatchObject({
      ok: true,
      code: 'DEBUG_BREAKPOINT_SET',
      address: 0x0200
    });
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEBUG_ENTER,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_BREAKPOINT_SET,
      FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR,
      FLASH_COMMANDS.CMD_BREAKPOINT_SET
    ]);
  });

  it('clears all hardware breakpoints with the dedicated protocol command', async () => {
    const created = await createProjectOnDisk(tempRoot, 'ClearAllBreakpoints');
    const transport = new MemoryTransport([
      ack(FLASH_COMMANDS.CMD_DEBUG_ENTER),
      ack(FLASH_COMMANDS.CMD_DEBUG_READ_STATE, [...bytes(128, 0x00), ...bytes(128, 0x80)]),
      ack(FLASH_COMMANDS.CMD_BREAKPOINT_SET),
      ack(FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR_ALL)
    ]);
    const service = new HardwareDebugService({
      createTransport: () => transport
    });

    await service.enter(created.projectPath);
    await service.setBreakpoint(0x0100);
    const cleared = await service.clearAllBreakpoints();

    expect(cleared).toMatchObject({
      ok: true,
      code: 'DEBUG_BREAKPOINT_CLEARED',
      status: 'Stopped'
    });
    expect(transport.writes.map((frame) => frame[1])).toEqual([
      FLASH_COMMANDS.CMD_DEBUG_ENTER,
      FLASH_COMMANDS.CMD_DEBUG_READ_STATE,
      FLASH_COMMANDS.CMD_BREAKPOINT_SET,
      FLASH_COMMANDS.CMD_BREAKPOINT_CLEAR_ALL
    ]);
  });
});

function ack(command: number, data: number[] = []): FlashTransportReadResult {
  return {
    ok: true,
    frame: {
      command: command | 0x80,
      payload: Uint8Array.from([0x00, ...data])
    }
  };
}

function bytes(length: number, start: number): number[] {
  return Array.from({ length }, (_value, index) => (start + index) & 0xff);
}
