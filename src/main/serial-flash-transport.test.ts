import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { FLASH_COMMANDS, encodeFlashFrame } from '../shared/flash-protocol';
import {
  SerialFlashTransport,
  listSerialPorts,
  type SerialPortAdapter,
  type SerialPortLike
} from './serial-flash-transport';

class FakeSerialPort extends EventEmitter implements SerialPortLike {
  readonly writes: Buffer[] = [];
  flushCount = 0;
  drainCount = 0;
  closeCount = 0;

  write(data: Uint8Array, callback: (error?: Error | null) => void): void {
    this.writes.push(Buffer.from(data));
    callback(null);
  }

  drain(callback: (error?: Error | null) => void): void {
    this.drainCount += 1;
    callback(null);
  }

  flush(callback: (error?: Error | null) => void): void {
    this.flushCount += 1;
    callback(null);
  }

  close(callback?: (error?: Error | null) => void): void {
    this.closeCount += 1;
    callback?.(null);
  }
}

describe('serial flash transport', () => {
  it('lists serial ports through the injected adapter', async () => {
    const adapter: SerialPortAdapter = {
      list: async () => [
        { path: 'COM3', manufacturer: 'HK', serialNumber: '001' },
        { path: 'COM4' }
      ],
      open: () => new FakeSerialPort()
    };

    await expect(listSerialPorts(adapter)).resolves.toEqual([
      { path: 'COM3', manufacturer: 'HK', serialNumber: '001' },
      { path: 'COM4', manufacturer: '', serialNumber: '' }
    ]);
  });

  it('opens serial ports as 115200 8N1 by default', async () => {
    const opened: Array<{
      path: string;
      baudRate: number;
      dataBits?: 5 | 6 | 7 | 8;
      stopBits?: 1 | 2;
      parity?: 'none' | 'odd' | 'even';
    }> = [];
    const adapter: SerialPortAdapter = {
      list: async () => [],
      open: (options) => {
        opened.push(options);
        return new FakeSerialPort();
      }
    };

    await SerialFlashTransport.open({ path: 'COM9' }, adapter);

    expect(opened).toEqual([
      {
        path: 'COM9',
        baudRate: 115200,
        dataBits: 8,
        stopBits: 1,
        parity: 'none'
      }
    ]);
  });

  it('forwards custom baud, stopBits, and parity when opening a serial transport', async () => {
    const opened: Array<{
      path: string;
      baudRate: number;
      dataBits?: 5 | 6 | 7 | 8;
      stopBits?: 1 | 2;
      parity?: 'none' | 'odd' | 'even';
    }> = [];
    const adapter: SerialPortAdapter = {
      list: async () => [],
      open: (options) => {
        opened.push(options);
        return new FakeSerialPort();
      }
    };

    await SerialFlashTransport.open(
      {
        path: 'COM7',
        baudRate: 57600,
        stopBits: 2,
        parity: 'even'
      },
      adapter
    );

    expect(opened).toEqual([
      {
        path: 'COM7',
        baudRate: 57600,
        dataBits: 8,
        stopBits: 2,
        parity: 'even'
      }
    ]);
  });

  it('flushes stale input before writing and draining a frame', async () => {
    const port = new FakeSerialPort();
    const transport = new SerialFlashTransport(port, { readTimeoutMs: 20 });
    const frame = encodeFlashFrame(FLASH_COMMANDS.CMD_TARGET_POWER_RESET);

    await transport.clearInput();
    await transport.write(frame);

    expect(port.flushCount).toBe(1);
    expect(port.drainCount).toBe(1);
    expect(port.writes).toEqual([Buffer.from(frame)]);
  });

  it('parses frames from chunked serial data', async () => {
    const port = new FakeSerialPort();
    const transport = new SerialFlashTransport(port, { readTimeoutMs: 50 });
    const frame = encodeFlashFrame(FLASH_COMMANDS.CMD_TARGET_POWER_RESET | 0x80, Uint8Array.from([0x00]));

    const pending = transport.readFrame();
    port.emit('data', Buffer.from(frame.slice(0, 3)));
    port.emit('data', Buffer.from(frame.slice(3)));

    await expect(pending).resolves.toEqual({
      ok: true,
      frame: {
        command: FLASH_COMMANDS.CMD_TARGET_POWER_RESET | 0x80,
        payload: Uint8Array.from([0x00])
      }
    });
  });

  it('reports timeout when no complete frame arrives', async () => {
    const port = new FakeSerialPort();
    const transport = new SerialFlashTransport(port, { readTimeoutMs: 1 });

    await expect(transport.readFrame()).resolves.toEqual({ ok: false, error: 'TIMEOUT' });
  });

  it('allows a command-specific read timeout to override the default transport timeout', async () => {
    const port = new FakeSerialPort();
    const transport = new SerialFlashTransport(port, { readTimeoutMs: 100 });

    const startedAt = Date.now();
    await expect(transport.readFrame(1)).resolves.toEqual({ ok: false, error: 'TIMEOUT' });

    expect(Date.now() - startedAt).toBeLessThan(60);
  });

  it('closes the underlying serial port on request', async () => {
    const port = new FakeSerialPort();
    const transport = new SerialFlashTransport(port, { readTimeoutMs: 20 });

    await transport.close();

    expect(port.closeCount).toBe(1);
  });

  it('keeps asynchronous serial errors from becoming uncaught EventEmitter errors', async () => {
    const port = new FakeSerialPort();
    const transport = new SerialFlashTransport(port, { readTimeoutMs: 1 });

    expect(() => port.emit('error', new Error('COM port disconnected'))).not.toThrow();
    await expect(transport.readFrame()).resolves.toEqual({ ok: false, error: 'TIMEOUT' });
  });
});
