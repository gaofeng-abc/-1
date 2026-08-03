export interface OptionBitField {
  bit: string;
  field: string;
  description: string;
  details: string[];
  reserved: boolean;
}

export interface OptionRegister {
  name: string;
  address: string;
  addressInt: number;
  resetValue: string;
  bitFields: OptionBitField[];
}

interface RawRegister {
  name?: unknown;
  address?: unknown;
  address_int?: unknown;
  kind?: unknown;
  reset_value?: unknown;
  bit_fields?: unknown;
}

interface RawBitField {
  field?: unknown;
  description?: unknown;
  details?: unknown;
}

export function getOptionRegisters(input: unknown): OptionRegister[] {
  if (!input || typeof input !== 'object') return [];

  const registers = (input as { registers?: unknown }).registers;
  if (!registers || typeof registers !== 'object' || Array.isArray(registers)) return [];

  return Object.values(registers)
    .filter((register): register is RawRegister => isOptionRegister(register))
    .map((register) => ({
      name: readString(register.name),
      address: readString(register.address),
      addressInt: readNumber(register.address_int),
      resetValue: readString(register.reset_value, '0x00'),
      bitFields: normalizeBitFields(register.bit_fields)
    }))
    .sort((left, right) => left.addressInt - right.addressInt || left.name.localeCompare(right.name));
}

export function parseOptionByteValue(value: string): number {
  const trimmed = value.trim();
  const parsed = trimmed.endsWith('H')
    ? Number.parseInt(trimmed.slice(0, -1), 16)
    : Number.parseInt(trimmed, 0);

  if (!Number.isFinite(parsed) || Number.isNaN(parsed)) return 0;
  return Math.max(0, Math.min(0xff, parsed));
}

export function setOptionBitValue(value: number, bit: string, enabled: boolean): number {
  const bitNumber = readBitNumber(bit);
  if (bitNumber < 0 || bitNumber > 7) return value & 0xff;

  const mask = 1 << bitNumber;
  return enabled ? (value | mask) & 0xff : (value & ~mask) & 0xff;
}

export function isOptionBitEnabled(value: number, bit: string): boolean {
  const bitNumber = readBitNumber(bit);
  if (bitNumber < 0 || bitNumber > 7) return false;

  return (value & (1 << bitNumber)) !== 0;
}

export interface OptionVerifyMismatch {
  address: number;
  expected: number;
  actual: number;
  registerName?: string;
  changedBits: string[];
}

/** Map a single-byte OPTION verify mismatch to register/bit field names. */
export function describeOptionByteMismatch(
  address: number,
  expected: number,
  actual: number,
  registers: OptionRegister[]
): OptionVerifyMismatch {
  const register = registers.find((entry) => entry.addressInt === address);
  const xor = (expected ^ actual) & 0xff;
  const changedBits: string[] = [];

  if (register) {
    for (const bitField of register.bitFields) {
      const bitNumber = readBitNumber(bitField.bit);
      if (bitNumber < 0 || bitNumber > 7) continue;
      if ((xor & (1 << bitNumber)) === 0) continue;
      changedBits.push(`${bitField.bit}/${bitField.field}`);
    }
  } else {
    for (let bit = 0; bit < 8; bit += 1) {
      if ((xor & (1 << bit)) !== 0) changedBits.push(`bit${bit}`);
    }
  }

  return {
    address,
    expected,
    actual,
    ...(register ? { registerName: register.name } : {}),
    changedBits
  };
}

export function formatOptionVerifyMismatch(mismatch: OptionVerifyMismatch): string {
  const registerPart = mismatch.registerName ? ` ${mismatch.registerName}` : '';
  const bitsPart =
    mismatch.changedBits.length > 0 ? ` bits=${mismatch.changedBits.join(',')}` : '';
  return (
    `OPTION verify mismatch${registerPart}`
    + ` at 0x${mismatch.address.toString(16).toUpperCase().padStart(2, '0')}`
    + ` expected=0x${mismatch.expected.toString(16).toUpperCase().padStart(2, '0')}`
    + ` actual=0x${mismatch.actual.toString(16).toUpperCase().padStart(2, '0')}`
    + `${bitsPart}`
  );
}

function isOptionRegister(value: unknown): value is RawRegister {
  return Boolean(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      readString((value as RawRegister).kind).toUpperCase() === 'OPTION'
  );
}

function normalizeBitFields(value: unknown): OptionBitField[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];

  return Object.entries(value as Record<string, RawBitField>)
    .map(([bit, field]) => {
      const fieldName = readString(field.field);
      return {
        bit,
        field: fieldName,
        description: readString(field.description),
        details: Array.isArray(field.details)
          ? field.details.filter((detail): detail is string => typeof detail === 'string')
          : [],
        reserved: fieldName.toUpperCase() === 'RESERVED'
      };
    })
    .sort((left, right) => readBitNumber(right.bit) - readBitNumber(left.bit));
}

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function readNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
}

function readBitNumber(bit: string): number {
  const match = /bit(\d+)/i.exec(bit);
  return match ? Number(match[1]) : -1;
}
