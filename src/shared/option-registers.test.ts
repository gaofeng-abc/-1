import { describe, expect, it } from 'vitest';
import {
  describeOptionByteMismatch,
  formatOptionVerifyMismatch,
  getOptionRegisters,
  isOptionBitEnabled,
  parseOptionByteValue,
  setOptionBitValue
} from './option-registers';

describe('option register data', () => {
  it('extracts OPTION registers sorted by numeric address', () => {
    const registers = getOptionRegisters({
      registers: {
        PA: {
          name: 'PA',
          address: '10H',
          address_int: 16,
          kind: 'SFR',
          reset_value: '0x00',
          bit_fields: {}
        },
        OPT_OSC16M: {
          name: 'OPT_OSC16M',
          address: '01H',
          address_int: 1,
          kind: 'OPTION',
          reset_value: '0x00',
          bit_fields: {
            bit0: {
              field: 'OSC_EN',
              description: 'Enable oscillator',
              details: ['0: disabled', '1: enabled']
            }
          }
        },
        OPT_LVR: {
          name: 'OPT_LVR',
          address: '00H',
          address_int: 0,
          kind: 'OPTION',
          reset_value: '0x03',
          bit_fields: {
            bit7: {
              field: 'RESERVED',
              description: 'Reserved',
              details: []
            }
          }
        }
      }
    });

    expect(registers.map((register) => register.name)).toEqual(['OPT_LVR', 'OPT_OSC16M']);
    expect(registers[0]).toMatchObject({
      address: '00H',
      addressInt: 0,
      resetValue: '0x03'
    });
    expect(registers[0].bitFields[0]).toEqual({
      bit: 'bit7',
      field: 'RESERVED',
      description: 'Reserved',
      details: [],
      reserved: true
    });
    expect(registers[1].bitFields[0].details).toEqual(['0: disabled', '1: enabled']);
  });

  it('returns an empty list for malformed register data', () => {
    expect(getOptionRegisters(null)).toEqual([]);
    expect(getOptionRegisters({ registers: [] })).toEqual([]);
  });

  it('parses OPTION byte values and updates individual bits', () => {
    expect(parseOptionByteValue('0x03')).toBe(3);
    expect(parseOptionByteValue('0AH')).toBe(10);
    expect(parseOptionByteValue('broken')).toBe(0);

    expect(setOptionBitValue(0x00, 'bit3', true)).toBe(0x08);
    expect(setOptionBitValue(0x0f, 'bit1', false)).toBe(0x0d);
    expect(setOptionBitValue(0x00, 'unknown', true)).toBe(0x00);
    expect(isOptionBitEnabled(0x08, 'bit3')).toBe(true);
    expect(isOptionBitEnabled(0x08, 'bit2')).toBe(false);
    expect(isOptionBitEnabled(0x08, 'unknown')).toBe(false);
  });

  it('describes OPTION verify mismatches with register and bit field names', () => {
    const registers = getOptionRegisters({
      registers: {
        OPT_LVR: {
          name: 'OPT_LVR',
          address: '00H',
          address_int: 0,
          kind: 'OPTION',
          reset_value: '0x00',
          bit_fields: {
            bit2: { field: 'PROTECT', description: 'protect', details: [] },
            bit0: { field: 'RESERVED', description: 'reserved', details: [] }
          }
        }
      }
    });

    const mismatch = describeOptionByteMismatch(0, 0x00, 0x04, registers);
    expect(mismatch).toMatchObject({
      address: 0,
      expected: 0x00,
      actual: 0x04,
      registerName: 'OPT_LVR',
      changedBits: ['bit2/PROTECT']
    });
    expect(formatOptionVerifyMismatch(mismatch)).toContain('OPT_LVR');
    expect(formatOptionVerifyMismatch(mismatch)).toContain('bits=bit2/PROTECT');
  });
});
