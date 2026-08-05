import type { EventEmitter } from 'node:events';
import {
  FLASH_PROTOCOL,
  decodeFlashFrame,
  type FlashBytes
} from '../shared/flash-protocol';
import type {
  FlashTransport,
  FlashTransportReadResult,
  FlashTransportError
} from '../shared/flash-service';

export interface SerialPortInfo {
  path: string;
  manufacturer: string;
  serialNumber: string;
}

export interface SerialOpenOptions {
  path: string;
  baudRate: number;
  dataBits?: 5 | 6 | 7 | 8;
  stopBits?: 1 | 2;
  parity?: 'none' | 'odd' | 'even';
}

export interface SerialPortLike extends EventEmitter {
  write(data: Uint8Array, callback: (error?: Error | null) => void): void;
  drain(callback: (error?: Error | null) => void): void;
  flush(callback: (error?: Error | null) => void): void;
  close(callback?: (error?: Error | null) => void): void;
}

export interface SerialPortAdapter {
  list(): Promise<Array<Partial<SerialPortInfo> & { path: string }>>;
  open(options: SerialOpenOptions): SerialPortLike | Promise<SerialPortLike>;
}

export interface SerialFlashTransportOptions {
  readTimeoutMs?: number;
}

export async function listSerialPorts(adapter: SerialPortAdapter): Promise<SerialPortInfo[]> {
  const ports = await adapter.list();
  return ports.map((port) => ({
    path: port.path,
    manufacturer: port.manufacturer ?? '',
    serialNumber: port.serialNumber ?? ''
  }));
}

export class SerialFlashTransport implements FlashTransport {
  private rxBuffer: FlashBytes = new Uint8Array();

  static async open(
    options: {
      path: string;
      baudRate?: number;
      stopBits?: 1 | 2;
      parity?: 'none' | 'odd' | 'even';
      readTimeoutMs?: number;
    },
    adapter: SerialPortAdapter
  ): Promise<SerialFlashTransport> {
    const port = await Promise.resolve(
      adapter.open({
        path: options.path,
        baudRate: options.baudRate ?? FLASH_PROTOCOL.DEFAULT_BAUD_RATE,
        dataBits: 8,
        stopBits: options.stopBits ?? 1,
        parity: options.parity ?? 'none'
      })
    );
    return new SerialFlashTransport(port, { readTimeoutMs: options.readTimeoutMs });
  }

  constructor(
    private readonly port: SerialPortLike,
    private readonly options: SerialFlashTransportOptions = {}
  ) {
    this.port.on('data', (data: Uint8Array) => {
      this.rxBuffer = concatBytes(this.rxBuffer, data);
    });
    // SerialPort emits an asynchronous error event in addition to callback
    // failures. Keep it attached so a disconnected/invalid COM port cannot
    // become an uncaught EventEmitter exception in the CLI or renderer.
    this.port.on('error', () => {
      // The command currently waiting on the transport will report the error
      // through its callback or timeout; the listener prevents process-level
      // crashes while that result is being assembled.
    });
  }

  async clearInput(): Promise<void> {
    this.rxBuffer = new Uint8Array();
    await callSerialCallback((callback) => this.port.flush(callback));
  }

  async write(data: FlashBytes): Promise<void> {
    await callSerialCallback((callback) => this.port.write(data, callback));
    await callSerialCallback((callback) => this.port.drain(callback));
  }

  async readFrame(timeoutMs?: number): Promise<FlashTransportReadResult> {
    const timeoutAt = Date.now() + (timeoutMs ?? this.options.readTimeoutMs ?? 8000);

    while (Date.now() <= timeoutAt) {
      if (this.rxBuffer.length === 0) {
        await delay(1);
        continue;
      }

      const decoded = decodeFlashFrame(this.rxBuffer);
      if (decoded.ok) {
        this.rxBuffer = this.rxBuffer.slice(decoded.bytesConsumed);
        return { ok: true, frame: decoded.frame };
      }

      if (decoded.error !== 'NEED_MORE_DATA') {
        this.rxBuffer = this.rxBuffer.slice(decoded.bytesConsumed);
        return { ok: false, error: mapDecodeError(decoded.error) };
      }

      await delay(1);
    }

    return { ok: false, error: 'TIMEOUT' };
  }

  async close(): Promise<void> {
    await callSerialCallback((callback) => this.port.close(callback));
  }
}

function mapDecodeError(error: 'FRAME_HEADER_NOT_FOUND' | 'PAYLOAD_TOO_LARGE' | 'CRC_MISMATCH'): FlashTransportError {
  return error;
}

function concatBytes(left: Uint8Array, right: Uint8Array): FlashBytes {
  const combined = new Uint8Array(left.length + right.length);
  combined.set(left, 0);
  combined.set(right, left.length);
  return combined;
}

function callSerialCallback(operation: (callback: (error?: Error | null) => void) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    operation((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
