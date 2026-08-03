import { describe, expect, it } from 'vitest';
import { validateJsonText, validateRequiredKeys } from './device-data';

describe('device data validation', () => {
  it('reports invalid JSON without throwing', () => {
    const result = validateJsonText('{ "registers": { "BROKEN": ');

    expect(result.ok).toBe(false);
    expect(result.errors[0]).toContain('JSON');
  });

  it('checks required keys on parsed MCU data', () => {
    const result = validateRequiredKeys(
      {
        chip_model: 'HK64S8101',
        series: 'HK64S8',
        memory: {}
      },
      ['chip_model', 'series', 'memory', 'pins']
    );

    expect(result.ok).toBe(false);
    expect(result.errors).toContain('Missing required key: pins');
  });
});
