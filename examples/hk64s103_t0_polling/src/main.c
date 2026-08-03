#include "hk64s8x.h"

unsigned char index;
unsigned char tick;

void main(void)
{
    PA_POE = 0x3F;
    PA_PIO = 0x01;

    T0_OVR = 0xFF;
    IW1F = IW1F & 0xFE;
    T0_PS = 0x1F;

    while (1) {
        if ((IW1F & 0x01) != 0) {
            IW1F = IW1F & 0xFE;
            tick++;

            if (tick >= 12) {
                tick = 0;
                index++;
                if (index >= 6) {
                    index = 0;
                }
                PA_PIO = 0x01 << index;
            }
        }
    }
}
