export type MemoryRegionId = 'sfr' | 'sram' | 'code';

export interface DebugSfrRegister {
  name: string;
  addressInt: number;
  kind: string;
}

export interface RegisterTreeRow {
  property: string;
  value: string;
  addressInt: number;
  name: string;
  changed: boolean;
}

export interface WatchExpressionRow {
  name: string;
  value: string;
  type: string;
  known: boolean;
}

export interface DebugVariableSymbol {
  name: string;
  address: number;
  size: number;
  typeName: string;
}

export interface DebugVariableRow {
  name: string;
  value: string;
  type: string;
  addressInt: number;
  size: number;
  known: boolean;
  changed: boolean;
}

export interface MemoryHexRow {
  address: number;
  bytes: number[];
  changedFlags: boolean[];
}

export interface CodeWordRow {
  address: number;
  words: number[];
}

export const CANNOT_EVALUATE = '<cannot evaluate>';

export const DEFAULT_WATCH_EXPRESSIONS = [
  'PC',
  'STATUS',
  'PA_PIO',
  'PA_POE',
  'PA_IOPE',
  'PA_IOS'
] as const;

export const MEMORY_REGION_BASE: Record<MemoryRegionId, number> = {
  sfr: 0x00,
  sram: 0x80,
  code: 0x0000
};

/** Core SFR addresses that may be absent from register_set.json. */
const WELL_KNOWN_SFR_ADDRESSES: Record<string, number> = {
  STATUS: 0x04
};

export function formatHexByte(value: number): string {
  return `0x${(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

export function formatHexWord(value: number): string {
  return `0x${(value & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

/** ASM IDE memory dump uses 8 hex digits (e.g. 0x00000080:). */
export function formatMemoryDumpAddress(value: number): string {
  return `0x${(value >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

export function formatRegisterTreeProperty(addressInt: number, name: string): string {
  return `${formatHexByte(addressInt)} ${name}`;
}

export function formatRegisterTreeValue(value: number): string {
  const byte = value & 0xff;
  const binary = byte.toString(2).padStart(8, '0');
  return `${formatHexByte(byte)} ${binary}`;
}

export function buildRegisterTreeRows(
  registers: DebugSfrRegister[],
  sfrBytes: number[],
  previousSfrBytes: number[] = []
): RegisterTreeRow[] {
  return registers
    .filter((register) => register.kind.toUpperCase() === 'SFR')
    .slice()
    .sort((left, right) => left.addressInt - right.addressInt || left.name.localeCompare(right.name))
    .map((register) => {
      const value = getByteAt(sfrBytes, register.addressInt);
      const previous = getByteAt(previousSfrBytes, register.addressInt);
      return {
        property: formatRegisterTreeProperty(register.addressInt, register.name),
        value: value === null ? CANNOT_EVALUATE : formatRegisterTreeValue(value),
        addressInt: register.addressInt,
        name: register.name,
        changed: value !== null && previous !== null && value !== previous
      };
    });
}

export function parseMemoryAddressInput(input: string, fallback = 0): number {
  const trimmed = input.trim();
  if (!trimmed) return fallback & 0xffff;
  const normalized = trimmed.toLowerCase().startsWith('0x') ? trimmed.slice(2) : trimmed;
  const parsed = Number.parseInt(normalized, 16);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback & 0xffff;
  return parsed & 0xffff;
}

export function resolveMemoryViewBase(options: {
  region: MemoryRegionId;
  addressInput: string;
  locked: boolean;
  cursorAddress: number | null;
}): number {
  const regionBase = MEMORY_REGION_BASE[options.region];
  if (options.locked) {
    return parseMemoryAddressInput(options.addressInput, regionBase);
  }
  if (options.region === 'code' && options.cursorAddress !== null) {
    return options.cursorAddress & 0xffff;
  }
  return regionBase;
}

export function buildMemoryHexRows(options: {
  bytes: number[];
  previousBytes?: number[];
  regionBase: number;
  viewBase: number;
  bytesPerRow?: number;
  maxRows?: number;
}): MemoryHexRow[] {
  const bytesPerRow = options.bytesPerRow ?? 16;
  const maxRows = options.maxRows ?? 16;
  const previousBytes = options.previousBytes ?? [];
  const startOffset = Math.max(0, (options.viewBase & 0xffff) - (options.regionBase & 0xffff));
  const rows: MemoryHexRow[] = [];

  for (let rowIndex = 0; rowIndex < maxRows; rowIndex += 1) {
    const offset = startOffset + rowIndex * bytesPerRow;
    if (offset >= options.bytes.length) break;
    const slice = options.bytes.slice(offset, offset + bytesPerRow);
    if (slice.length === 0) break;
    rows.push({
      address: (options.regionBase + offset) & 0xffff,
      bytes: slice.map((value) => value & 0xff),
      changedFlags: slice.map((value, index) => {
        const previous = previousBytes[offset + index];
        return previous !== undefined && (previous & 0xff) !== (value & 0xff);
      })
    });
  }

  return rows;
}

export function formatMemoryHexLine(row: MemoryHexRow): string {
  const hex = row.bytes.map((value) => (value & 0xff).toString(16).toUpperCase().padStart(2, '0')).join(' ');
  return `${formatMemoryDumpAddress(row.address)}: ${hex}`;
}

/**
 * Program memory is word addressed. The compiler emits each word as little-endian
 * bytes, while the debugger displays it in the same four-hex-digit form as the ASM IDE.
 */
export function buildCodeWordRows(options: {
  bytes: number[];
  viewAddress: number;
  wordsPerRow?: number;
  maxRows?: number;
}): CodeWordRow[] {
  const wordsPerRow = options.wordsPerRow ?? 8;
  const maxRows = options.maxRows ?? 16;
  const firstWord = options.viewAddress & 0xffff;
  const rows: CodeWordRow[] = [];

  for (let rowIndex = 0; rowIndex < maxRows; rowIndex += 1) {
    const rowAddress = (firstWord + rowIndex * wordsPerRow) & 0xffff;
    const byteOffset = rowAddress * 2;
    if (byteOffset >= options.bytes.length) break;

    const words: number[] = [];
    for (let wordIndex = 0; wordIndex < wordsPerRow; wordIndex += 1) {
      const offset = byteOffset + wordIndex * 2;
      const low = options.bytes[offset];
      if (low === undefined) break;
      const high = options.bytes[offset + 1] ?? 0;
      words.push(((high & 0xff) << 8) | (low & 0xff));
    }
    if (words.length === 0) break;
    rows.push({ address: rowAddress, words });
  }

  return rows;
}

export function evaluateWatchExpression(
  expression: string,
  context: {
    registers: DebugSfrRegister[];
    sfrBytes: number[];
    cursorAddress: number | null;
    enableRegisterWatch?: boolean;
  }
): WatchExpressionRow {
  const name = expression.trim();
  if (!name) {
    return { name: expression, value: CANNOT_EVALUATE, type: '', known: false };
  }

  const upper = name.toUpperCase();
  if (upper === 'PC') {
    if (context.cursorAddress === null) {
      return { name: 'PC', value: CANNOT_EVALUATE, type: 'word', known: false };
    }
    return {
      name: 'PC',
      value: formatHexWord(context.cursorAddress),
      type: 'word',
      known: true
    };
  }

  if (context.enableRegisterWatch === false) {
    return { name, value: CANNOT_EVALUATE, type: guessWatchType(upper), known: false };
  }

  const addressLiteral = parseWatchAddressLiteral(name);
  if (addressLiteral !== null) {
    const value = getByteAt(context.sfrBytes, addressLiteral);
    return {
      name,
      value: value === null ? CANNOT_EVALUATE : formatHexByte(value),
      type: 'uchar',
      known: value !== null
    };
  }

  const register = context.registers.find(
    (entry) => entry.name.toUpperCase() === upper || entry.name === name
  );
  const addressInt = register?.addressInt ?? WELL_KNOWN_SFR_ADDRESSES[upper];
  if (addressInt === undefined) {
    return { name, value: CANNOT_EVALUATE, type: guessWatchType(upper), known: false };
  }

  const value = getByteAt(context.sfrBytes, addressInt);
  return {
    name: register?.name ?? name,
    value: value === null ? CANNOT_EVALUATE : formatHexByte(value),
    type: upper === 'STATUS' || upper === 'ACC' ? 'sfr' : 'uchar',
    known: value !== null
  };
}

export function buildWatchRows(
  expressions: string[],
  context: {
    registers: DebugSfrRegister[];
    sfrBytes: number[];
    cursorAddress: number | null;
    enableRegisterWatch?: boolean;
  }
): WatchExpressionRow[] {
  return expressions.map((expression) => evaluateWatchExpression(expression, context));
}

export function collectDebugVariableSymbols(
  entries: Array<{
    symbolRefs?: Array<{
      name: string;
      kind: string;
      address?: number;
      size?: number;
      typeName?: string;
    }>;
  }>
): DebugVariableSymbol[] {
  const symbols = new Map<string, DebugVariableSymbol>();

  for (const entry of entries) {
    for (const symbol of entry.symbolRefs ?? []) {
      if (symbol.kind !== 'variable' || !Number.isInteger(symbol.address) || !Number.isInteger(symbol.size)) {
        continue;
      }
      const size = Math.max(1, symbol.size ?? 1);
      const key = `${symbol.name}:${symbol.address}:${size}`;
      if (symbols.has(key)) continue;
      symbols.set(key, {
        name: symbol.name,
        address: (symbol.address as number) & 0xff,
        size,
        typeName: symbol.typeName ?? 'unsigned char'
      });
    }
  }

  return [...symbols.values()].sort(
    (left, right) => left.address - right.address || left.name.localeCompare(right.name)
  );
}

export function buildDebugVariableRows(options: {
  symbols: DebugVariableSymbol[];
  sfrBytes: number[];
  sramBytes: number[];
  previousSfrBytes?: number[];
  previousSramBytes?: number[];
}): DebugVariableRow[] {
  const previousSfrBytes = options.previousSfrBytes ?? [];
  const previousSramBytes = options.previousSramBytes ?? [];

  return options.symbols.map((symbol) => {
    const values = readDebugMemoryBytes(symbol.address, symbol.size, options.sfrBytes, options.sramBytes);
    const previousValues = readDebugMemoryBytes(
      symbol.address,
      symbol.size,
      previousSfrBytes,
      previousSramBytes
    );
    const known = values.every((value) => value !== null);
    const changed = known
      && previousValues.every((value) => value !== null)
      && values.some((value, index) => value !== previousValues[index]);

    return {
      name: symbol.name,
      value: known
        ? formatDebugVariableValue(values as number[])
        : CANNOT_EVALUATE,
      type: symbol.typeName,
      addressInt: symbol.address,
      size: symbol.size,
      known,
      changed
    };
  });
}

export function normalizeWatchExpression(expression: string): string | null {
  const trimmed = expression.trim();
  if (!trimmed) return null;
  return trimmed;
}

function parseWatchAddressLiteral(expression: string): number | null {
  const trimmed = expression.trim();
  if (!/^0x[0-9a-fA-F]+$/i.test(trimmed) && !/^[0-9a-fA-F]+H$/i.test(trimmed)) {
    return null;
  }
  if (/H$/i.test(trimmed)) {
    const parsed = Number.parseInt(trimmed.slice(0, -1), 16);
    return Number.isFinite(parsed) ? parsed & 0xff : null;
  }
  const parsed = Number.parseInt(trimmed.slice(2), 16);
  return Number.isFinite(parsed) ? parsed & 0xffff : null;
}

function guessWatchType(upperName: string): string {
  if (upperName === 'PC') return 'word';
  if (upperName === 'STATUS' || upperName === 'ACC') return 'sfr';
  return 'uchar';
}

function getByteAt(bytes: number[], addressInt: number): number | null {
  if (addressInt < 0 || addressInt >= bytes.length) return null;
  const value = bytes[addressInt];
  return typeof value === 'number' && Number.isFinite(value) ? value & 0xff : null;
}

function readDebugMemoryBytes(
  address: number,
  size: number,
  sfrBytes: number[],
  sramBytes: number[]
): Array<number | null> {
  return Array.from({ length: Math.max(1, size) }, (_value, index) => {
    const currentAddress = (address + index) & 0xff;
    if (currentAddress < 0x80) return getByteAt(sfrBytes, currentAddress);
    return getByteAt(sramBytes, currentAddress - 0x80);
  });
}

function formatDebugVariableValue(values: number[]): string {
  if (values.length === 1) return formatHexByte(values[0] ?? 0);
  if (values.length === 2) return formatHexWord((values[0] ?? 0) | ((values[1] ?? 0) << 8));
  return values.map((value) => formatHexByte(value)).join(' ');
}
