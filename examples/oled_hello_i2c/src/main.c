/*
 * ============================================================
 * 小白课：SSD1306 OLED 显示 HELLO（软件 I2C）
 * ============================================================
 * 【接线】PB6=SCL，PB7=SDA，共地，需上拉。
 * 【地址】常见 0x3C → 写地址 0x78；若模块是 0x3D 则改 0x7A。
 * 【头文件】hk64s8x.h=端口寄存器；font5x7.h=西文 5x7 字模表。
 * 【汉字】5x7 表没有汉字；要显示“我和我”需另加 12/16 点阵字模。
 * ============================================================
 */

#include "hk64s8x.h"   /* PB_PPU / PB_POE / PB_PIO */
#include "font5x7.h"   /* font5x7[][5] 字模表 */

#define SCL_BIT   0x40 /* bit6=1：对应 PB6（SCL） */
#define SDA_BIT   0x80 /* bit7=1：对应 PB7（SDA） */
#define OLED_ADDR 0x78 /* 7 位地址 0x3C 左移 1 位，末位 0=写 */

/* ===================== 延时 ===================== */

void delay_i2c(void)
{
    volatile unsigned int n = 50; /* volatile：防止编译器把空循环优化掉 */
    while (n--) {                 /* n 从 50 减到 0：空转延时 */
    }
}

/* ===================== 拉高 / 拉低一根线 =====================
 * 开漏写法（适合 I2C）：
 *   高电平 = 关掉输出使能，线被上拉电阻拉高
 *   低电平 = 打开输出，并把数据位写成 0，强制拉低
 * ============================================================ */

void scl_h(void)
{
    /* ~SCL_BIT = 把 bit6 变成 0、其它位 1，例如 0xBF */
    /* &= ：只清掉 POE 的 bit6，其它脚的输出使能不动 */
    /* 结果：PB6 不再驱动 → SCL 被上拉拉高 */
    PB_POE &= (unsigned char)~SCL_BIT;
}

void scl_l(void)
{
    PB_PIO &= (unsigned char)~SCL_BIT; /* 先把 PB6 数据位清 0（准备输出低） */
    PB_POE |= SCL_BIT;                 /* 再打开 PB6 输出使能 → SCL 被拉低 */
}

void sda_h(void)
{
    /* 同 scl_h：只关 PB7 输出 → SDA 被上拉拉高 */
    PB_POE &= (unsigned char)~SDA_BIT;
}

void sda_l(void)
{
    PB_PIO &= (unsigned char)~SDA_BIT; /* PB7 数据位 = 0 */
    PB_POE |= SDA_BIT;                 /* 打开 PB7 输出 → SDA 拉低 */
}

/* ===================== I2C 起始 / 停止 / 写字节 ===================== */

void i2c_start(void)
{
    sda_h();       /* 1. SDA 先变高 */
    scl_h();       /* 2. SCL 也变高（总线空闲态） */
    delay_i2c();   /* 3. 等电平稳定 */
    sda_l();       /* 4. SCL 仍为高时，SDA 高→低 = 起始条件 START */
    delay_i2c();   /* 5. 保持一会儿 */
    scl_l();       /* 6. 拉低 SCL，后面开始一位一位送数据 */
}

void i2c_stop(void)
{
    sda_l();       /* 1. SDA 先保证为低 */
    scl_l();       /* 2. SCL 为低 */
    delay_i2c();
    scl_h();       /* 3. 先把 SCL 拉高 */
    delay_i2c();
    sda_h();       /* 4. SCL 为高时，SDA 低→高 = 停止条件 STOP */
}

void i2c_write(unsigned char b)
{
    unsigned char i; /* 循环计数：发了多少位 */

    /* 发 8 个数据位：每次处理 b 的最高位（bit7） */
    for (i = 0; i < 8; i++) {
        if (b & 0x80) {    /* 最高位是 1 吗？（0x80 = 1000 0000B） */
            sda_h();       /* 是 1 → SDA 放高 */
        } else {
            sda_l();       /* 是 0 → SDA 放低 */
        }
        delay_i2c();       /* 数据先摆稳 */
        scl_h();           /* SCL 升高：从机在此时采样 SDA */
        delay_i2c();
        scl_l();           /* SCL 拉低：准备下一位 */
        b <<= 1;           /* 左移 1 位：下一位变成新的最高位 */
    }

    /* 第 9 拍：ACK。主机松开 SDA，从机可拉低表示“收到了”；本例不读 */
    sda_h();               /* 释放 SDA */
    delay_i2c();
    scl_h();               /* 给 ACK 时钟 */
    delay_i2c();
    scl_l();               /* 结束这一字节 */
}

/* ===================== OLED 命令 / 数据 ===================== */

void oled_cmd(unsigned char c)
{
    i2c_start();           /* 开始一次总线传输 */
    i2c_write(OLED_ADDR);  /* 呼叫 OLED：我要写 */
    i2c_write(0x00);       /* 控制字节 0x00：后面跟的是“命令” */
    i2c_write(c);          /* 真正的命令码，例如 0xAF=开显示 */
    i2c_stop();            /* 结束本次传输 */
}

void oled_data(unsigned char d)
{
    i2c_start();
    i2c_write(OLED_ADDR);  /* 同样先呼叫设备 */
    i2c_write(0x40);       /* 控制字节 0x40：后面跟的是“显存数据” */
    i2c_write(d);          /* 一列 8 个像素（1 个字节） */
    i2c_stop();
}

void oled_init(void)
{
    /* --- 引脚：适合开漏 I2C --- */
    PB_PPU |= (SCL_BIT | SDA_BIT);                 /* PB6/PB7 内部上拉打开 */
    PB_PIO &= (unsigned char)~(SCL_BIT | SDA_BIT); /* 数据位先写成 0 */
    PB_POE &= (unsigned char)~(SCL_BIT | SDA_BIT); /* 先关掉输出（释放总线） */
    sda_h();                                       /* 空闲：SDA 高 */
    scl_h();                                       /* 空闲：SCL 高 */

    /* --- SSD1306 初始化配方（128x64 常用）--- */
    oled_cmd(0xAE);                /* 关显示（先配置再开） */
    oled_cmd(0xD5); oled_cmd(0x80); /* 时钟分频 */
    oled_cmd(0xA8); oled_cmd(0x3F); /* 复用比：64 行 */
    oled_cmd(0xD3); oled_cmd(0x00); /* 显示偏移 0 */
    oled_cmd(0x40);                 /* 起始行 0 */
    oled_cmd(0x8D); oled_cmd(0x14); /* 电荷泵打开（很多模块必须） */
    oled_cmd(0x20); oled_cmd(0x00); /* 水平地址模式 */
    oled_cmd(0xA1);                 /* 段重映射（左右方向） */
    oled_cmd(0xC8);                 /* COM 扫描方向（上下） */
    oled_cmd(0xDA); oled_cmd(0x12); /* COM 引脚配置 */
    oled_cmd(0x81); oled_cmd(0xCF); /* 对比度 */
    oled_cmd(0xD9); oled_cmd(0xF1); /* 预充电 */
    oled_cmd(0xDB); oled_cmd(0x40); /* VCOMH */
    oled_cmd(0xA4);                 /* 显示内容跟显存走 */
    oled_cmd(0xA6);                 /* 正常显示（非反色） */
    oled_cmd(0xAF);                 /* 开显示 */
}

void oled_set_pos(unsigned char page, unsigned char col)
{
    /* page 取低 3 位，拼成 0xB0~0xB7：选中第几页 */
    oled_cmd((unsigned char)(0xB0 | (page & 0x07)));
    /* 列地址低 4 位 → 命令 0x00~0x0F */
    oled_cmd((unsigned char)(col & 0x0F));
    /* 列地址高 4 位 → 命令 0x10~0x1F */
    oled_cmd((unsigned char)(0x10 | ((col >> 4) & 0x0F)));
}

void oled_clear(void)
{
    unsigned char page; /* 当前页 0~7 */
    unsigned char col;  /* 当前列 0~127 */

    for (page = 0; page < 8; page++) {     /* 外层：扫完 8 页 */
        oled_set_pos(page, 0);             /* 每页从第 0 列开始写 */
        for (col = 0; col < 128; col++) {  /* 内层：这一页 128 列 */
            oled_data(0x00);               /* 该列 8 像素全灭 */
        }
    }
}

void oled_putc(char ch)
{
    unsigned char i;   /* 列循环：0~4 共 5 列字模 */
    unsigned char idx; /* 字库下标 */

    if (ch < ' ' || ch > 'Z') { /* 超出表范围就显示空格 */
        ch = ' ';
    }
    idx = (unsigned char)(ch - ' '); /* 'A'-' ' = 33 → font5x7[33] */

    for (i = 0; i < 5; i++) {        /* 取出该字的 5 列点阵 */
        oled_data(font5x7[idx][i]);  /* 每一列写成 OLED 显存 */
    }
    oled_data(0x00);                 /* 多写 1 列空白：字间距 */
}

void oled_puts(const char *s)
{
    while (*s) {        /* *s 非 0（还没到字符串结尾 '\0'）就继续 */
        oled_putc(*s++); /* 显示当前字符，然后指针移到下一个 */
    }
}

/* ===================== 主程序 ===================== */

void main(void)
{
    oled_init();           /* 配脚 + 初始化 SSD1306 */
    oled_clear();          /* 先清成黑屏 */

    oled_set_pos(0, 0);    /* 从第 0 页、第 0 列开始写 */
    oled_puts("HELLO");    /* 查 font5x7 表，逐字显示 */

    while (1) {            /* 死循环：嵌入式程序通常停在这里保持画面 */
    }
}
