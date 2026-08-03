import { describe, expect, it } from 'vitest'
import { isHkIdeProjectResult } from './hk-ide-project-result'

describe('isHkIdeProjectResult', () => {
  it('recognizes a plain Chinese confirmation that main.c was written', () => {
    expect(isHkIdeProjectResult('\u5df2\u751f\u6210\u8dd1\u9a6c\u706f\u4ee3\u7801\u5e76\u5199\u5165 main.c')).toBe(true)
  })

  it('recognizes a plain Chinese confirmation that main.c was updated', () => {
    expect(isHkIdeProjectResult('\u5df2\u66f4\u65b0 main.c\uff0cLED \u95ea\u70c1\u4ee3\u7801\u5df2\u5b8c\u6210\u3002')).toBe(true)
  })

  it('does not treat a request to generate code as a completed project result', () => {
    expect(isHkIdeProjectResult('\u8bf7\u751f\u6210\u4e00\u4efd\u8dd1\u9a6c\u706f\u4ee3\u7801')).toBe(false)
  })
})
