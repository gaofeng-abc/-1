import { spawn as spawnChildProcess, type ChildProcessWithoutNullStreams, type SpawnOptions } from 'node:child_process';
import type { EventEmitter } from 'node:events';
import type { KunLocalServiceLaunch } from '../shared/kun-runtime';

export interface KunChildProcessLike {
  pid?: number;
  stdout: EventEmitter;
  stderr: EventEmitter;
  once(event: 'exit' | 'error', listener: (...args: unknown[]) => void): unknown;
  kill(signal?: NodeJS.Signals): unknown;
}

export interface KunReadyInfo {
  service?: string;
  mode?: string;
  host?: string;
  port?: number;
  message?: string;
  [key: string]: unknown;
}

export type KunLocalServiceStatus =
  | {
      status: 'stopped';
      baseUrl?: string;
      pid?: number;
      ready?: KunReadyInfo;
      message: string;
    }
  | {
      status: 'starting';
      baseUrl: string;
      pid?: number;
      ready?: KunReadyInfo;
      message: string;
    }
  | {
      status: 'running';
      baseUrl: string;
      pid?: number;
      ready?: KunReadyInfo;
      message: string;
    }
  | {
      status: 'failed';
      baseUrl?: string;
      pid?: number;
      ready?: KunReadyInfo;
      message: string;
    };

type SpawnKunProcess = (
  command: string,
  args: string[],
  options: SpawnOptions
) => KunChildProcessLike;

export class KunLocalServiceManager {
  private readonly spawn: SpawnKunProcess;
  private child: KunChildProcessLike | null = null;
  private status: KunLocalServiceStatus = {
    status: 'stopped',
    message: 'Kun local service is stopped.'
  };
  private starting: Promise<KunLocalServiceStatus> | null = null;

  constructor(options: { spawn?: SpawnKunProcess } = {}) {
    this.spawn = options.spawn ?? defaultSpawnKunProcess;
  }

  getStatus(): KunLocalServiceStatus {
    return { ...this.status };
  }

  start(launch: KunLocalServiceLaunch): Promise<KunLocalServiceStatus> {
    if (this.status.status === 'running') {
      return Promise.resolve(this.getStatus());
    }
    if (this.starting) {
      return this.starting;
    }

    const child = this.spawn(launch.executable, launch.args, {
      cwd: launch.cwd,
      windowsHide: true,
      env: process.env
    });
    this.child = child;
    this.status = {
      status: 'starting',
      baseUrl: launch.baseUrl,
      pid: child.pid,
      message: `Starting Kun local service at ${launch.baseUrl}.`
    };

    this.starting = new Promise<KunLocalServiceStatus>((resolve, reject) => {
      let stdoutBuffer = '';
      let stderrBuffer = '';

      const fail = (message: string): void => {
        this.status = {
          status: 'failed',
          baseUrl: launch.baseUrl,
          pid: child.pid,
          message
        };
        this.starting = null;
        reject(new Error(message));
      };

      child.stdout.on('data', (chunk: Buffer | string) => {
        stdoutBuffer += chunk.toString();
        const ready = parseKunReady(stdoutBuffer);
        if (!ready) return;

        this.status = {
          status: 'running',
          baseUrl: launch.baseUrl,
          pid: child.pid,
          ready,
          message: ready.message ?? `Kun local service is running at ${launch.baseUrl}.`
        };
        this.starting = null;
        resolve(this.getStatus());
      });

      child.stderr.on('data', (chunk: Buffer | string) => {
        stderrBuffer += chunk.toString();
      });

      child.once('error', (error) => {
        fail(error instanceof Error ? error.message : 'Kun local service failed to start.');
      });

      child.once('exit', (code) => {
        if (this.status.status === 'running') {
          this.child = null;
          this.status = {
            status: 'stopped',
            baseUrl: launch.baseUrl,
            message: `Kun local service exited with code ${String(code)}.`
          };
          return;
        }
        fail(stderrBuffer.trim() || `Kun local service exited with code ${String(code)} before ready.`);
      });
    });

    return this.starting;
  }

  stop(): KunLocalServiceStatus {
    if (this.child) {
      this.child.kill('SIGTERM');
    }
    this.child = null;
    this.starting = null;
    this.status = {
      status: 'stopped',
      message: 'Kun local service is stopped.'
    };
    return this.getStatus();
  }
}

function parseKunReady(output: string): KunReadyInfo | null {
  const line = output
    .split(/\r?\n/)
    .find((candidate) => candidate.startsWith('KUN_READY '));
  if (!line) return null;

  try {
    return JSON.parse(line.slice('KUN_READY '.length)) as KunReadyInfo;
  } catch {
    return {
      message: 'Kun local service reported ready.'
    };
  }
}

function defaultSpawnKunProcess(command: string, args: string[], options: SpawnOptions): ChildProcessWithoutNullStreams {
  return spawnChildProcess(command, args, {
    ...options,
    stdio: 'pipe'
  });
}
