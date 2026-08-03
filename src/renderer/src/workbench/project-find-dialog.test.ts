import { describe, expect, it } from 'vitest';
import { escapeRegularExpression } from './project-find-dialog';

describe('project find dialog helpers', () => {
  it('escapes regular expression metacharacters for literal search', () => {
    expect(escapeRegularExpression('PA_PIO[0]')).toBe('PA_PIO\\[0\\]');
    expect(escapeRegularExpression('a.b*c?')).toBe('a\\.b\\*c\\?');
  });
});
