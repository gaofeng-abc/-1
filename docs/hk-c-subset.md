# HK64S8x C 编译器当前语法范围

本文是 HK64S8x C IDE 当前版本的实际编译能力说明。它描述的是面向 HK64S8x 小型 MCU 的 C 子集，并非完整 ANSI C 或 Keil C51。

## 推荐写法

```c
#include "hk64s8x.h"

void main(void)
{
    uint8_t index = 0;

    PA_POE = 0x3F;
    while (1) {
        PA_PIO = 0x01 << index;
        index = (index + 1) % 6;
    }
}
```

## 已支持

| 类别 | 当前能力 |
|---|---|
| 基本类型 | `char`、`unsigned char`、`int`、`unsigned int`，以及公共 `hk64s8x.h` 声明的 `uint8_t`、`int8_t`、`uint16_t`、`int16_t`、`hk_bool`、`bool` typedef 别名 |
| 变量 | 全局和局部变量、标量初始化、`const` / `volatile` / `static` 限定符；简单具名 `enum` 变量按标量存储 |
| 数组与结构体 | 一维定长数组、常量下标访问、命名 `struct` 的成员读写 |
| 语句 | 赋值、空语句、`if` / `else`、`while`、`do/while`、`for`、`switch/case/default`、`break`、`continue` |
| 运算 | `+ - * / %`、`& | ^ ~`、`<< >>`、`== != < <= > >=`、`&& || !`、`++ --`，以及相应复合赋值 |
| 表达式 | 十进制、十六进制、二进制、一元负号、括号与嵌套表达式 |
| 函数 | 无参数或最多 4 个 8 位参数的函数；`return;` 和 `return 0;`；普通函数互相调用 |
| 预处理 | 展开可解析到的 `#include` 文件；简单整型常量 `#define`；简单具名 `enum` 常量；公共头文件路径由工具设置统一解析 |
| SFR | 直接使用头文件中的寄存器名称，例如 `PA_POE`、`PA_PIO`、`T0_PS`、`IW1F` |
| 公共 SDK 辅助 | `HK_BIT0` 至 `HK_BIT7`、Timer 0 常量、`hk_t0_clear_flag()`、`hk_t0_wait_overflow()` 以及 GPIO A/B 输出和写入辅助函数 |

公共头文件只提供芯片 SDK 类型、宏、寄存器和无状态辅助函数，不定义项目运行变量。跨多个 `.c` 文件共享变量时，在头文件写 `extern` 声明，并在一个 `.c` 文件中保留唯一的变量定义。

## 中断

HK64S8x 只有一个共享中断入口 `ORG 0x0008`。推荐使用 C51 兼容写法：

```c
void HK_ISR(void) interrupt 1
{
    if ((IW1F & 0x01) != 0) {
        IW1F = IW1F & 0xFE;
    }
}
```

- `void handler(void) __interrupt(0)` 也可使用。
- `ISR`、`interrupt` 或以 `_ISR` 结尾的传统命名会被兼容识别。
- 一个工程只能定义一个中断入口函数；中断函数不能被 `main` 或普通函数直接调用。
- 编译器会生成 `ORG 0x0008`、跳转入口和 `RETI`，并保存必要的上下文。

## 当前限制

- 不支持指针、函数指针、动态内存、浮点数和标准 C 库。
- 不支持二维及更高维数组、变量下标数组访问、字符串作为普通运行时对象。
- 数组长度必须是编译期常量，范围为 1 到 64。
- 函数最多 4 个 8 位参数；16 位函数参数和非零返回值尚不支持。
- 16 位变量可参与赋值、加减和自增自减；复杂的 16 位条件和运算会给出明确诊断，而不会静默生成错误机器码。
- 仅支持简单具名 `enum` 常量和 enum 标量变量；不支持匿名 enum、复杂枚举表达式或完整的 enum 类型兼容语义。
- 不支持强制类型转换、三目运算符及 SDCC 的 `__code` / `__data` 地址空间属性。
- 已配置的公共 `hk64s8x.h` 不可读时，构建会报告 `SDK_HEADER_INVALID`，不会静默改用工程内同名文件或另一份 SDK。

## 编译与诊断

编译过程为 C 源码 -> 汇编源码 -> BIN / HEX / MAP / LST / SYM / 源码映射。错误会显示文件、行、列和诊断码；Problems 窗口、F4 和 Shift+F4 可跳转到对应位置。

使用未列出的语法时，请以 Problems 窗口中的诊断为准，不应通过删改头文件来规避编译器限制。
