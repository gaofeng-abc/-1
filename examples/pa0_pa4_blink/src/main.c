#include "hk64s8x.h"

static void delay_tick(void)
{
    unsigned char count;

    count = 80;
    while (count != 0) {
        count--;
    }
}

void main(void)
{
    unsigned char position;

    position = 0;
    PA_POE = 0x1F;
    PA_PIO = 0x00;

    while (1) {
        PA_PIO = 0x01 << position;
        delay_tick();
        position++;
        if (position >= 5) {
            position = 0;
        }
    }
}
