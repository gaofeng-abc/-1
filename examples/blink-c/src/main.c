#include "hk64s8x.h"

struct BlinkConfig {
    unsigned char pin;
    unsigned int period;
};

struct BlinkConfig blink = { 3, 500 };

int main(void) {
    blink.pin = 3;
    blink.period = 500;
    PA_POE = blink.pin;

    while (1) {
        PA = blink.pin;
        PA = 0;
    }
}
