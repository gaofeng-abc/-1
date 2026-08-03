import { describe, expect, it } from 'vitest'
import { stm32F103TargetPolicyError } from './stm32f103-target-policy.js'

describe('HK64S8x file mutation policy', () => {
  it('allows HK64S8x embedded source and generic source', () => {
    expect(stm32F103TargetPolicyError('src/main.c', '#include "hk64s8x.h"\nvoid main(void) { PA_POE = 0x3F; }')).toBeNull()
    expect(stm32F103TargetPolicyError('include/hk8s8110x.h', '#define PA_POE (*(volatile unsigned char*)0x35)')).toBeNull()
    expect(stm32F103TargetPolicyError('src/math.c', 'int add(int a, int b) { return a + b; }')).toBeNull()
  })

  it('rejects explicit non-HK64S8x MCU targets', () => {
    expect(stm32F103TargetPolicyError('Core/Src/main.c', '#include "stm32f1xx_hal.h"')).toContain(
      'HK64S8X_TARGET_REQUIRED'
    )
    expect(stm32F103TargetPolicyError('Core/Src/main.c', 'GPIOA->ODR = 1;')).toContain(
      "forbidden MCU target 'GPIOA'"
    )
    expect(stm32F103TargetPolicyError('esp32/main.c', 'void app_main(void) {}')).toContain(
      'HK64S8X_TARGET_REQUIRED'
    )
  })

  it('does not apply the MCU policy to documentation', () => {
    expect(stm32F103TargetPolicyError('README.md', 'STM32F4 migration notes')).toBeNull()
  })
})
