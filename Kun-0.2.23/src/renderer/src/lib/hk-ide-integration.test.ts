import { describe, expect, it } from 'vitest'
import {
  getHkIdeSettingsCategories,
  isHkIdeIntegrationMode,
  isHkIdeSettingsCategoryAllowed,
  normalizeHkIdeSettingsCategory,
  resolveHkIdeActiveView
} from './hk-ide-integration'

describe('HK IDE integration helpers', () => {
  it('forces the workbench to Code mode for HK IDE sessions', () => {
    expect(resolveHkIdeActiveView('write', true)).toBe('chat')
    expect(resolveHkIdeActiveView('workflow', true)).toBe('chat')
    expect(resolveHkIdeActiveView('write', false)).toBe('write')
  })

  it('keeps only the requested settings categories in HK IDE sessions', () => {
    expect(getHkIdeSettingsCategories(true).map((item) => item.id)).toEqual([
      'general',
      'providers',
      'archives',
      'memory',
      'updates'
    ])
    expect(isHkIdeSettingsCategoryAllowed('design', true)).toBe(false)
    expect(isHkIdeSettingsCategoryAllowed('agents', true)).toBe(false)
    expect(isHkIdeSettingsCategoryAllowed('claw', true)).toBe(false)
    expect(normalizeHkIdeSettingsCategory('design', true)).toBe('general')
    expect(normalizeHkIdeSettingsCategory('providers', true)).toBe('providers')
    expect(normalizeHkIdeSettingsCategory('agents', true)).toBe('general')
    expect(normalizeHkIdeSettingsCategory('archives', true)).toBe('archives')
    expect(normalizeHkIdeSettingsCategory('updates', true)).toBe('updates')
    expect(normalizeHkIdeSettingsCategory('claw', true)).toBe('general')
  })

  it('treats any exposed HK IDE bridge object as integration mode', () => {
    const previousWindow = globalThis.window
    try {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { hkIdeBridge: {} }
      })

      expect(isHkIdeIntegrationMode()).toBe(true)
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: previousWindow
      })
    }
  })
})
