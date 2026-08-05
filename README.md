# HK64S8x C IDE

HK64S8x C IDE 是面向自研 HK64S8x 系列 MCU 的 Windows C/ASM 开发环境。
它覆盖实际嵌入式开发中最常用的 Keil 式工作流：工程管理、代码编辑、HK C
子集编译、汇编与 BIN/HEX 产物、源码诊断、软件模拟、串口烧录、硬件 ICE
接入，以及 Kun 辅助生成工程代码。

## 主要功能

- 多文件 `.hkproj` 工程可生成 ASM、BIN、HEX、MAP、LST、SYM 和源码映射。
- 每个 C 文件使用 `#include "hk64s8x.h"`，并由“工具 - C 公共头文件”指定同一份外部 SDK；工程内无需复制芯片头文件。
- 公共 SDK 头文件除 SFR 寄存器外，还提供 `uint8_t`/`uint16_t`、布尔类型、位掩码、Timer 0 常量和无状态 GPIO/Timer 辅助函数；项目变量仍应在 `.c` 中定义，跨文件共享时使用 `extern` 声明。
- 提供可定位到源码的编译诊断、书页式应用内手册、测试窗口、软件模拟和 GitHub Release 更新检查；发现新版本后可直接打开受保护的 GitHub 发布页或 Windows 安装包链接。
- 附带 HK64S103 定时器、中断、PA0-PA5 输出及四位数码管扫描参考工程。

烧录和 ICE 调试路径已经过协议级自动测试，但在使用真实写入器/ICE 和
HK64S103 开发板完成验收记录前，只标记为“硬件协议就绪”，不会宣称为
“硬件已验证”。

## C 语言边界

该编译器是面向 HK64S8x 的 C 子集，不是完整 ANSI C 或 Keil C51 实现。
支持语法、限制项和中断约定见 [docs/hk-c-subset.md](docs/hk-c-subset.md)。

## 版本下载

每个 GitHub Release 都保留独立的源码标签、更新日志、Windows 安装包、便携版
EXE，以及 GitHub 从该标签自动生成的源码 ZIP/TAR.GZ。历史版本不会被覆盖。
