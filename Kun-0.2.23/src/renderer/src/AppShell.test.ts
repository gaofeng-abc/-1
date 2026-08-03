import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AppShell from './AppShell'

describe('AppShell', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps the macOS app shell on the same full-height flex chain as desktop titlebar platforms', () => {
    vi.stubGlobal('window', {
      kunGui: { platform: 'darwin' }
    })

    const html = renderToStaticMarkup(createElement(AppShell))

    expect(html).toContain('flex h-full min-h-0 flex-col bg-transparent')
    expect(html).toContain('flex min-h-0 flex-1 flex-col')
    expect(html).not.toContain('ds-windows-titlebar')
  })

  it('renders a visible route fallback instead of a blank shell while lazy views load', () => {
    vi.stubGlobal('window', {
      kunGui: { platform: 'win32' }
    })

    const html = renderToStaticMarkup(createElement(AppShell))

    expect(html).toContain('role="status"')
    expect(html).toContain('Loading')
    expect(html).toContain('bg-ds-card')
  })

  it('does not render a separate HK IDE bridge action bar when hosted by the IDE', () => {
    vi.stubGlobal('window', {
      kunGui: { platform: 'win32' },
      hkIdeBridge: {
        available: true,
        initialProjectPath: 'D:/Project/HK_C_Compiler2/examples/blink-c/HK64S8x_Blink_C.hkproj',
        getCurrentProject: vi.fn(),
        openProject: vi.fn(),
        showProjectLocation: vi.fn(),
        buildProject: vi.fn(),
        programMtp: vi.fn(),
        programOffline: vi.fn(),
        resetTarget: vi.fn()
      }
    })

    const html = renderToStaticMarkup(createElement(AppShell))

    expect(html).not.toContain('HK64S8x_C_IDE')
    expect(html).not.toContain('D:/Project/HK_C_Compiler2/examples/blink-c/HK64S8x_Blink_C.hkproj')
    expect(html).not.toContain('\u6253\u5f00\u5de5\u7a0b\u4f4d\u7f6e')
  })
})
