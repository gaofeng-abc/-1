int main(void) {
    unsigned char i;
    unsigned char mode;
    unsigned char table[3] = { 1, 2, 3 };

    i = 0;
    mode = 0;
    PA_POE = 0x01;

    if (PA == 0) {
        PA = 1;
    } else {
        PA = 2;
    }

    while (i < 2) {
        PA = table[0];
        i++;
    }

    for (i = 0; i <= 2; i++) {
        PA = table[1];
        if (i == 1) {
            continue;
        }
        PA = table[2];
    }

    do {
        mode++;
        PA = mode;
    } while (mode < 2);

    switch (mode) {
    case 0:
        PA = 0x10;
        break;
    case 1:
        PA = 0x11;
        break;
    default:
        PA = 0x12;
    }

    return 0;
}
