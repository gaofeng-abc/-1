import { describe, expect, it } from 'vitest'
import { ensureCustomInputOption } from './kun-mapper'

describe('ensureCustomInputOption', () => {
  it('adds a custom entry to every question that has preset choices', () => {
    const question = ensureCustomInputOption({
      header: 'Input',
      id: 'digit-pins',
      question: 'Digit pins?',
      options: [
        { label: 'PC0-PC3', description: '' },
        { label: 'PB4-PB7', description: '' }
      ]
    })

    expect(question.options.map((option) => option.label)).toEqual(['PC0-PC3', 'PB4-PB7', '\u81ea\u5b9a\u4e49\u8f93\u5165'])
  })

  it('does not add a duplicate custom entry or alter a free-form question', () => {
    expect(ensureCustomInputOption({
      header: 'Input',
      id: 'pins',
      question: 'Pins?',
      options: [{ label: '\u81ea\u5b9a\u4e49\u8f93\u5165', description: '' }]
    }).options).toHaveLength(1)
    expect(ensureCustomInputOption({
      header: 'Input',
      id: 'freeform',
      question: 'Describe the wiring.',
      options: []
    }).options).toEqual([])
  })
})
