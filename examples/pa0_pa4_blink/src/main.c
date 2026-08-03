/**
 * STM32F103 LED 跑马灯 — PA0~PA5
 * 寄存器编程 | HSI 8 MHz | 高电平点亮 | 往复流水
 */

#include "stm32f10x.h"

/* 软件延时（粗略，8 MHz HSI ≈ 每循环 ~5 个周期，1M 次 ≈ 0.6 s） */
static void delay_ms(uint32_t ms) {
    for (volatile uint32_t d = 0; d < ms; d++) {
        for (volatile uint32_t i = 0; i < 1200; i++) {
            __NOP();
        }
    }
}

int main(void) {
    /* 1. 开启 GPIOA 时钟 — RCC_APB2ENR bit2 */
    RCC->APB2ENR |= RCC_APB2ENR_IOPAEN;

    /* 2. 配置 PA0~PA5 为推挽输出，50 MHz
     *    CRL 控制 PA0~PA7，每引脚 4 位：MODE[1:0] | CNF[1:0]
     *    推挽输出 50 MHz：MODE=11, CNF=00 → 0x3
     *    PA0 在位[3:0], PA5 在位[23:20]，先清再置 */
    GPIOA->CRL &= ~0x00FFFFFF;
    GPIOA->CRL |=  0x00333333;

    /* 3. 初始全部熄灭 */
    GPIOA->ODR &= ~0x003F;

    /* 4. 跑马灯主循环 — 往复流水 */
    int8_t  dir = 1;
    int8_t  pos = 0;
    uint8_t pattern;

    while (1) {
        pattern = (uint8_t)(1U << pos);
        GPIOA->ODR = (GPIOA->ODR & ~0x003F) | pattern;

        delay_ms(200);

        pos += dir;
        if (pos >= 5) dir = -1;
        if (pos <= 0) dir = +1;
    }
}
