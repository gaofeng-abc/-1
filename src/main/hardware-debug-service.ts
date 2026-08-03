import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { FLASH_PROTOCOL } from '../shared/flash-protocol';
import {
  FlashService,
  type FlashTransport,
  type HardwareDebugStateResult
} from '../shared/flash-service';
import type { DebugReadState } from '../shared/debug-state';
import type { SimulatorMode } from '../shared/project-schema';
import { loadProjectFromFile } from './project-service';
import { nodeSerialPortAdapter } from './serialport-adapter';
import {
  SerialFlashTransport,
  listSerialPorts,
  type SerialPortAdapter
} from './serial-flash-transport';
import { createSoftwareSimulatorFromProject, type SoftwareSimulator } from './software-simulator';
import type { BuildSourceMapEntry } from './build-service';

export interface HardwareDebugServiceOptions {
  createTransport?: () => FlashTransport | Promise<FlashTransport>;
  serialAdapter?: SerialPortAdapter;
}

export interface HardwareDebugEnterOptions {
  simulator?: SimulatorMode;
}

export type HardwareDebugStatus = 'Stopped' | 'Running' | 'Breakpoint stopped';

export type HardwareDebugResult =
  | {
      ok: true;
      code:
        | 'DEBUG_ENTERED'
        | 'DEBUG_EXITED'
        | 'DEBUG_RUNNING'
        | 'DEBUG_STEPPED'
        | 'DEBUG_STOPPED'
        | 'DEBUG_STATE_REFRESHED'
        | 'DEBUG_BREAKPOINT_SET'
        | 'DEBUG_BREAKPOINT_CLEARED'
        | 'DEBUG_BREAKPOINT_STOPPED';
      message: string;
      status: HardwareDebugStatus;
      address?: number | null;
      /** Active breakpoint addresses after set/clear (software may hold many; hardware at most one). */
      breakpoints?: number[];
      sfr?: number[];
      sram?: number[];
      warning?: string;
      silent?: boolean;
      logLines: string[];
    }
  | {
      ok: false;
      code:
        | 'DEBUG_SESSION_INACTIVE'
        | 'DEBUG_PORT_UNAVAILABLE'
        | 'DEBUG_TRANSPORT_UNAVAILABLE'
        | 'DEBUG_ENTER_FAILED'
        | 'DEBUG_EXIT_FAILED'
        | 'DEBUG_RUN_FAILED'
        | 'DEBUG_STEP_FAILED'
        | 'DEBUG_STOP_FAILED'
        | 'DEBUG_STATE_REFRESH_FAILED'
        | 'DEBUG_BREAKPOINT_SET_FAILED'
        | 'DEBUG_BREAKPOINT_CLEAR_FAILED'
        | 'DEBUG_BREAKPOINT_POLL_FAILED';
      message: string;
      logLines: string[];
    };

export class HardwareDebugService {
  private flashService: FlashService | null = null;
  private activeTransport: FlashTransport | null = null;
  private activeBreakpoints: number[] = [];
  private status: HardwareDebugStatus = 'Stopped';
  private softwareSessionActive = false;
  private softwareSimulator: SoftwareSimulator | null = null;
  private softwareSourceMap: BuildSourceMapEntry[] = [];
  private hardwareSourceMap: BuildSourceMapEntry[] = [];
  private hardwarePc: number | null = null;
  private softwareRunSkipInitialBreakpoint = false;
  private hardwareStepOver: HardwareStepOverSession | null = null;

  constructor(private readonly options: HardwareDebugServiceOptions = {}) {}

  async enter(projectPath: string, options: HardwareDebugEnterOptions = {}): Promise<HardwareDebugResult> {
    const loaded = await loadProjectFromFile(projectPath);
    if (options.simulator === 'software') {
      await this.closeActiveTransport();
      const loadedSimulator = await createSoftwareSimulatorFromProject(projectPath);
      if (!loadedSimulator.ok) {
        return {
          ok: false,
          code: 'DEBUG_ENTER_FAILED',
          message: loadedSimulator.message,
          logLines: loadedSimulator.logLines
        };
      }

      this.flashService = null;
      this.softwareSessionActive = true;
      this.softwareSimulator = loadedSimulator.simulator;
      this.softwareSourceMap = loadedSimulator.sourceMap;
      this.hardwareSourceMap = [];
      this.hardwarePc = null;
      this.hardwareStepOver = null;
      this.activeBreakpoints = [];
      this.status = 'Stopped';
      this.softwareRunSkipInitialBreakpoint = false;
      const snapshot = loadedSimulator.simulator.snapshot();

      return {
        ok: true,
        code: 'DEBUG_ENTERED',
        message: 'Software debug mode entered.',
        status: this.status,
        address: snapshot.pc,
        breakpoints: [],
        sfr: snapshot.sfr,
        sram: snapshot.sram,
        logLines: [...loadedSimulator.logLines, '[sim] Software debug mode entered.']
      };
    }

    await this.closeActiveTransport();
    const transportResult = await this.createTransport(loaded.project.flash);
    if (!transportResult.ok) {
      return {
        ok: false,
        code: transportResult.code,
        message: transportResult.message,
        logLines: []
      };
    }

    this.activeTransport = transportResult.transport;
    this.flashService = new FlashService(transportResult.transport, {
      commandTimeoutMs: loaded.project.flash.timeoutMs ?? 300,
      maxTransportRetries: loaded.project.flash.retryCount ?? 3
    });
    this.softwareSessionActive = false;
    this.softwareSimulator = null;
    this.softwareSourceMap = [];
    this.hardwareSourceMap = await loadDebugSourceMap(projectPath, loaded.project.name, loaded.project.build.buildPath);
    this.activeBreakpoints = [];
    this.status = 'Stopped';
    this.hardwarePc = null;
    this.hardwareStepOver = null;
    this.softwareRunSkipInitialBreakpoint = false;

    const result = await this.flashService.enterHardwareDebug();
    if (!result.ok) {
      const logLines = this.flashService.getLog();
      await this.closeActiveTransport();
      return {
        ok: false,
        code: 'DEBUG_ENTER_FAILED',
        message: result.message,
        logLines
      };
    }

    this.hardwarePc = result.pc ?? null;
    return {
      ok: true,
      code: 'DEBUG_ENTERED',
      message: 'Hardware debug mode entered.',
      status: this.status,
      address: result.pc,
      breakpoints: [],
      sfr: [...result.sfr],
      sram: [...result.sram],
      warning: result.warning,
      logLines: this.flashService.getLog()
    };
  }

  async exit(): Promise<HardwareDebugResult> {
    if (this.softwareSessionActive) {
      this.softwareSessionActive = false;
      this.softwareSimulator = null;
      this.softwareSourceMap = [];
      this.hardwareSourceMap = [];
      this.hardwarePc = null;
      this.hardwareStepOver = null;
      this.activeBreakpoints = [];
      this.status = 'Stopped';
      this.softwareRunSkipInitialBreakpoint = false;
      return {
        ok: true,
        code: 'DEBUG_EXITED',
        message: 'Software debug mode exited.',
        status: this.status,
        breakpoints: [],
        logLines: ['[sim] Software debug mode exited.']
      };
    }

    const service = this.requireSession();
    if (!service.ok) return service.result;

    const result = await service.value.exitHardwareDebug();
    this.activeBreakpoints = [];
    this.status = 'Stopped';
    this.hardwarePc = null;
    this.hardwareSourceMap = [];
    this.hardwareStepOver = null;
    try {
      if (!result.ok) {
        return {
          ok: false,
          code: 'DEBUG_EXIT_FAILED',
          message: 'Exit hardware debug command failed.',
          logLines: service.value.getLog()
        };
      }

      return {
        ok: true,
        code: 'DEBUG_EXITED',
        message: 'Hardware debug mode exited.',
        status: this.status,
        breakpoints: [],
        logLines: service.value.getLog()
      };
    } finally {
      await this.closeActiveTransport();
    }
  }

  async run(): Promise<HardwareDebugResult> {
    if (this.softwareSessionActive) {
      const simulator = this.requireSoftwareSimulator();
      if (!simulator.ok) return simulator.result;
      const snapshot = simulator.value.snapshot();
      this.softwareRunSkipInitialBreakpoint = this.activeBreakpoints.includes(snapshot.pc);
      this.status = 'Running';
      return {
        ok: true,
        code: 'DEBUG_RUNNING',
        message: 'Software run started.',
        status: this.status,
        address: snapshot.pc,
        breakpoints: [...this.activeBreakpoints],
        sfr: snapshot.sfr,
        sram: snapshot.sram,
        logLines: ['[sim] Software run started.']
      };
    }

    const service = this.requireSession();
    if (!service.ok) return service.result;

    const result = await service.value.runHardwareDebug();
    if (!result.ok) {
      return {
        ok: false,
        code: 'DEBUG_RUN_FAILED',
        message: 'Hardware run command failed.',
        logLines: service.value.getLog()
      };
    }

    this.status = 'Running';
    return {
      ok: true,
      code: 'DEBUG_RUNNING',
      message: 'Hardware run started.',
      status: this.status,
      logLines: service.value.getLog()
    };
  }

  async step(): Promise<HardwareDebugResult> {
    if (this.softwareSessionActive) {
      const simulator = this.requireSoftwareSimulator();
      if (!simulator.ok) return simulator.result;
      const step = this.stepSoftwareSource(simulator.value);
      if (!step.ok) {
        return {
          ok: false,
          code: 'DEBUG_STEP_FAILED',
          message: step.message,
          logLines: [`[sim] ${step.message}`]
        };
      }
      const snapshot = simulator.value.snapshot();
      this.softwareRunSkipInitialBreakpoint = false;
      this.status = 'Stopped';
      return {
        ok: true,
        code: 'DEBUG_STEPPED',
        message: 'Software source step executed.',
        status: this.status,
        address: snapshot.pc,
        sfr: snapshot.sfr,
        sram: snapshot.sram,
        logLines: [`[sim] Software source step executed ${step.steps} instruction(s) from ${formatWord(step.pcBefore)}.`]
      };
    }

    const service = this.requireSession();
    if (!service.ok) return service.result;

    let result: HardwareDebugStateResult;
    let sourceStepInstructionCount = 1;
    let sourceStepUsed = false;
    if (this.hardwareSourceMap.length > 0 && this.hardwarePc !== null) {
      const sourceStep = await this.stepHardwareSource(service.value);
      if (!sourceStep.ok) {
        this.status = 'Stopped';
        return {
          ok: false,
          code: 'DEBUG_STEP_FAILED',
          message: sourceStep.message,
          logLines: service.value.getLog()
        };
      }
      result = sourceStep.state;
      sourceStepInstructionCount = sourceStep.instructionCount;
      sourceStepUsed = sourceStep.sourceMapped;
    } else {
      result = await service.value.stepHardwareDebug();
    }
    this.status = 'Stopped';
    if (!result.ok) {
      return {
        ok: false,
        code: 'DEBUG_STEP_FAILED',
        message: result.message,
        logLines: service.value.getLog()
      };
    }

    this.hardwarePc = result.pc ?? this.hardwarePc;
    return {
      ok: true,
      code: 'DEBUG_STEPPED',
      message: sourceStepUsed
        ? `Hardware source step executed ${sourceStepInstructionCount} ICE instruction(s).`
        : 'Hardware step executed.',
      status: this.status,
      address: result.pc ?? this.hardwarePc,
      sfr: [...result.sfr],
      sram: [...result.sram],
      warning: result.warning,
      logLines: service.value.getLog()
    };
  }

  async stepOver(): Promise<HardwareDebugResult> {
    if (this.softwareSessionActive) {
      const simulator = this.requireSoftwareSimulator();
      if (!simulator.ok) return simulator.result;
      const stepOver = this.stepOverSoftwareSource(simulator.value);
      if (!stepOver.ok) {
        return {
          ok: false,
          code: 'DEBUG_STEP_FAILED',
          message: stepOver.message,
          logLines: [`[sim] ${stepOver.message}`]
        };
      }

      const snapshot = simulator.value.snapshot();
      this.status = 'Stopped';
      return {
        ok: true,
        code: 'DEBUG_STEPPED',
        message: 'Software step-over executed.',
        status: this.status,
        address: snapshot.pc,
        sfr: snapshot.sfr,
        sram: snapshot.sram,
        logLines: [`[sim] Step over executed ${stepOver.steps} instruction(s) from ${formatWord(stepOver.pcBefore)}.`]
      };
    }

    const service = this.requireSession();
    if (!service.ok) return service.result;

    if (this.hardwareSourceMap.length === 0 || this.hardwarePc === null) {
      return this.step();
    }

    const nextAddress = getNextSourceAddress(this.hardwareSourceMap, this.hardwarePc);
    if (nextAddress === null) {
      return this.step();
    }

    const originalBreakpoint = this.activeBreakpoints[0] ?? null;
    const needsTemporaryBreakpoint = originalBreakpoint !== nextAddress;

    // The probe exposes one hardware breakpoint. Temporarily replace the user
    // breakpoint while running to the next source line, then restore it when
    // the 0x89 stop report arrives.
    if (needsTemporaryBreakpoint && originalBreakpoint !== null) {
      const clear = await service.value.clearHardwareBreakpoint();
      if (!clear.ok) {
        return {
          ok: false,
          code: 'DEBUG_BREAKPOINT_CLEAR_FAILED',
          message: 'Cannot prepare the temporary step-over breakpoint.',
          logLines: service.value.getLog()
        };
      }
    }

    if (needsTemporaryBreakpoint) {
      const set = await service.value.setHardwareBreakpoint(nextAddress);
      if (!set.ok) {
        await this.restoreStepOverBreakpoint(service.value, {
          target: nextAddress,
          originalBreakpoint,
          temporaryBreakpoint: true
        });
        return {
          ok: false,
          code: 'DEBUG_BREAKPOINT_SET_FAILED',
          message: 'Cannot set the temporary step-over breakpoint.',
          logLines: service.value.getLog()
        };
      }
    }

    const run = await service.value.runHardwareDebug();
    if (!run.ok) {
      await this.restoreStepOverBreakpoint(service.value, {
        target: nextAddress,
        originalBreakpoint,
        temporaryBreakpoint: needsTemporaryBreakpoint
      });
      return {
        ok: false,
        code: 'DEBUG_RUN_FAILED',
        message: 'Hardware step-over run command failed.',
        logLines: service.value.getLog()
      };
    }

    this.hardwareStepOver = {
      target: nextAddress,
      originalBreakpoint,
      temporaryBreakpoint: needsTemporaryBreakpoint
    };
    this.status = 'Running';
    return {
      ok: true,
      code: 'DEBUG_RUNNING',
      message: `Hardware step-over running to ${formatWord(nextAddress)}.`,
      status: this.status,
      address: this.hardwarePc,
      breakpoints: [...this.activeBreakpoints],
      logLines: service.value.getLog()
    };
  }

  async stop(): Promise<HardwareDebugResult> {
    if (this.softwareSessionActive) {
      const simulator = this.requireSoftwareSimulator();
      if (!simulator.ok) return simulator.result;
      const snapshot = simulator.value.snapshot();
      this.softwareRunSkipInitialBreakpoint = false;
      this.status = 'Stopped';
      return {
        ok: true,
        code: 'DEBUG_STOPPED',
        message: 'Software run stopped.',
        status: this.status,
        address: snapshot.pc,
        sfr: snapshot.sfr,
        sram: snapshot.sram,
        logLines: ['[sim] Software run stopped.']
      };
    }

    const service = this.requireSession();
    if (!service.ok) return service.result;

    const result = await service.value.stopHardwareDebug();
    this.status = 'Stopped';
    if (!result.ok) {
      return {
        ok: false,
        code: 'DEBUG_STOP_FAILED',
        message: result.message,
        logLines: service.value.getLog()
      };
    }

    const stepOver = this.hardwareStepOver;
    if (stepOver) {
      const restored = await this.restoreStepOverBreakpoint(service.value, stepOver);
      if (!restored.ok) {
        return {
          ok: false,
          code: 'DEBUG_STOP_FAILED',
          message: restored.message,
          logLines: service.value.getLog()
        };
      }
    }

    this.hardwarePc = result.pc ?? this.hardwarePc;
    return {
      ok: true,
      code: 'DEBUG_STOPPED',
      message: 'Hardware run stopped.',
      status: this.status,
      address: result.pc,
      sfr: [...result.sfr],
      sram: [...result.sram],
      warning: result.warning,
      logLines: service.value.getLog()
    };
  }

  async refreshState(): Promise<HardwareDebugResult> {
    if (this.softwareSessionActive) {
      const simulator = this.requireSoftwareSimulator();
      if (!simulator.ok) return simulator.result;
      const snapshot = simulator.value.snapshot();
      return {
        ok: true,
        code: 'DEBUG_STATE_REFRESHED',
        message: 'Software debug state refreshed.',
        status: this.status,
        address: snapshot.pc,
        breakpoints: [...this.activeBreakpoints],
        sfr: snapshot.sfr,
        sram: snapshot.sram,
        logLines: [`[sim] Software debug state refreshed at ${formatWord(snapshot.pc)}.`]
      };
    }

    const service = this.requireSession();
    if (!service.ok) return service.result;
    const state = await service.value.readHardwareDebugState();
    if (!state.ok) {
      return {
        ok: false,
        code: 'DEBUG_STATE_REFRESH_FAILED',
        message: state.message,
        logLines: service.value.getLog()
      };
    }

    this.hardwarePc = state.pc ?? this.hardwarePc;
    return {
      ok: true,
      code: 'DEBUG_STATE_REFRESHED',
      message: 'Hardware debug state refreshed.',
      status: this.status,
      address: state.pc,
      breakpoints: [...this.activeBreakpoints],
      sfr: [...state.sfr],
      sram: [...state.sram],
      warning: state.warning,
      logLines: service.value.getLog()
    };
  }

  async setBreakpoint(address: number): Promise<HardwareDebugResult> {
    const normalizedAddress = address & 0xffff;

    if (this.softwareSessionActive) {
      if (!this.activeBreakpoints.includes(normalizedAddress)) {
        this.activeBreakpoints = [...this.activeBreakpoints, normalizedAddress];
      }
      const index = this.activeBreakpoints.indexOf(normalizedAddress);
      return {
        ok: true,
        code: 'DEBUG_BREAKPOINT_SET',
        message: `Software breakpoint #${index} set at ${formatWord(normalizedAddress)}.`,
        status: this.status,
        address: normalizedAddress,
        breakpoints: [...this.activeBreakpoints],
        logLines: [`[sim] Software breakpoint #${index} set at ${formatWord(normalizedAddress)}.`]
      };
    }

    const service = this.requireSession();
    if (!service.ok) return service.result;

    const previous = this.activeBreakpoints[0];
    if (previous !== undefined && previous !== normalizedAddress) {
      const clear = await service.value.clearHardwareBreakpoint();
      if (!clear.ok) {
        return {
          ok: false,
          code: 'DEBUG_BREAKPOINT_CLEAR_FAILED',
          message: 'Clear hardware breakpoint command failed.',
          logLines: service.value.getLog()
        };
      }
    }

    const result = await service.value.setHardwareBreakpoint(normalizedAddress);
    if (!result.ok) {
      return {
        ok: false,
        code: 'DEBUG_BREAKPOINT_SET_FAILED',
        message: 'Set hardware breakpoint command failed.',
        logLines: service.value.getLog()
      };
    }

    this.activeBreakpoints = [normalizedAddress];
    const replaced =
      previous !== undefined && previous !== normalizedAddress
        ? ` (replaced ${formatWord(previous)})`
        : '';
    return {
      ok: true,
      code: 'DEBUG_BREAKPOINT_SET',
      message: `Hardware breakpoint #0 set at ${formatWord(normalizedAddress)}${replaced}.`,
      status: this.status,
      address: normalizedAddress,
      breakpoints: [...this.activeBreakpoints],
      logLines: service.value.getLog()
    };
  }

  async clearBreakpoint(address?: number): Promise<HardwareDebugResult> {
    if (this.softwareSessionActive) {
      if (address === undefined) {
        this.activeBreakpoints = [];
        return {
          ok: true,
          code: 'DEBUG_BREAKPOINT_CLEARED',
          message: 'All software breakpoints cleared.',
          status: this.status,
          breakpoints: [],
          logLines: ['[sim] All software breakpoints cleared.']
        };
      }

      const normalizedAddress = address & 0xffff;
      const index = this.activeBreakpoints.indexOf(normalizedAddress);
      this.activeBreakpoints = this.activeBreakpoints.filter((value) => value !== normalizedAddress);
      return {
        ok: true,
        code: 'DEBUG_BREAKPOINT_CLEARED',
        message:
          index < 0
            ? `Software breakpoint at ${formatWord(normalizedAddress)} was not set.`
            : `Software breakpoint #${index} cleared at ${formatWord(normalizedAddress)}.`,
        status: this.status,
        address: normalizedAddress,
        breakpoints: [...this.activeBreakpoints],
        logLines: [
          index < 0
            ? `[sim] Software breakpoint at ${formatWord(normalizedAddress)} was not set.`
            : `[sim] Software breakpoint #${index} cleared at ${formatWord(normalizedAddress)}.`
        ]
      };
    }

    const service = this.requireSession();
    if (!service.ok) return service.result;

    const result = await service.value.clearHardwareBreakpoint();
    if (!result.ok) {
      return {
        ok: false,
        code: 'DEBUG_BREAKPOINT_CLEAR_FAILED',
        message: 'Clear hardware breakpoint command failed.',
        logLines: service.value.getLog()
      };
    }

    const cleared = this.activeBreakpoints[0];
    this.activeBreakpoints = [];
    return {
      ok: true,
      code: 'DEBUG_BREAKPOINT_CLEARED',
      message:
        cleared === undefined
          ? 'Hardware breakpoint #0 cleared.'
          : `Hardware breakpoint #0 cleared at ${formatWord(cleared)}.`,
      status: this.status,
      address: cleared ?? null,
      breakpoints: [],
      logLines: service.value.getLog()
    };
  }

  async clearAllBreakpoints(): Promise<HardwareDebugResult> {
    if (this.softwareSessionActive) {
      this.activeBreakpoints = [];
      return {
        ok: true,
        code: 'DEBUG_BREAKPOINT_CLEARED',
        message: 'All software breakpoints cleared.',
        status: this.status,
        breakpoints: [],
        logLines: ['[sim] All software breakpoints cleared.']
      };
    }

    const service = this.requireSession();
    if (!service.ok) return service.result;

    const result = await service.value.clearAllHardwareBreakpoints();
    if (!result.ok) {
      return {
        ok: false,
        code: 'DEBUG_BREAKPOINT_CLEAR_FAILED',
        message: 'Clear all hardware breakpoints command failed.',
        logLines: service.value.getLog()
      };
    }

    this.activeBreakpoints = [];
    return {
      ok: true,
      code: 'DEBUG_BREAKPOINT_CLEARED',
      message: 'All hardware breakpoints cleared.',
      status: this.status,
      breakpoints: [],
      logLines: service.value.getLog()
    };
  }

  async pollBreakpointStop(): Promise<HardwareDebugResult> {
    if (this.softwareSessionActive) {
      const simulator = this.requireSoftwareSimulator();
      if (!simulator.ok) return simulator.result;
      if (this.status !== 'Running') {
        const snapshot = simulator.value.snapshot();
        const isBreakpoint = this.activeBreakpoints.includes(snapshot.pc);
        this.status = isBreakpoint ? 'Breakpoint stopped' : 'Stopped';
        return {
          ok: true,
          code: isBreakpoint ? 'DEBUG_BREAKPOINT_STOPPED' : 'DEBUG_STATE_REFRESHED',
          message: isBreakpoint
            ? `Software breakpoint stopped at ${formatWord(snapshot.pc)}.`
            : `Software debug state is stopped at ${formatWord(snapshot.pc)}.`,
          status: this.status,
          address: snapshot.pc,
          breakpoints: [...this.activeBreakpoints],
          sfr: snapshot.sfr,
          sram: snapshot.sram,
          logLines: [`[sim] Software debug state read at ${formatWord(snapshot.pc)}.`]
        };
      }

      // Keep each IPC call short so the renderer can issue Stop between slices.
      const run = simulator.value.runUntilStop({
        breakpoints: [...this.activeBreakpoints],
        maxSteps: 25_000,
        skipInitialBreakpoint: this.softwareRunSkipInitialBreakpoint
      });
      this.softwareRunSkipInitialBreakpoint = false;
      if (!run.ok) {
        this.status = 'Stopped';
        return {
          ok: false,
          code: 'DEBUG_BREAKPOINT_POLL_FAILED',
          message: run.message,
          logLines: [`[sim] ${run.message}`]
        };
      }

      const snapshot = simulator.value.snapshot();
      if (run.reason === 'max-steps') {
        return {
          ok: true,
          code: 'DEBUG_RUNNING',
          message: `Software run slice executed ${run.steps} instruction(s).`,
          status: this.status,
          address: snapshot.pc,
          breakpoints: [...this.activeBreakpoints],
          sfr: snapshot.sfr,
          sram: snapshot.sram,
          logLines: [`[sim] Software run slice executed ${run.steps} instruction(s).`]
        };
      }

      this.status = run.reason === 'breakpoint' ? 'Breakpoint stopped' : 'Stopped';
      return {
        ok: true,
        code: run.reason === 'breakpoint' ? 'DEBUG_BREAKPOINT_STOPPED' : 'DEBUG_STOPPED',
        message: run.reason === 'breakpoint'
          ? `Software breakpoint stopped at ${formatWord(run.address ?? snapshot.pc)}.`
          : 'Software program halted.',
        status: this.status,
        address: snapshot.pc,
        breakpoints: [...this.activeBreakpoints],
        sfr: snapshot.sfr,
        sram: snapshot.sram,
        logLines: [`[sim] Software debug state read at ${formatWord(snapshot.pc)}.`]
      };
    }

    const service = this.requireSession();
    if (!service.ok) return service.result;

    const report = await service.value.pollBreakpointStopReport();
    if (!report.ok) {
      return {
        ok: false,
        code: 'DEBUG_BREAKPOINT_POLL_FAILED',
        message: report.message,
        logLines: service.value.getLog()
      };
    }

    if ('pending' in report) {
      return {
        ok: true,
        code: 'DEBUG_RUNNING',
        message: 'Hardware debug is still running.',
        status: 'Running',
        breakpoints: [...this.activeBreakpoints],
        silent: true,
        logLines: []
      };
    }

    const state = await service.value.readHardwareDebugState();
    if (!state.ok) {
      return {
        ok: false,
        code: 'DEBUG_BREAKPOINT_POLL_FAILED',
        message: state.message,
        logLines: service.value.getLog()
      };
    }

    this.hardwarePc = state.pc ?? this.hardwarePc;
    const address = report.address ?? state.pc ?? this.activeBreakpoints[0] ?? null;

    const stepOver = this.hardwareStepOver;
    if (stepOver) {
      const restored = await this.restoreStepOverBreakpoint(service.value, stepOver);
      if (!restored.ok) {
        return {
          ok: false,
          code: 'DEBUG_BREAKPOINT_POLL_FAILED',
          message: restored.message,
          logLines: service.value.getLog()
        };
      }

      this.status = 'Stopped';
      return {
        ok: true,
        code: 'DEBUG_STEPPED',
        message: `Hardware step-over stopped at ${formatWord(address ?? stepOver.target)}.`,
        status: this.status,
        address: address ?? stepOver.target,
        breakpoints: [...this.activeBreakpoints],
        sfr: [...state.sfr],
        sram: [...state.sram],
        warning: state.warning,
        logLines: service.value.getLog()
      };
    }

    this.status = 'Breakpoint stopped';
    return {
      ok: true,
      code: 'DEBUG_BREAKPOINT_STOPPED',
      message: `Hardware breakpoint stopped${address === null ? '' : ` at ${formatWord(address)}`}.`,
      status: this.status,
      address,
      sfr: [...state.sfr],
      sram: [...state.sram],
      warning: state.warning,
      logLines: service.value.getLog()
    };
  }

  private requireSession():
    | { ok: true; value: FlashService }
    | { ok: false; result: HardwareDebugResult } {
    if (this.flashService) return { ok: true, value: this.flashService };

    return {
      ok: false,
      result: {
        ok: false,
        code: 'DEBUG_SESSION_INACTIVE',
        message: 'Enter hardware debug mode before issuing debug commands.',
        logLines: []
      }
    };
  }

  private requireSoftwareSimulator():
    | { ok: true; value: SoftwareSimulator }
    | { ok: false; result: HardwareDebugResult } {
    if (this.softwareSimulator) return { ok: true, value: this.softwareSimulator };

    return {
      ok: false,
      result: {
        ok: false,
        code: 'DEBUG_SESSION_INACTIVE',
        message: 'Enter software debug mode before issuing software debug commands.',
        logLines: []
      }
    };
  }

  /**
   * C source lines commonly expand into several MTP instructions. Execute the
   * whole group so the editor follows source locations instead of appearing to
   * be stuck on a loop header such as `for (i = 0; ...)`.
   */
  private stepSoftwareSource(simulator: SoftwareSimulator):
    | { ok: true; pcBefore: number; steps: number }
    | { ok: false; message: string } {
    const snapshotBefore = simulator.snapshot();
    const startLocation = this.getSoftwareSourceLocation(snapshotBefore.pc);

    // Startup vectors and assembler glue often have no C location. Advance to
    // the first mapped C statement in one user-visible source step.
    if (!startLocation) {
      const maxInstructions = 100_000;
      for (let steps = 1; steps <= maxInstructions; steps += 1) {
        const step = simulator.step();
        if (!step.ok) return { ok: false, message: step.message };
        if (step.halted || this.getSoftwareSourceLocation(simulator.snapshot().pc)) {
          return { ok: true, pcBefore: snapshotBefore.pc, steps };
        }
      }
      return {
        ok: false,
        message: `Unable to reach mapped source code within ${maxInstructions} machine instructions from ${formatWord(snapshotBefore.pc)}.`
      };
    }

    const maxInstructions = 100_000;
    for (let steps = 1; steps <= maxInstructions; steps += 1) {
      const step = simulator.step();
      if (!step.ok) return { ok: false, message: step.message };
      if (step.halted) return { ok: true, pcBefore: snapshotBefore.pc, steps };

      const nextLocation = this.getSoftwareSourceLocation(simulator.snapshot().pc);
      if (nextLocation && nextLocation !== startLocation) {
        return { ok: true, pcBefore: snapshotBefore.pc, steps };
      }
    }

    return {
      ok: false,
      message: `Source step exceeded ${maxInstructions} machine instructions at ${formatWord(snapshotBefore.pc)}.`
    };
  }

  private stepOverSoftwareSource(simulator: SoftwareSimulator):
    | { ok: true; pcBefore: number; steps: number }
    | { ok: false; message: string } {
    const snapshotBefore = simulator.snapshot();
    const word = simulator.currentWord();
    // CALL is encoded as 1110aaaaaaaaaa. Ordinary instructions still advance
    // by a complete source statement rather than exposing machine instructions
    // through the C editor's source-step command.
    if (word === null || (word & 0xfc00) !== 0xe000) {
      return this.stepSoftwareSource(simulator);
    }

    const call = simulator.step();
    if (!call.ok) return { ok: false, message: call.message };
    const returnAddress = call.pcBefore + 1;
    const startLocation = this.getSoftwareSourceLocation(snapshotBefore.pc);
    let returnedFromCall = false;
    const maxInstructions = 5_000_000;

    for (let steps = 1; steps <= maxInstructions; steps += 1) {
      const snapshot = simulator.snapshot();
      if (!returnedFromCall && snapshot.pc === returnAddress) {
        returnedFromCall = true;
      }
      if (
        returnedFromCall
        && (!startLocation || this.getSoftwareSourceLocation(snapshot.pc) !== startLocation)
      ) {
        return { ok: true, pcBefore: snapshotBefore.pc, steps };
      }
      if (snapshot.halted) return { ok: true, pcBefore: snapshotBefore.pc, steps };

      const step = simulator.step();
      if (!step.ok) return { ok: false, message: step.message };
    }

    return {
      ok: false,
      message: `Step over exceeded ${maxInstructions} machine instructions from ${formatWord(snapshotBefore.pc)}.`
    };
  }

  private getSoftwareSourceLocation(address: number): string | null {
    const cEntries = this.softwareSourceMap.filter((entry) => entry.asmSourceName !== undefined);
    const entries = cEntries.length > 0 ? cEntries : this.softwareSourceMap;
    const entry = entries.find((candidate) => (candidate.address & 0xffff) === (address & 0xffff));
    return entry ? `${entry.sourceName.replace(/\\/g, '/').toLowerCase()}:${entry.line}` : null;
  }

  private async restoreStepOverBreakpoint(
    service: FlashService,
    session: HardwareStepOverSession
  ): Promise<{ ok: true } | { ok: false; message: string }> {
    this.hardwareStepOver = null;
    if (!session.temporaryBreakpoint) return { ok: true };

    const clear = await service.clearHardwareBreakpoint();
    if (!clear.ok) {
      return { ok: false, message: 'Temporary step-over breakpoint could not be cleared.' };
    }

    if (session.originalBreakpoint === null) return { ok: true };
    const restore = await service.setHardwareBreakpoint(session.originalBreakpoint);
    if (!restore.ok) {
      return { ok: false, message: 'The original hardware breakpoint could not be restored.' };
    }
    return { ok: true };
  }

  private async closeActiveTransport(): Promise<void> {
    const transport = this.activeTransport;
    this.activeTransport = null;
    this.flashService = null;
    this.hardwareSourceMap = [];
    this.hardwarePc = null;
    this.hardwareStepOver = null;
    if (!transport) return;
    try {
      await transport.close?.();
    } catch {
      // Best-effort cleanup: do not hide the debug command result.
    }
  }

  /**
   * ICE_STEP is a real chip instruction step. When a verified source map is
   * available, consume repeated real ICE steps until the current C/ASM source
   * location changes so the editor does not stop twice on one C statement.
   */
  private async stepHardwareSource(service: FlashService): Promise<HardwareSourceStepResult> {
    const startPc = this.hardwarePc;
    const startLocation = startPc === null ? null : getSourceLocation(this.hardwareSourceMap, startPc);
    const maxInstructions = 1024;
    let lastState: DebugReadState | null = null;

    for (let instructionCount = 1; instructionCount <= maxInstructions; instructionCount += 1) {
      const state = await service.stepHardwareDebug();
      if (!state.ok) {
        return { ok: false, message: state.message };
      }

      lastState = state;
      this.hardwarePc = state.pc ?? this.hardwarePc;
      const nextLocation = this.hardwarePc === null
        ? null
        : getSourceLocation(this.hardwareSourceMap, this.hardwarePc);

      if (
        startLocation === null
          ? nextLocation !== null
          : nextLocation !== null && nextLocation !== startLocation
      ) {
        return {
          ok: true,
          state,
          instructionCount,
          sourceMapped: true
        };
      }
    }

    if (lastState) {
      return {
        ok: true,
        state: lastState,
        instructionCount: maxInstructions,
        sourceMapped: false
      };
    }

    return { ok: false, message: 'Hardware source step did not produce a debug state.' };
  }

  private async createTransport(flash: { comPort: string; baudRate: number }): Promise<
    | { ok: true; transport: FlashTransport }
    | { ok: false; code: 'DEBUG_PORT_UNAVAILABLE' | 'DEBUG_TRANSPORT_UNAVAILABLE'; message: string }
  > {
    if (this.options.createTransport) {
      return { ok: true, transport: await this.options.createTransport() };
    }

    const adapter = this.options.serialAdapter ?? nodeSerialPortAdapter;
    const ports = await listSerialPorts(adapter);
    const selectedPort = flash.comPort || ports[0]?.path;

    if (!selectedPort) {
      return {
        ok: false,
        code: 'DEBUG_PORT_UNAVAILABLE',
        message: 'No serial port is available for hardware debug.'
      };
    }

    try {
      return {
        ok: true,
        transport: await SerialFlashTransport.open(
          {
            path: selectedPort,
            baudRate: flash.baudRate || FLASH_PROTOCOL.DEFAULT_BAUD_RATE
          },
          adapter
        )
      };
    } catch (error) {
      return {
        ok: false,
        code: 'DEBUG_TRANSPORT_UNAVAILABLE',
        message: formatDebugTransportOpenError(selectedPort, error)
      };
    }
  }
}

type HardwareSourceStepResult =
  | {
      ok: true;
      state: DebugReadState;
      instructionCount: number;
      sourceMapped: boolean;
    }
  | {
      ok: false;
    message: string;
    };

interface HardwareStepOverSession {
  target: number;
  originalBreakpoint: number | null;
  temporaryBreakpoint: boolean;
}

async function loadDebugSourceMap(
  projectPath: string,
  projectName: string,
  buildPath: string
): Promise<BuildSourceMapEntry[]> {
  const sourceMapPath = resolve(dirname(projectPath), buildPath, `${projectName}.sourcemap.json`);
  try {
    const parsed: unknown = JSON.parse(await readFile(sourceMapPath, 'utf8'));
    if (!Array.isArray(parsed)) return [];

    return parsed.filter(isBuildSourceMapEntry).map((entry) => ({
      ...entry,
      machineBytes: [...entry.machineBytes]
    }));
  } catch {
    // Hardware debug still works at ICE instruction granularity when the map
    // is unavailable, for example before the first successful build.
    return [];
  }
}

function isBuildSourceMapEntry(value: unknown): value is BuildSourceMapEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<BuildSourceMapEntry>;
  return Number.isInteger(entry.address)
    && typeof entry.sourceName === 'string'
    && Number.isInteger(entry.line)
    && Array.isArray(entry.machineBytes)
    && entry.machineBytes.every((byte) => Number.isInteger(byte));
}

function getSourceLocation(sourceMap: BuildSourceMapEntry[], address: number): string | null {
  const cEntries = sourceMap.filter((entry) => entry.asmSourceName !== undefined);
  const entries = cEntries.length > 0 ? cEntries : sourceMap;
  const entry = entries.find((candidate) => (candidate.address & 0xffff) === (address & 0xffff));
  return entry ? `${entry.sourceName.replace(/\\/g, '/').toLowerCase()}:${entry.line}` : null;
}

function getNextSourceAddress(sourceMap: BuildSourceMapEntry[], currentAddress: number): number | null {
  const entries = sourceMap
    .filter((entry) => entry.machineBytes.length > 0)
    .sort((left, right) => (left.address & 0xffff) - (right.address & 0xffff));
  const current = currentAddress & 0xffff;
  const currentLocation = getSourceLocation(entries, current);

  for (const entry of entries) {
    const address = entry.address & 0xffff;
    if (address <= current) continue;
    const location = getSourceLocation(entries, address);
    if (location !== null && location !== currentLocation) return address;
  }

  return null;
}

function formatWord(value: number): string {
  return `0x${(value & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

function formatDebugTransportOpenError(portPath: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : 'Serial debug transport is not configured yet.';
  const occupiedPattern = /access\s*denied|permission|busy|in use|cannot open|resource busy|\u62d2\u7edd|\u5360\u7528/i;
  if (occupiedPattern.test(detail)) {
    return `Serial port ${portPath} is occupied or unavailable for hardware debug. Close other writer/debug/serial tools and retry. (${detail})`;
  }

  return `Cannot open serial port ${portPath} for hardware debug. ${detail}`;
}
