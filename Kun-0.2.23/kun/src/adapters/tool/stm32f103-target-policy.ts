const EMBEDDED_SOURCE_EXTENSION = /\.(?:c|h|cc|cpp|s|asm|ld|ioc)$/i
const FORBIDDEN_MCU_PATTERN =
  /\b(?:STM32\w*|STM8\w*|STC\w*|AT89\w*|8051|ESP(?:32|8266)\w*|NRF\d+\w*|MSP430\w*|PIC(?:10|12|16|18|24|32)\w*|AVR\w*|GD32\w*|CH32\w*|RP2040|CMSIS|HAL|SPL|RCC|GPIOA|GPIOB|GPIOC|GPIOD|SysTick|FLASH)(?=[^A-Z0-9_]|$)/i

export function stm32F103TargetPolicyError(relativePath: string, content: string): string | null {
  if (!EMBEDDED_SOURCE_EXTENSION.test(relativePath)) return null
  const match = FORBIDDEN_MCU_PATTERN.exec(`${relativePath}\n${content}`)
  if (!match) return null
  return (
    `HK64S8X_TARGET_REQUIRED: detected forbidden MCU target '${match[0]}'. ` +
    'Kun may generate microcontroller code only for HK64S8x/HK64S8101/HK64S8102 in this IDE. Remove code, headers, registers, startup files, and linker settings for other chips.'
  )
}
