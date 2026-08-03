import { describe, expect, it } from 'vitest';
import { KUN_SYSTEM_PROMPT } from './kun-system-prompt.js';

describe('KUN_SYSTEM_PROMPT', () => {
  it('enforces the HK64S103-only generation policy', () => {
    expect(KUN_SYSTEM_PROMPT).toContain('Generation policy:');
    expect(KUN_SYSTEM_PROMPT).toContain('Return raw source only');
    expect(KUN_SYSTEM_PROMPT).toContain('only for HK64S103');
    expect(KUN_SYSTEM_PROMPT).toContain('不支持其他芯片代码。');
    expect(KUN_SYSTEM_PROMPT).toContain('target-chip selection as the first mandatory gate');
    expect(KUN_SYSTEM_PROMPT).toContain('Do not ask about pins, polarity, clocks');
    expect(KUN_SYSTEM_PROMPT).toContain('you MUST call `request_user_input`');
    expect(KUN_SYSTEM_PROMPT).toContain('A. HK64S103（推荐）');
    expect(KUN_SYSTEM_PROMPT).toContain('D. 自定义输入');
    expect(KUN_SYSTEM_PROMPT).toContain('never ask those clarification questions only in assistant prose');
  });
});
