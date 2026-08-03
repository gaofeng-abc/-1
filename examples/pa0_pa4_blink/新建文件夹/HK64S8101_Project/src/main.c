#include "hk64s8x.h"

struct LedConfig {
    unsigned char port;
    unsigned char pin;
    unsigned int period;
};

struct LedConfig led = { 1, 3, 500 };

int main(void) {
    led.port = 1;
    led.pin = 3;
    led.period = 500;
    PA_POE = led.port;

    while (1) {
        PA = led.pin;
    }
}
