import { describe, expect, it } from 'vitest';
import { resolveSourceLineBreakpoint } from './debug-source-address';
import { runTemporaryBreakpointToCursor } from './debug-run-to-cursor-workflow';

describe('debug run-to-cursor workflow', () => {
  it('sets a temporary breakpoint, runs, polls for the stop report, and clears the breakpoint', async () => {
    const calls: Array<{ command: string; address?: number }> = [];

    const result = await runTemporaryBreakpointToCursor(0x0120, async (command, address) => {
      calls.push({ command, address });
      return true;
    });

    expect(result).toBe(true);
    expect(calls).toEqual([
      { command: 'setBreakpoint', address: 0x0120 },
      { command: 'run', address: undefined },
      { command: 'pollBreakpointStop', address: undefined },
      { command: 'clearBreakpoint', address: undefined }
    ]);
  });

  it('clears the temporary breakpoint even when run fails after the breakpoint is set', async () => {
    const calls: string[] = [];

    const result = await runTemporaryBreakpointToCursor(0x0120, async (command) => {
      calls.push(command);
      return command !== 'run';
    });

    expect(result).toBe(false);
    expect(calls).toEqual(['setBreakpoint', 'run', 'clearBreakpoint']);
  });

  it('does not run or clear when the temporary breakpoint cannot be set', async () => {
    const calls: string[] = [];

    const result = await runTemporaryBreakpointToCursor(0x0120, async (command) => {
      calls.push(command);
      return false;
    });

    expect(result).toBe(false);
    expect(calls).toEqual(['setBreakpoint']);
  });

  it('runs to the exact generated source mapping under the cursor', async () => {
    const sourceMap = [
      {
        address: 0x0100,
        sourceName: 'src/main.c',
        line: 12,
        text: 'MOV A, #0x01',
        machineBytes: [0x40, 0x01]
      },
      {
        address: 0x0101,
        sourceName: 'src/main.c',
        line: 16,
        text: 'RET',
        machineBytes: [0xa0, 0x00]
      }
    ];
    const resolved = resolveSourceLineBreakpoint(sourceMap, 'src/main.c', 12);
    const calls: Array<{ command: string; address?: number }> = [];

    expect(resolved).toEqual({
      address: 0x0100,
      line: 12,
      exact: true
    });
    const result = await runTemporaryBreakpointToCursor(resolved?.address ?? 0, async (command, address) => {
      calls.push({ command, address });
      return true;
    });

    expect(result).toBe(true);
    expect(calls[0]).toEqual({ command: 'setBreakpoint', address: 0x0100 });
  });

  it('runs to the nearest generated source mapping when the cursor line has no code', async () => {
    const sourceMap = [
      {
        address: 0x0100,
        sourceName: 'src/main.c',
        line: 12,
        text: 'MOV A, #0x01',
        machineBytes: [0x40, 0x01]
      },
      {
        address: 0x0101,
        sourceName: 'src/main.c',
        line: 16,
        text: 'RET',
        machineBytes: [0xa0, 0x00]
      }
    ];
    const resolved = resolveSourceLineBreakpoint(sourceMap, 'src/main.c', 14);
    const calls: Array<{ command: string; address?: number }> = [];

    expect(resolved).toEqual({
      address: 0x0101,
      line: 16,
      exact: false
    });
    const result = await runTemporaryBreakpointToCursor(resolved?.address ?? 0, async (command, address) => {
      calls.push({ command, address });
      return true;
    });

    expect(result).toBe(true);
    expect(calls[0]).toEqual({ command: 'setBreakpoint', address: 0x0101 });
  });
});
