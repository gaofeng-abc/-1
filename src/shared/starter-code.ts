export const STARTUP_EXAMPLE_MAIN_CODE = `#include "hk64s8x.h"

void delay(void)
{
    unsigned char i;

    i = 80;
    while (i != 0) {
        i--;
    }
}

void main(void)
{
    PA_POE = 0x6C;
    PB_POE = 0xFF;

    while (1) {
        PB_PIO = 0x00;
        PA_PIO = 0x64;
        delay();

        PB_PIO = 0x00;
        PA_PIO = 0x68;
        delay();

        PB_PIO = 0xFF;
        PA_PIO = 0x40;
        delay();

        PB_PIO = 0xFF;
        PA_PIO = 0x20;
        delay();
    }
}
`;
