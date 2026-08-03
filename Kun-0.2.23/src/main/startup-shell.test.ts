import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('HK IDE startup shell', () => {
  it('renders visible loading feedback before the React workbench mounts', () => {
    const html = readFileSync(resolve('src/renderer/index.html'), 'utf8')

    expect(html).toContain('id="kun-startup-shell"')
    expect(html).toContain('Opening Kun AI')
    expect(html).toContain('background: #f8fcff')
  })
})
