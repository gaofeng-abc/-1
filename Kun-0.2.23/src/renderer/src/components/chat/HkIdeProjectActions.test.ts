import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HkIdeProjectActions, resolveHkIdeProjectPath } from './HkIdeProjectActions'

describe('HkIdeProjectActions', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('renders only the two requested project actions for a valid IDE project', () => {
    vi.stubGlobal('window', {
      hkIdeBridge: {
        available: true,
        initialProjectPath: 'D:/Projects/led/HK64S103_LED.hkproj',
        getCurrentProject: vi.fn(),
        openProject: vi.fn(),
        showProjectLocation: vi.fn(),
        buildProject: vi.fn(),
        programMtp: vi.fn(),
        programOffline: vi.fn(),
        resetTarget: vi.fn()
      }
    })

    const html = renderToStaticMarkup(createElement(HkIdeProjectActions))

    expect(html).toContain('\u6253\u5f00\u5de5\u7a0b')
    expect(html).toContain('\u6253\u5f00\u5de5\u7a0b\u4f4d\u7f6e')
    expect((html.match(/<button/g) ?? []).length).toBe(2)
  })

  it('keeps the startup default project when the IDE reports no current project', () => {
    expect(resolveHkIdeProjectPath('C:/Users/Admin/.kun/default_workspace/HK64S103_Kun_Default.hkproj', '')).toBe(
      'C:/Users/Admin/.kun/default_workspace/HK64S103_Kun_Default.hkproj'
    )
    expect(resolveHkIdeProjectPath('C:/Users/Admin/.kun/default_workspace/HK64S103_Kun_Default.hkproj', 'D:/Demo/Demo.hkproj')).toBe(
      'D:/Demo/Demo.hkproj'
    )
  })

  it('keeps the two actions visible while the generated project path is loading', () => {
    vi.stubGlobal('window', {
      hkIdeBridge: {
        available: true,
        initialProjectPath: '',
        getCurrentProject: vi.fn(),
        openProject: vi.fn(),
        showProjectLocation: vi.fn()
      }
    })

    const html = renderToStaticMarkup(createElement(HkIdeProjectActions))

    expect(html).toContain('\u6253\u5f00\u5de5\u7a0b')
    expect(html).toContain('\u6253\u5f00\u5de5\u7a0b\u4f4d\u7f6e')
    expect((html.match(/<button[^>]*disabled=""/g) ?? []).length).toBe(2)
  })

  it('stays hidden outside an IDE project session', () => {
    vi.stubGlobal('window', { hkIdeBridge: { available: false } })

    expect(renderToStaticMarkup(createElement(HkIdeProjectActions))).toBe('')
  })
})
