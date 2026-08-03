const HAN_CHARACTER_PATTERN = /[\u3400-\u9fff]/g
const LATIN_WORD_PATTERN = /[A-Za-z]{3,}/g
const INTERNAL_REASONING_PATTERN = /\b(?:agents?\.md|system contract|system prompt|instruction|priority|conflict|user wants me|i need to|however)\b/i

const CHINESE_REASONING_FALLBACK =
  '\u6b63\u5728\u5206\u6790\u5f53\u524d\u8bf7\u6c42\u5e76\u6838\u5bf9 HK64S8x \u7684\u4ee3\u7801\u751f\u6210\u89c4\u5219\u3002'

/** Do not expose English model scratch work or internal rule-conflict text. */
export function formatVisibleReasoning(input: string): string {
  const text = input.trim()
  if (!text) return ''

  const hanCount = text.match(HAN_CHARACTER_PATTERN)?.length ?? 0
  const latinWordCount = text.match(LATIN_WORD_PATTERN)?.length ?? 0
  const mostlyEnglish = latinWordCount >= 4 && latinWordCount * 2 > hanCount

  if (mostlyEnglish || INTERNAL_REASONING_PATTERN.test(text)) {
    return CHINESE_REASONING_FALLBACK
  }
  return text
}
