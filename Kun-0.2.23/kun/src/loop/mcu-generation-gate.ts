export const MCU_SELECTION_REQUIRED_RESPONSE =
  '\u8bf7\u5148\u9009\u62e9\u8981\u751f\u6210\u4ee3\u7801\u7684\u76ee\u6807\u82af\u7247\u3002\u9009\u62e9 HK64S103 \u540e\uff0c\u518d\u7ee7\u7eed\u8be2\u95ee\u5f53\u524d\u4ee3\u7801\u6240\u9700\u53c2\u6570\u3002';

export const MCU_TARGET_REJECTED_RESPONSE =
  '\u4e0d\u652f\u6301\u5176\u4ed6\u82af\u7247\u4ee3\u7801\u3002';

export function createMcuTargetRejectedResponse(_targetText: string): string {
  return MCU_TARGET_REJECTED_RESPONSE;
}

export const MCU_SELECTION_QUESTION = {
  header: '\u76ee\u6807\u82af\u7247',
  id: 'target_mcu',
  question: '\u8bf7\u9009\u62e9\u76ee\u6807\u82af\u7247',
  options: [
    { label: 'A. HK64S103\uff08\u63a8\u8350\uff09', description: '' },
    { label: 'B. HK64S102', description: '' },
    { label: 'C. HK64S104', description: '' },
    { label: 'D. \u81ea\u5b9a\u4e49\u8f93\u5165', description: '' }
  ]
} as const;

export type McuGenerationGateDecision =
  | { action: 'allow' }
  | { action: 'request_selection' }
  | { action: 'respond'; text: string; code: 'mcu_selection_required' | 'mcu_target_rejected' };

const CODE_GENERATION_INTENT =
  /(?:\u751f\u6210|\u7f16\u5199|\u521b\u5efa|\u5236\u4f5c|\u5e2e\u6211|\u7ed9\u6211|generate|write|create|build).{0,48}(?:\u4ee3\u7801|\u7a0b\u5e8f|\u5de5\u7a0b|\u56fa\u4ef6|\u9a71\u52a8|\u4f8b\u7a0b|code|firmware|driver|project|example)/i;
const SUPPORTED_TARGET = /\bHK64S103\b/i;
const EXPLICIT_MCU_TARGET =
  /\b(?:HK64S\w*|STC\w*|AT89\w*|8051|ESP(?:32|8266)\w*|NRF\d+\w*|MSP430\w*|PIC(?:10|12|16|18|24|32)\w*|AVR\w*|GD32\w*|CH32\w*|RP2040|STM8\w*|STM32\w*)\b/i;
const CONFIRMED_SELECTION_PREFIX =
  /^\s*\u76ee\u6807\u82af\u7247\u5df2\u9009\u62e9\s*[:\uff1a]/;
const SUPPORTED_OPTION = /^\s*A(?:[.\u3001)\]:\uff1a]|\s|$)/i;

type ExplicitTarget = 'supported' | 'unsupported' | null;

function detectExplicitTarget(text: string): ExplicitTarget {
  if (SUPPORTED_TARGET.test(text)) return 'supported';
  if (EXPLICIT_MCU_TARGET.test(text)) return 'unsupported';
  return null;
}

function findLatestConfirmedTarget(prompts: readonly string[]): ExplicitTarget {
  for (let index = prompts.length - 1; index >= 0; index -= 1) {
    const prompt = prompts[index] ?? '';
    if (!CONFIRMED_SELECTION_PREFIX.test(prompt)) continue;
    return detectExplicitTarget(prompt);
  }
  return null;
}

export function evaluateMcuGenerationGate(input: {
  prompt: string;
  awaitingChipSelection?: boolean;
  conversationPrompts?: readonly string[];
}): McuGenerationGateDecision {
  const prompt = input.prompt.trim();

  if (input.awaitingChipSelection) {
    if (SUPPORTED_OPTION.test(prompt) || detectExplicitTarget(prompt) === 'supported') {
      return { action: 'allow' };
    }
    return {
      action: 'respond',
      text: MCU_TARGET_REJECTED_RESPONSE,
      code: 'mcu_target_rejected'
    };
  }

  if (!CODE_GENERATION_INTENT.test(prompt)) return { action: 'allow' };

  const confirmedTarget = findLatestConfirmedTarget(input.conversationPrompts ?? []);
  if (confirmedTarget === 'supported') return { action: 'allow' };
  if (confirmedTarget === 'unsupported') {
    return {
      action: 'respond',
      text: MCU_TARGET_REJECTED_RESPONSE,
      code: 'mcu_target_rejected'
    };
  }

  return { action: 'request_selection' };
}
