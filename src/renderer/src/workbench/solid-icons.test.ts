import { describe, expect, it } from 'vitest';
import { getSolidIconName, getSolidIconTone } from './solid-icons';

describe('solid IDE icons', () => {
  it('uses the same icon for toolbar and menu ids that represent the same command', () => {
    expect(getSolidIconName('open-file')).toBe(getSolidIconName('open-project'));
    expect(getSolidIconName('target-options')).toBe(getSolidIconName('options'));
    expect(getSolidIconName('writer-option')).toBe(getSolidIconName('option'));
    expect(getSolidIconName('build-project')).toBe(getSolidIconName('build'));
  });

  it('assigns semantic tones to build/run and stop/error commands', () => {
    expect(getSolidIconTone('build-project')).toBe('success');
    expect(getSolidIconTone('run-debug')).toBe('success');
    expect(getSolidIconTone('stop-debug')).toBe('danger');
    expect(getSolidIconTone('close-project')).toBe('danger');
  });
});
