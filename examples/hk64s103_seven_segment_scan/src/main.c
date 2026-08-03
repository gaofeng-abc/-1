#include "hk64s8x.h"

unsigned char scanIndex;

void main(void)
{
    PA_POE = 0x6C;
    PB_POE = 0xFF;

    T0_OVR = 0xFF;
    IW1F = IW1F & 0xFE;
    T0_PS = 0x1F;

    while (1) {
        if ((IW1F & 0x01) != 0) {
            IW1F = IW1F & 0xFE;

            if (scanIndex == 0) {
                PB_PIO = 0x00;
                PA_PIO = 0x64;
            } else if (scanIndex == 1) {
                PB_PIO = 0x00;
                PA_PIO = 0x68;
            } else if (scanIndex == 2) {
                PB_PIO = 0xFF;
                PA_PIO = 0x40;
            } else {
                PB_PIO = 0xFF;
                PA_PIO = 0x20;
            }

            scanIndex++;
            if (scanIndex >= 4) {
                scanIndex = 0;
            }
        }
    }
}
