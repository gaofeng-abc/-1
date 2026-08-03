import { describe, expect, it } from 'vitest'
import { formatVisibleReasoning } from './visible-reasoning'

describe('formatVisibleReasoning', () => {
  it('replaces English internal reasoning with a Chinese status', () => {
    expect(
      formatVisibleReasoning('The user wants me to follow AGENTS.md. However, there is a system contract conflict.')
    ).toBe('\u6b63\u5728\u5206\u6790\u5f53\u524d\u8bf7\u6c42\u5e76\u6838\u5bf9 HK64S8x \u7684\u4ee3\u7801\u751f\u6210\u89c4\u5219\u3002')
  })

  it('keeps a Chinese action summary visible', () => {
    expect(formatVisibleReasoning('\u6b63\u5728\u68c0\u67e5 PA0-PA5 \u7684\u8f93\u51fa\u914d\u7f6e\u3002')).toBe('\u6b63\u5728\u68c0\u67e5 PA0-PA5 \u7684\u8f93\u51fa\u914d\u7f6e\u3002')
  })
})
