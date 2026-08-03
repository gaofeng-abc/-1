import { describe, expect, it } from 'vitest';
import {
  createMcuTargetRejectedResponse,
  evaluateMcuGenerationGate,
  MCU_SELECTION_QUESTION,
  MCU_SELECTION_REQUIRED_RESPONSE,
  MCU_TARGET_REJECTED_RESPONSE
} from './mcu-generation-gate.js';

describe('MCU generation gate', () => {
  it('always asks for the target chip before a new code-generation task', () => {
    expect(MCU_SELECTION_REQUIRED_RESPONSE).toContain('\u8bf7\u5148\u9009\u62e9');
    expect(evaluateMcuGenerationGate({ prompt: '\u751f\u6210 LED \u4ee3\u7801' })).toEqual({
      action: 'request_selection'
    });
    expect(evaluateMcuGenerationGate({ prompt: 'Generate HK64S103 LED code' })).toEqual({
      action: 'request_selection'
    });
    expect(MCU_SELECTION_QUESTION.options.map((option) => option.label)).toEqual([
      'A. HK64S103\uff08\u63a8\u8350\uff09',
      'B. HK64S102',
      'C. HK64S104',
      'D. \u81ea\u5b9a\u4e49\u8f93\u5165'
    ]);
  });

  it('allows A or a custom HK64S103 entry to continue with task parameters', () => {
    expect(evaluateMcuGenerationGate({
      prompt: 'A. HK64S103\uff08\u63a8\u8350\uff09',
      awaitingChipSelection: true
    })).toEqual({ action: 'allow' });
    expect(evaluateMcuGenerationGate({
      prompt: 'HK64S103',
      awaitingChipSelection: true
    })).toEqual({ action: 'allow' });
  });

  it('returns the exact unsupported response for B, C, and other custom chips', () => {
    for (const prompt of ['B. HK64S102', 'C. HK64S104', 'ESP32', 'HK64S8102']) {
      expect(evaluateMcuGenerationGate({ prompt, awaitingChipSelection: true })).toEqual({
        action: 'respond',
        text: MCU_TARGET_REJECTED_RESPONSE,
        code: 'mcu_target_rejected'
      });
    }
    expect(createMcuTargetRejectedResponse('ESP32')).toBe('\u4e0d\u652f\u6301\u5176\u4ed6\u82af\u7247\u4ee3\u7801\u3002');
  });

  it('uses only a confirmed prior selection for follow-up generation tasks', () => {
    expect(evaluateMcuGenerationGate({
      prompt: '\u751f\u6210 LED \u4ee3\u7801',
      conversationPrompts: ['\u6211\u8981\u7528 HK64S103']
    })).toEqual({ action: 'request_selection' });
    expect(evaluateMcuGenerationGate({
      prompt: '\u751f\u6210 LED \u4ee3\u7801',
      conversationPrompts: ['\u76ee\u6807\u82af\u7247\u5df2\u9009\u62e9\uff1aHK64S103']
    })).toEqual({ action: 'allow' });
  });
});
