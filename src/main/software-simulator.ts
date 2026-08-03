import { readFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { buildProject, type BuildSourceMapEntry } from './build-service';

export interface SoftwareSimulatorSnapshot {
  pc: number;
  accumulator: number;
  halted: boolean;
  sfr: number[];
  sram: number[];
}

export type SoftwareSimulatorStepResult =
  | {
      ok: true;
      pcBefore: number;
      pcAfter: number;
      word: number;
      halted: boolean;
    }
  | {
      ok: false;
      error: 'SIM_HALTED' | 'SIM_PC_OUT_OF_RANGE' | 'SIM_UNSUPPORTED_INSTRUCTION';
      message: string;
      pc: number;
      word?: number;
    };

export type SoftwareSimulatorRunResult =
  | {
      ok: true;
      reason: 'halted' | 'breakpoint' | 'max-steps';
      steps: number;
      address: number | null;
    }
  | {
      ok: false;
      reason: 'error';
      steps: number;
      message: string;
      address: number | null;
    };

export type SoftwareSimulatorProjectLoadResult =
  | {
      ok: true;
      simulator: SoftwareSimulator;
      binary: Uint8Array;
      sourceMap: BuildSourceMapEntry[];
      artifactPath: string;
      logLines: string[];
    }
  | {
      ok: false;
      message: string;
      logLines: string[];
    };

export class SoftwareSimulator {
  private readonly words: number[];
  private readonly sfr = new Uint8Array(0x80);
  private readonly sram = new Uint8Array(0x80);
  private readonly returnStack: number[] = [];
  private pc = 0;
  private accumulator = 0;
  private halted = false;

  constructor(binary: Uint8Array) {
    this.words = [];
    for (let offset = 0; offset < binary.length; offset += 2) {
      this.words.push((binary[offset] ?? 0) | ((binary[offset + 1] ?? 0) << 8));
    }
  }

  step(): SoftwareSimulatorStepResult {
    if (this.halted) {
      return {
        ok: false,
        error: 'SIM_HALTED',
        message: 'Software simulator is already halted.',
        pc: this.pc
      };
    }

    if (this.pc < 0 || this.pc >= this.words.length) {
      this.halted = true;
      return {
        ok: false,
        error: 'SIM_PC_OUT_OF_RANGE',
        message: `Software simulator PC 0x${formatWord(this.pc)} is outside the loaded image.`,
        pc: this.pc
      };
    }

    const pcBefore = this.pc;
    const word = this.words[this.pc] ?? 0;
    this.pc += 1;
    const executed = this.executeWord(word);
    if (!executed.ok) {
      this.halted = true;
      return {
        ok: false,
        error: 'SIM_UNSUPPORTED_INSTRUCTION',
        message: executed.message,
        pc: pcBefore,
        word
      };
    }

    return {
      ok: true,
      pcBefore,
      pcAfter: this.pc,
      word,
      halted: this.halted
    };
  }

  currentWord(): number | null {
    if (this.halted || this.pc < 0 || this.pc >= this.words.length) return null;
    return this.words[this.pc] ?? null;
  }

  runUntilStop(options: { breakpoints?: number[]; maxSteps?: number; skipInitialBreakpoint?: boolean } = {}): SoftwareSimulatorRunResult {
    const breakpoints = new Set((options.breakpoints ?? []).map((address) => address & 0x03ff));
    const maxSteps = options.maxSteps ?? 10000;
    let skipInitialBreakpoint = options.skipInitialBreakpoint === true;
    let steps = 0;

    while (steps < maxSteps) {
      if (!skipInitialBreakpoint && breakpoints.has(this.pc)) {
        return {
          ok: true,
          reason: 'breakpoint',
          steps,
          address: this.pc
        };
      }

      const step = this.step();
      if (!step.ok) {
        return {
          ok: false,
          reason: 'error',
          steps,
          message: step.message,
          address: step.pc
        };
      }
      steps += 1;
      // Resume must execute past the instruction at a breakpoint once. Without this,
      // pressing Run again would immediately stop on the same address forever.
      skipInitialBreakpoint = false;

      if (this.halted) {
        return {
          ok: true,
          reason: 'halted',
          steps,
          address: null
        };
      }
    }

    return {
      ok: true,
      reason: 'max-steps',
      steps,
      address: this.pc
    };
  }

  snapshot(): SoftwareSimulatorSnapshot {
    return {
      pc: this.pc,
      accumulator: this.accumulator,
      halted: this.halted,
      sfr: [...this.sfr],
      sram: [...this.sram]
    };
  }

  private executeWord(word: number): { ok: true } | { ok: false; message: string } {
    const high = (word >> 8) & 0xff;
    const low = word & 0xff;

    if (word === 0x0000 || word === 0xa300) return { ok: true };
    if (word === 0xa000 || word === 0xa200) {
      this.returnOrHalt();
      return { ok: true };
    }
    if (word === 0xa500) {
      this.halted = true;
      return { ok: true };
    }
    if ((word & 0xfc00) === 0xe000) {
      this.returnStack.push(this.pc);
      this.pc = word & 0x03ff;
      return { ok: true };
    }
    if ((word & 0xfc00) === 0xc000) {
      this.pc = word & 0x03ff;
      return { ok: true };
    }

    if (high === 0x72) {
      this.accumulator = low;
      return { ok: true };
    }
    if (high === 0x70) {
      this.accumulator = this.readData(low);
      return { ok: true };
    }
    if (high === 0x71) {
      this.writeData(low, this.accumulator);
      return { ok: true };
    }

    if (high === 0x10) return this.applyImmediate(low, (left, right) => left + right);
    if (high === 0x20) return this.applyImmediate(low, (left, right) => left - right);
    if (high === 0x30) return this.applyImmediate(low, (left, right) => left & right);
    if (high === 0x40) return this.applyImmediate(low, (left, right) => left | right);
    if (high === 0x43) return this.applyImmediate(low, (left, right) => left ^ right);

    if (high === 0x12) return this.applyRegister(low, (left, right) => left + right);
    if (high === 0x22) return this.applyRegister(low, (left, right) => left - right);
    if (high === 0x32) return this.applyRegister(low, (left, right) => left & right);
    if (high === 0x42) return this.applyRegister(low, (left, right) => left | right);
    if (high === 0x45) return this.applyRegister(low, (left, right) => left ^ right);

    if ((high & 0xf8) === 0x48) {
      this.writeData(low, this.readData(low) & ~(1 << (high & 0x07)));
      return { ok: true };
    }
    if ((high & 0xf8) === 0x58) {
      this.writeData(low, this.readData(low) | (1 << (high & 0x07)));
      return { ok: true };
    }
    if ((high & 0xf8) === 0x68) {
      this.writeData(low, this.readData(low) ^ (1 << (high & 0x07)));
      return { ok: true };
    }
    if ((high & 0xf8) === 0x78) {
      if ((this.readData(low) & (1 << (high & 0x07))) === 0) this.pc += 1;
      return { ok: true };
    }
    if ((high & 0xf8) === 0x98) {
      if ((this.readData(low) & (1 << (high & 0x07))) !== 0) this.pc += 1;
      return { ok: true };
    }

    if (high === 0x90) {
      if (this.accumulator === this.readData(low)) this.pc += 1;
      return { ok: true };
    }
    if (high === 0x91) {
      if (this.accumulator === low) this.pc += 1;
      return { ok: true };
    }
    if (high === 0x92) {
      if (this.readData(low) === 0) this.pc += 1;
      return { ok: true };
    }
    if (high === 0x93) {
      this.accumulator = this.readData(low);
      if (this.accumulator === 0) this.pc += 1;
      return { ok: true };
    }

    if (high === 0x33) {
      this.writeData(low, 0);
      return { ok: true };
    }
    if (high === 0x34) {
      this.writeData(low, 0xff);
      return { ok: true };
    }
    if (high === 0x35) {
      this.accumulator = (~this.readData(low)) & 0xff;
      return { ok: true };
    }
    if (high === 0x36) {
      this.writeData(low, ~this.readData(low));
      return { ok: true };
    }
    if (high === 0x50) {
      this.accumulator = (this.readData(low) + 1) & 0xff;
      return { ok: true };
    }
    if (high === 0x51) {
      this.writeData(low, this.readData(low) + 1);
      return { ok: true };
    }
    if (high === 0x52 || high === 0x53) {
      const value = (this.readData(low) + 1) & 0xff;
      if (high === 0x52) {
        this.accumulator = value;
      } else {
        this.writeData(low, value);
      }
      if (value === 0) this.pc += 1;
      return { ok: true };
    }
    if (high === 0x54) {
      this.accumulator = (this.readData(low) - 1) & 0xff;
      return { ok: true };
    }
    if (high === 0x55) {
      this.writeData(low, this.readData(low) - 1);
      return { ok: true };
    }
    if (high === 0x56 || high === 0x57) {
      const value = (this.readData(low) - 1) & 0xff;
      if (high === 0x56) {
        this.accumulator = value;
      } else {
        this.writeData(low, value);
      }
      if (value === 0) this.pc += 1;
      return { ok: true };
    }
    if (high === 0x62) {
      this.accumulator = (this.readData(low) << 1) & 0xff;
      return { ok: true };
    }
    if (high === 0x63) {
      this.writeData(low, this.readData(low) << 1);
      return { ok: true };
    }
    if (high === 0x66) {
      this.accumulator = (this.readData(low) >> 1) & 0xff;
      return { ok: true };
    }
    if (high === 0x67) {
      this.writeData(low, this.readData(low) >> 1);
      return { ok: true };
    }
    if (high === 0x74) {
      const value = this.readData(low);
      this.writeData(low, this.accumulator);
      this.accumulator = value;
      return { ok: true };
    }
    if (high === 0x75 || high === 0x76) {
      const value = this.readData(low);
      const swapped = ((value << 4) | (value >> 4)) & 0xff;
      if (high === 0x75) {
        this.accumulator = swapped;
      } else {
        this.writeData(low, swapped);
      }
      return { ok: true };
    }

    return {
      ok: false,
      message: `Software simulator cannot execute instruction word 0x${formatWord(word)}.`
    };
  }

  private applyImmediate(value: number, operation: (left: number, right: number) => number): { ok: true } {
    this.accumulator = operation(this.accumulator, value) & 0xff;
    return { ok: true };
  }

  private applyRegister(address: number, operation: (left: number, right: number) => number): { ok: true } {
    this.accumulator = operation(this.accumulator, this.readData(address)) & 0xff;
    return { ok: true };
  }

  private returnOrHalt(): void {
    const returnAddress = this.returnStack.pop();
    if (typeof returnAddress === 'number') {
      this.pc = returnAddress;
      return;
    }
    this.halted = true;
  }

  private readData(address: number): number {
    return address < 0x80 ? this.sfr[address] ?? 0 : this.sram[address - 0x80] ?? 0;
  }

  private writeData(address: number, value: number): void {
    if (address < 0x80) {
      this.sfr[address] = value & 0xff;
      return;
    }
    this.sram[address - 0x80] = value & 0xff;
  }
}

export async function createSoftwareSimulatorFromProject(projectPath: string): Promise<SoftwareSimulatorProjectLoadResult> {
  const build = await buildProject(projectPath);
  if (!build.success) {
    return {
      ok: false,
      message: 'Software simulator build failed.',
      logLines: build.transcript.map((line) => `[build] ${line}`)
    };
  }

  const binArtifact = build.artifacts.find((artifact) => artifact.kind === 'bin');
  if (!binArtifact) {
    return {
      ok: false,
      message: 'Build output BIN was not found for software simulator.',
      logLines: build.transcript.map((line) => `[build] ${line}`)
    };
  }

  const binary = new Uint8Array(await readFile(binArtifact.path));
  return {
    ok: true,
    simulator: new SoftwareSimulator(binary),
    binary,
    sourceMap: build.sourceMap,
    artifactPath: binArtifact.path,
    logLines: [
      ...build.transcript.map((line) => `[build] ${line}`),
      `[sim] Software simulator loaded ${binary.length} byte(s) from ${relative(process.cwd(), binArtifact.path).replace(/\\/g, '/')}.`
    ]
  };
}

function formatWord(value: number): string {
  return (value & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}
