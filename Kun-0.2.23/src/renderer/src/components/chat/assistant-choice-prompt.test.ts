import { describe, expect, it } from 'vitest'
import { buildAssistantChoiceResponse, parseAssistantChoicePrompt } from './assistant-choice-prompt'

describe('parseAssistantChoicePrompt', () => {
  it('turns a numbered A/B/C follow-up into structured questions', () => {
    const prompt = parseAssistantChoicePrompt([
      '\u8bf7\u9009\u62e9\u4ee5\u4e0b\u53c2\u6570\uff1a',
      '',
      '1. \u4f7f\u7528\u54ea\u4e2a\u7aef\u53e3\uff1f',
      '- A. PA0-PA5\uff08\u63a8\u8350\uff09',
      '- B. PB0-PB5',
      '- C. \u81ea\u5b9a\u4e49',
      '',
      '2. \u70b9\u4eae\u7535\u5e73\uff1f',
      '- A. \u9ad8\u7535\u5e73\u70b9\u4eae',
      '- B. \u4f4e\u7535\u5e73\u70b9\u4eae'
    ].join('\n'))

    expect(prompt).toEqual({
      introduction: '\u8bf7\u9009\u62e9\u4ee5\u4e0b\u53c2\u6570\uff1a',
      questions: [
        {
          label: '1',
          text: '\u4f7f\u7528\u54ea\u4e2a\u7aef\u53e3\uff1f',
          options: [
            { label: 'A', value: 'PA0-PA5\uff08\u63a8\u8350\uff09', custom: false },
            { label: 'B', value: 'PB0-PB5', custom: false },
            { label: 'C', value: '\u81ea\u5b9a\u4e49', custom: true }
          ]
        },
        {
          label: '2',
          text: '\u70b9\u4eae\u7535\u5e73\uff1f',
          options: [
            { label: 'A', value: '\u9ad8\u7535\u5e73\u70b9\u4eae', custom: false },
            { label: 'B', value: '\u4f4e\u7535\u5e73\u70b9\u4eae', custom: false }
          ]
        }
      ]
    })
  })

  it('does not treat a normal assistant list as a choice prompt', () => {
    expect(parseAssistantChoicePrompt('1. \u5148\u7f16\u8bd1\n2. \u518d\u70e7\u5f55')).toBeNull()
  })

  it('builds one clear reply from all selected choices', () => {
    const prompt = parseAssistantChoicePrompt('1. \u7aef\u53e3\uff1f\nA. PA0\nB. PB0')
    expect(prompt).not.toBeNull()
    expect(buildAssistantChoiceResponse(prompt!, ['B. PB0'])).toBe('\u7aef\u53e3\uff1f: B. PB0')
  })
})
