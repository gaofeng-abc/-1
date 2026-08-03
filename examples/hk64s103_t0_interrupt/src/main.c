#include "hk64s8x.h"

volatile unsigned char tick;
volatile unsigned char updateLed;
unsigned char index;

void HK_ISR(void) interrupt 1
{
    if ((IW1F & 0x01) != 0) {
        IW1F = IW1F & 0xFE;
        tick++;

        if (tick >= 12) {
            tick = 0;
            updateLed = 1;
        }
    }
}

void main(void)
{
    PA_POE = 0x3F;
    PA_PIO = 0x01;

    T0_OVR = 0xFF;
    IW1F = IW1F & 0xFE;
    IW1E = IW1E | 0x01;
    T2_PS = T2_PS | 0x08;
    T0_PS = 0x1F;

    while (1) {
        if (updateLed != 0) {
            updateLed = 0;
            index++;
            if (index >= 6) {
                index = 0;
            }
            PA_PIO = 0x01 << index;
        }
    }
}
