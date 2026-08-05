import { SerialPort } from 'serialport';
import type { SerialPortAdapter, SerialPortLike, SerialOpenOptions, SerialPortInfo } from './serial-flash-transport';

export const nodeSerialPortAdapter: SerialPortAdapter = {
  async list(): Promise<SerialPortInfo[]> {
    const ports = await SerialPort.list();
    return ports.map((port) => ({
      path: port.path,
      manufacturer: port.manufacturer ?? '',
      serialNumber: port.serialNumber ?? ''
    }));
  },

  async open(options: SerialOpenOptions): Promise<SerialPortLike> {
    const port = new SerialPort({
      path: options.path,
      baudRate: options.baudRate,
      dataBits: options.dataBits ?? 8,
      parity: options.parity ?? 'none',
      stopBits: options.stopBits ?? 1,
      autoOpen: false
    });
    // Attach the listener before opening. Native serialport can emit an
    // asynchronous error during open/drain before the transport wrapper has
    // been constructed; EventEmitter would otherwise terminate the process.
    port.on('error', () => {
      // The open/drain callback carries the actionable error to the caller.
    });

    await new Promise<void>((resolve, reject) => {
      port.open((error) => {
        if (error) reject(error);
        else resolve();
      });
    });

    return port as unknown as SerialPortLike;
  }
};
