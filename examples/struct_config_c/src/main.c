#include "hk64s8x.h"

struct GpioConfig {
    unsigned char mode;
    unsigned char pull;
    unsigned int period;
};

struct GpioConfig cfg;

void init(void) {
    cfg.mode = 1;
    cfg.pull = 0;
    cfg.period = 1000;
    PA_POE = cfg.mode;
    PA = cfg.pull;
}

int main(void) {
    init();

    while (1) {
        PA = cfg.pull;
    }
}
