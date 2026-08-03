/*
 * 芯片端口寄存器（本例只用到 B 口）。
 * 若工程已有官方头且含同名宏，可改成 #include 官方头。
 */
#ifndef HK64S8X_H
#define HK64S8X_H

#define PB_PPU (*(volatile unsigned char *)0x70) /* 上拉 */
#define PB_POE (*(volatile unsigned char *)0x75) /* 输出使能 */
#define PB_PIO (*(volatile unsigned char *)0x78) /* 数据 */

#endif
