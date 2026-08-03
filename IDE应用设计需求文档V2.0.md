# IDE应用设计需求文档V2.0

## 1. 项目概述

### 1.1 项目定位

HK64S8x C 编译器 IDE 是一款面向 HK64S8x 系列 8 位 MCU 的 Windows 桌面开发环境。V2.0 在 V1.0 ASM 汇编 IDE 功能基础上重构为 Electron + React + TypeScript 架构，以 Monaco Editor 作为代码编辑器内核，自研 VS Code 风格 Workbench Shell，并提供 C 语言嵌入式基础子集编译、ASM 汇编、工程管理、BIN/HEX/MAP/LST/SYM 输出、在线烧录、OPTION 选项字配置、软件仿真、硬件仿真、测试模式、外部 CLI 和 Kun AI 编程能力。

V2.0 的核心目标不是只替换编辑器控件，而是形成完整的 HK64S8x MCU C/ASM 集成开发环境：

- 用 Monaco 提升 C/ASM 编辑、诊断、跳转、补全、断点和 PC 高亮体验。
- 用工具链后端隔离 C 编译器、ASM 汇编器、输出生成、烧录协议和仿真逻辑，避免 UI 与底层业务耦合。
- 用 Kun 开源框架作为 AI 编程基座，支持需求澄清、代码生成、编译修复、计划、审查和权限控制。

### 1.2 目标用户

- HK64S8x MCU 固件开发人员。
- 使用 C 语言进行 HK64S8x 应用开发的嵌入式工程师。
- 需要阅读或维护 HK64S8x ASM 的底层驱动、芯片验证和量产测试人员。
- 芯片应用验证、烧录测试和硬件调试人员。
- 需要通过外部工具自动打开工程、编译工程、烧录 BIN 或集成 AI 代码生成能力的工具开发人员。

### 1.3 运行平台

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Windows 10/11 |
| GUI 框架 | Electron + React + TypeScript |
| 编辑器内核 | Monaco Editor |
| AI 框架 | 根目录 `Kun` 开源框架，复用其 GUI/runtime 能力 |
| 串口通信 | 支持 COM 口枚举、连接、读写和调试日志 |
| 默认串口参数 | 115200 baud、8 data bits、no parity、1 stop bit |
| 打包方式 | electron-builder，Windows NSIS 安装包 |

### 1.4 V1 到 V2 升级目标

V1.0 已定义 ASM IDE 的菜单、工具栏、工程、汇编、烧录、仿真、AI、CLI、示例和测试能力。V2.0 必须完整吸收 V1.0 的功能细节，并做如下升级：

- UI 架构从旧桌面窗口模式升级为 VS Code 风格 Workbench。
- 代码编辑器从基础编辑控件升级为 Monaco Editor。
- 工程从 ASM 单文件主流程升级为 C/ASM 混合工程。
- 编译链路从 ASM 汇编升级为 C 前端 + ASM 后端 + 汇编输出链路。
- AI 编程从旧 AI 窗口方案升级为 Kun runtime + HK 工具链工具集。
- 打包从 Python/PyInstaller 旧方案升级为 Electron 应用打包。

### 1.5 设计原则

- V1.0 已有业务能力不得丢失，所有旧功能必须在 V2.0 中保留、重设计或明确标注后续版本。
- Monaco 只作为编辑器内核，不等同于完整 VS Code；活动栏、侧边栏、面板、状态栏、命令面板等由 React Workbench 实现。
- C 编译器第一阶段面向 HK64S8x 嵌入式基础子集，不承诺完整 C89/C99。
- C 编译器必须支持结构体类型、结构体变量和结构体成员访问。
- 汇编语法、机器码生成和寄存器/芯片资料以 `docs/instruction_set.json|xlsx`、`docs/register_set.json|xlsx`、`mcu/*.json` 为准。
- 烧录器通信协议以根目录《上位机与烧录器通信协议V1.0.md》为当前项目基线。
- AI 编程必须通过 Kun 框架承载会话、模型、Agent loop、工具调用、审批、计划和审查，不再直接复制旧 ASM IDE AI 窗口。

## 2. 软件总体架构

### 2.1 总体分层

系统分为 7 层：

| 层级 | 主要职责 |
| --- | --- |
| Electron 主进程 | 应用生命周期、窗口、菜单、文件系统、串口服务、工具链进程、Kun runtime 进程、IPC |
| React Workbench | VS Code 风格 IDE Shell、状态管理、视图布局、面板、对话框、命令路由 |
| Monaco 编辑器层 | C/ASM 代码编辑、语言服务、诊断、符号、断点 gutter、PC 高亮 |
| 工程与资料服务 | `.hkproj`、工程文件树、芯片资料、指令集、寄存器表、资料校验 |
| 工具链服务 | C 编译、ASM 汇编、输出文件生成、诊断转换、构建缓存管理 |
| 烧录与仿真服务 | 协议帧、串口、MTP、OPTION、SRAM/SFR、软件仿真、硬件仿真、测试模式 |
| Kun AI runtime | 本地 HTTP/SSE Agent runtime、模型 Provider、会话、审批、工具、计划、审查 |

### 2.2 进程与 IPC

Electron 主进程负责隔离所有高权限能力：

- 文件系统读写。
- 工程创建、打开、保存。
- 调用 C 编译器、ASM 汇编器和工具链 CLI。
- 串口枚举、连接、命令发送、日志采集。
- 启动和监控 Kun runtime。
- 打包环境下查找内置数据文件、工具链和 runtime。

渲染进程不得直接访问 Node.js 高权限 API。所有能力通过 preload 暴露的类型化 IPC 调用：

| IPC 能力 | 示例 |
| --- | --- |
| 工程 | `project:create`、`project:open`、`project:save`、`project:listFiles` |
| 构建 | `build:currentFile`、`build:project`、`build:clean` |
| 编辑诊断 | `diagnostics:get`、`symbols:get`、`sourceMap:get` |
| 烧录 | `flash:connect`、`flash:programMtp`、`flash:resetTarget`、`flash:writeOption` |
| 仿真 | `debug:start`、`debug:run`、`debug:step`、`debug:stop`、`debug:readState` |
| 测试模式 | `testMode:mtpRead`、`testMode:sramReadWrite`、`testMode:writerRun` |
| AI | `kun:start`、`kun:sendTurn`、`kun:streamEvents`、`kun:approveTool` |
| 设置 | `settings:get`、`settings:update`、`settings:export` |

### 2.3 模块划分

| 模块 | 职责 |
| --- | --- |
| App Shell | 窗口标题栏、主菜单、命令系统、快捷键、主题、全局布局 |
| Activity Bar | 工程、搜索、源代码管理预留、调试、测试、AI、设置入口 |
| Explorer | 工程树、文件操作、右键菜单、示例工程入口 |
| Editor Workspace | Monaco 编辑器、多标签、编辑器组、脏文件状态、打开历史 |
| Problems/Output Panel | 编译诊断、输出日志、烧录日志、调试日志、测试模式日志 |
| C Compiler Service | C 词法、语法、语义、结构体布局、代码生成、诊断 |
| ASM Toolchain Service | 汇编、EQU、DB/DW、机器码、输出文件、源码映射 |
| Device Data Service | 指令集、寄存器、芯片型号、引脚、外设、OPTION、schema 校验 |
| Flash Service | 协议帧、串口、MTP、OPTION、离线下载、目标复位 |
| Debug Service | 软件仿真、硬件仿真、断点、寄存器、内存、变量观察 |
| Test Mode Service | MTP CODE、SRAM、SFR、Writer1、Writer2 |
| Kun AI Service | runtime 进程、模型配置、工程上下文、AI 工具、修复循环、审查 |
| External CLI | 外部自动化命令、JSON 输出、无 UI 构建与烧录 |

## 3. VS Code 风格 Workbench 界面需求

### 3.1 主界面布局

主窗口包含：

- 顶部窗口标题栏和主菜单。
- 左侧 Activity Bar。
- 左侧 Side Bar，默认显示工程资源管理器。
- 中间编辑器区域，支持多标签和编辑器分组。
- 右侧调试/寄存器/内存/变量视图，可按调试状态自动显示。
- 下方 Panel，包含问题、输出、终端预留、烧录、调试、测试模式日志。
- 底部状态栏，显示工程、目标 MCU、构建状态、COM 口、调试状态、AI runtime 状态、光标位置、编码和行尾。

调试开始后，IDE 自动显示调试相关窗口；调试停止后隐藏或折叠调试窗口，并恢复普通编辑布局。用户手动固定的调试视图不应被强制关闭。

### 3.2 主菜单结构

V2.0 主菜单必须覆盖 V1.0 菜单功能，并按新架构组织：

| 主菜单 | 子菜单 |
| ------- | ------ |
| 文件（File） | 新建、打开、关闭、保存、另存为、保存所有、退出 |
| 编辑（Editor） | 撤销、重做、剪切、复制、粘贴、查找、替换、从文件中查找、界面配置 |
| 视图（View） | 状态栏、文件工具、编译工具、项目窗口、输出窗口、寄存器窗口、内存窗口、变量窗口、代码窗口 |
| 项目（Project） | 新建项目、打开项目、关闭项目、选项设置、编译、编译项目 |
| 烧录（Writer） | 下载、复位、选项字、离线下载、配置烧录工具 |
| 调试（Debug） | 开始/停止调试、复位、运行、停止、单步、运行到光标、插入/取消断点、取消所有断点 |
| 工具（Tools） | AI 编程窗口、AI 编程设置、测试模式 |
| 帮助（Help） | 用户手册、检查更新、关于系统 |

### 3.3 工具栏

顶部工具栏分为文件、构建、烧录、调试、AI 几组。按钮必须使用图标加 tooltip，必要时显示短文字。

文件工具栏包含：

- 新建、打开、关闭、保存、另存为、保存所有。
- 复制、粘贴、剪切。
- 撤销、重做。
- 块注释、取消注释。
- 文件查找。

编译工具栏包含：

- 编译当前文件。
- 编译所有文件。
- 下载烧录档。
- 项目选项。

仿真工具栏包含：

- 开始/退出仿真。
- 复位 MCU。
- 运行、暂停、停止。
- 单步、运行到光标。
- 插入/删除断点。
- 取消所有断点。

软件仿真支持完整动作。硬件仿真受芯片限制，主要支持复位、运行、断点相关动作，其它不支持动作必须置灰并在 tooltip 中说明原因。

### 3.4 Activity Bar 与 Side Bar

Activity Bar 默认包含：

- 工程资源管理器。
- 全局搜索。
- 构建与输出。
- 烧录。
- 调试。
- 测试模式。
- AI 编程。
- 设置。

Side Bar 的工程资源管理器支持：

- `.hkproj` 工程打开和保存。
- 树形显示工程目录。
- 自动打开工程中的主 C/ASM 文件。
- 关闭工程时关闭相关标签页。
- 工程右键操作：新建 C 文件、新建 ASM 文件、新建头文件、添加现有文件、从工程移除、重命名、打开所在目录、设为主文件。
- 默认从 `examples` 目录打开示例工程。

### 3.5 下方面板

下方面板包含：

- 输出：显示编译日志、错误和警告、烧录日志、调试运行日志、测试模式日志。
- 烧录：显示 TX/RX、协议解析、状态码、进度。
- 调试：显示仿真事件、断点命中、状态读取。
- 测试模式：显示 MTP/SRAM/SFR/Writer 日志。
- 终端：预留本地命令终端，可后续启用。

输出窗口支持右键清除、复制、全选、保存日志、过滤级别和按模块过滤。

## 4. Monaco 编辑器需求

### 4.1 通用编辑能力

Monaco 编辑区必须支持：

- 多标签编辑。
- 编辑器分组和拖拽移动。
- 行号显示。
- 当前行高亮。
- 缩进引导线。
- 迷你地图可配置。
- 查找/替换。
- 在文件中查找。
- 转到行、转到符号。
- 保存时格式化可配置。
- Alt+Enter 规范化为普通换行，避免软换行导致行号异常。
- 中文路径、中文注释、中文字符串正常显示。

### 4.2 C 语言编辑能力

C 文件支持：

- C 关键字、类型、数字、字符串、注释、宏、寄存器宏高亮。
- 基于工程 include 路径和芯片资料的补全。
- `#include`、`#define`、函数、全局变量、结构体类型和结构体成员符号索引。
- 结构体成员访问补全，例如 `cfg.` 后提示成员。
- 寄存器宏 hover 显示地址、复位值、bit 字段、说明。
- 编译诊断 marker 显示在编辑器 gutter、波浪线和 Problems 面板。
- 点击诊断跳转到文件、行、列。

### 4.3 ASM 编辑能力

ASM 文件支持 V1.0 编辑能力：

- 汇编语法高亮。
- `;` 注释高亮。
- 十六进制数字高亮。
- 标签定义高亮。
- 指令助记符补全。
- 寄存器名补全。
- 伪指令补全：`ORG`、`INCLUDE`、`EQU`、`DB`、`DW`、`END`。
- 左侧断点栏。
- 可执行行标记。
- 当前 PC 执行位置标记。
- 源码行到 MTP word 地址映射显示。

### 4.4 断点与 PC 标记

- 点击 gutter 可添加或删除断点。
- 软件仿真支持多个软件断点。
- 硬件仿真只允许一个硬件断点；用户设置第二个硬件断点时必须提示替换或取消。
- 当前 PC 行以醒目但不遮挡代码的方式标记。
- 硬件仿真无法实时返回 PC 时，PC 标记依赖断点上报地址或当前断点地址，并显示“硬件估算位置”状态。

## 5. 工程管理需求

### 5.1 工程文件格式

工程文件后缀为 `.hkproj`，内容为 JSON。V2.0 使用 versioned schema：

```json
{
  "version": 2,
  "name": "demo",
  "target": {
    "series": "HK64S8",
    "mcu": "HK64S8101"
  },
  "files": [
    { "path": "src/main.c", "type": "c", "role": "main" },
    { "path": "src/startup.asm", "type": "asm", "role": "startup" }
  ],
  "includePaths": ["include"],
  "defines": {},
  "build": {
    "buildPath": "build",
    "outputFormat": "BIN + HEX + MAP",
    "generateListFile": true,
    "generateSymbolTable": true,
    "warningLevel": "normal",
    "optimization": "none"
  },
  "debug": {
    "simulator": "software",
    "enableBreakpoints": true,
    "enableRegisterWatch": true
  },
  "flash": {
    "comPort": "",
    "baudRate": 115200,
    "programOptionAfterMtp": false
  }
}
```

### 5.2 V1 工程兼容

V1 工程字段必须兼容读取：

| V1 字段 | V2 映射 |
| --- | --- |
| `name` | `name` |
| `files` | 转换为 `files[].path`，默认类型按后缀识别 |
| `build_path` | `build.buildPath` |
| `settings.mcu_type` | `target.mcu` |
| `settings.inc_path` | `includePaths` |
| `settings.macros` | `defines` |
| `settings.generate_list_file` | `build.generateListFile` |
| `settings.generate_symbol_table` | `build.generateSymbolTable` |
| `settings.output_format` | `build.outputFormat` |
| `settings.simulator` | `debug.simulator` |

读取 V1 工程时 IDE 应提示“已按 V2 schema 兼容加载”，保存时可选择升级到 V2。

### 5.3 默认工程设置

新建工程默认设置：

- `mcu`: `HK64S8101`
- `includePaths`: `include`
- `defines`: 空
- `buildPath`: `build`
- `generateListFile`: true
- `generateSymbolTable`: true
- `caseSensitive`: true
- `outputFormat`: `BIN + HEX + MAP`
- `optimization`: `none`
- `warningLevel`: `normal`
- `simulator`: `software`
- `enableBreakpoints`: true
- `enableRegisterWatch`: true

### 5.4 项目选项

项目选项窗口支持：

- MCU 型号选择，来源于 `mcu/*.json`。
- C include 路径设置。
- ASM include 路径设置。
- 宏定义管理。
- C 编译选项。
- ASM 汇编选项。
- 输出格式选择。
- 是否生成符号表。
- 是否生成列表文件。
- 软件仿真/硬件仿真模式选择。
- 进入仿真后寄存器/SRAM/SFR/IO 波形显示选项。
- 烧录 COM 口、波特率、是否烧录 OPTION。
- AI 上下文范围配置。

## 6. C 编译器需求

### 6.1 编译器定位

V2.0 第一阶段 C 编译器是面向 HK64S8x 的嵌入式 C 子集编译器。编译链路为：

```text
C 源码 -> C 前端 -> HK64S8x ASM -> ASM 汇编器 -> BIN/HEX/MAP/LST/SYM
```

C 前端必须输出可读 ASM，便于用户审查、调试和与旧 ASM 工程混合使用。

### 6.2 第一阶段支持的 C 子集

必须支持：

- 类型：`char`、`unsigned char`、`int`、`unsigned int`、`void`。
- 常量：十进制、十六进制、字符常量、字符串常量。
- 全局变量、静态全局变量、局部变量。
- 一维数组。
- 函数定义、函数调用、参数、返回值。
- `if` / `else`。
- `for`。
- `while`。
- `break` / `continue`。
- `return`。
- 赋值、算术运算、比较运算、逻辑运算。
- 位运算：`&`、`|`、`^`、`~`、`<<`、`>>`。
- 自增、自减。
- 寄存器宏读写。
- 结构体类型。
- 结构体变量。
- 结构体成员访问。

### 6.3 结构体支持要求

第一阶段必须支持：

```c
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
}
```

要求：

- 支持具名 `struct` 类型声明。
- 支持全局枚举类型变量。
- 支持全局结构体变量。
- 支持局部结构体变量。
- 支持结构体成员读写。
- 支持结构体变量赋值可作为增强项，第一阶段可不支持整体赋值。
- 支持结构体成员在 Monaco 中补全。
- 结构体布局必须确定字段偏移，按字段声明顺序顺序分配。
- `char/unsigned char` 占 1 byte，`int/unsigned int` 占 2 byte。
- 结构体成员地址必须能映射到 SRAM 或编译器分配的静态数据区。

第一阶段不承诺：

- 复杂指针结构体。
- 结构体位域。
- 匿名结构体。
- 嵌套匿名结构体。
- 动态内存。

### 6.4 寄存器宏与芯片资料

C 代码必须能够使用寄存器宏访问 SFR/OPTION：

```c
#define PA_POE (*(volatile unsigned char*)0x12)

void main(void) {
    PA_POE = 0x01;
}
```

IDE 应从 `docs/register_set.json|xlsx` 生成或校验寄存器宏定义，避免用户使用不存在的寄存器名。

### 6.5 C 编译诊断

C 编译器必须输出结构化诊断：

```json
{
  "severity": "error",
  "file": "src/main.c",
  "line": 12,
  "column": 5,
  "code": "C1001",
  "message": "unknown register PA_XYZ",
  "sourceStage": "c-semantic"
}
```

诊断必须显示在：

- Monaco marker。
- Problems 面板。
- Output 构建日志。
- AI 修复上下文。

### 6.6 C 到 ASM 生成要求

C 前端生成的 ASM 必须满足：

- 使用 HK64S8x 指令集和寄存器表中存在的指令/寄存器。
- 可以被本地 ASM 汇编器校验通过。
- 保留源文件、源行和生成 ASM 行映射。
- 保留 C 符号到 ASM 标签/地址映射。
- 支持调试时从 C 行定位到 MTP word 地址。

## 7. ASM 汇编语言和编译需求

### 7.1 指令集来源

汇编器从 `docs/instruction_set.json` 加载指令和指令变体；如果 JSON 不存在或加载失败，可回退到 `docs/instruction_set.xlsx`。

寄存器从 `docs/register_set.json` 加载；如果 JSON 不存在或加载失败，可回退到 `docs/register_set.xlsx`。

指令匹配基于：

- 助记符。
- `asm_syntax`。
- `operands`。
- `operand_pattern`。
- 操作码字段 `value_hex`。

### 7.2 汇编流程

汇编流程：

1. 词法分析。
2. 语句解析。
3. 第一遍扫描：处理标签、`ORG`、`EQU`、`DB`、`DW`，建立符号表和地址。
4. 第二遍扫描：验证操作数、生成机器码、建立源码行到 MTP word 地址映射。
5. 统计代码大小和已使用 SRAM 地址数。
6. 生成输出文件。

### 7.3 支持的伪指令

| 伪指令 | 说明 |
| --- | --- |
| `ORG` | 设置 MTP word 地址 |
| `INCLUDE` | 引入 INC 文件 |
| `EQU` | 定义常量或寄存器/位索引别名 |
| `DB` | 定义 byte 常数表 |
| `DW` | 定义 word 常数表 |
| `END` | 结束汇编 |

### 7.4 数值和操作数规则

- `0x`/`0X` 前缀表示十六进制，末尾不能再加 `H/h`。
- `H/h` 后缀表示十六进制地址或常数。
- `#` 表示立即数。
- `MOV A,#123` 中 `123` 为十进制立即数。
- `MOV A,#0x80`、`MOV A,#80H`、`MOV A,#80h` 均为合法立即数。
- 8 位立即数范围为 `0~255`，超出范围报错。
- 寄存器直接地址允许落在 SFR 或 SRAM 范围内。
- 直接使用 SFR 区地址作为普通地址时给出警告，提示用户确认是否应使用 SRAM 地址。
- `ADD A,#TAB001` 和 `MOV A,#TAB001` 作为表地址低 8 位使用时，允许标签地址超过 255，只取低 8 位生成机器码。

### 7.5 EQU 处理

`EQU` 支持：

- 常量立即数。
- SFR/SRAM 地址别名。
- 位索引别名。

示例：

```asm
BIT0      EQU 1
BUF_ADDR  EQU 80H

BSET PA_POE, BIT0
SUB  A, #BIT0
```

编译器应根据指令操作数位置判断 EQU 是立即数、寄存器地址还是位索引，避免把所有 EQU 固定当作常量。

### 7.6 DB/DW 常数表

`DB` 支持混合格式：

```asm
DB 10H, 20H, 0x30, 'A', 100, 0x00
DB "Hello World"
DB 'Hello, HK64S8x!'
```

要求：

- 单引号和双引号字符串均支持。
- `DB` 字符串结尾自动追加 `0x00`。
- `DB` 按两个 byte 组合为一个 MTP word；奇数字节末尾补 `0x00`。
- `DW` 每个常量生成一个 MTP word。
- `DB` 常量范围为 `0~0xFF`。
- `DW` 常量范围为 `0~0xFFFF`。

HK64S8x 常数查表机器码特殊编码规则：

- 对 DB/DW 形成的 16 位 word，先交换高低字节。
- 交换后的高字节再进行高低 4 bit 交换。
- 例如 `DW 0x1234` 最终写入机器码为 `0x4312`。

### 7.7 地址和空间限制

地址范围由当前 MCU 描述文件提供：

- 程序空间范围：`mcu/*.json` 的 `memory.code_range`，默认 `0x0000~0x03FF`。
- SFR 范围：默认 `0x00~0x7F`。
- SRAM 范围：默认 `0x80~0xBF`，部分硬件调试读取覆盖 `0x80~0xFF`。
- OPTION 范围：由芯片描述和寄存器表决定。

ORG、标签、JMP/CALL 均按 MTP word 地址处理。

## 8. 输出文件需求

### 8.1 输出目录

工程构建输出目录默认为：

```text
<工程目录>/build
```

构建输出目录可在项目选项中调整，但默认必须与 V1 行为兼容。

### 8.2 输出格式

支持：

| 输出文件 | 说明 |
| --- | --- |
| `.asm` | C 编译器生成的中间 ASM，可审查 |
| `.bin` | 16 位机器码按小端序输出 |
| `.hex` | Intel HEX 格式 |
| `.map` | 符号表、程序统计、C/ASM 映射 |
| `.sym` | 可选符号表，按工程设置生成 |
| `.lst` | 可选机器码列表，按工程设置生成 |
| `.diag.json` | 结构化诊断输出 |
| `.sourcemap.json` | C/ASM 行到 MTP word 地址映射 |

输出格式由工程选项 `outputFormat` 控制：

- `BIN + HEX + MAP`
- `BIN + HEX`
- `BIN`
- `HEX`

### 8.3 构建日志

构建日志必须包含：

- 工程名。
- MCU 型号。
- C 源文件列表。
- ASM 源文件列表。
- include 路径。
- C 编译耗时。
- ASM 汇编耗时。
- 输出文件路径。
- 代码大小。
- 警告和错误统计。

## 9. 资料服务需求

### 9.1 资料文件

主要数据文件：

| 文件/目录 | 说明 |
| --- | --- |
| `docs/instruction_set.json` / `docs/instruction_set.xlsx` | 指令集定义，优先加载 JSON，缺失时回退 Excel |
| `docs/register_set.json` / `docs/register_set.xlsx` | SFR/OPTION 寄存器定义和别名，优先加载 JSON |
| `mcu/HK64S8101.json`、`mcu/HK64S8102.json` | 芯片型号、内存范围、引脚、外设、颜色配置 |
| `include/REG825.INC` | 汇编 include 兼容文件，可由寄存器表生成或校验 |
| `examples/function_test/*` | 功能应用示例工程 |
| `examples/instruction_test/*` | 指令覆盖示例工程 |
| `config.json` | UI 配置、OPTION 上次配置、AI 设置等本地配置 |

### 9.2 启动校验

IDE 启动时必须执行资料校验：

- 检查 JSON 是否可解析。
- 检查文件编码是否为 UTF-8。
- 检查必填字段是否存在。
- 检查指令 `mnemonic`、`asm_syntax`、`operand_pattern`、`value_hex` 是否完整。
- 检查寄存器 `name`、`address`、`address_int`、`kind` 是否完整。
- 检查 MCU `chip_model`、`series`、`memory`、`pins`、`peripherals` 是否完整。
- 检查 `register_set` 中 `kind=OPTION` 是否可生成 OPTION UI。
- 检查寄存器说明中的 HTML 或 bit 字段不会导致 UI 注入风险。

### 9.3 失败处理

- JSON 解析失败时，尝试回退 XLSX。
- JSON 与 XLSX 均失败时，IDE 仍可打开，但构建、补全、OPTION、AI 生成和仿真相关能力必须禁用，并在 Problems 面板显示明确错误。
- 启动后提供“工具 -> 资料校验”入口，可手动重新校验。
- 校验报告可导出为 JSON。

## 10. 在线烧录和通信需求

### 10.1 串口连接

烧录模块应支持：

- 自动枚举可用 COM 口。
- 默认使用用户选择的 COM 口；未选择时使用第一个可用 COM 口。
- 默认波特率 115200。
- 连接时发送设备复位并读取设备信息。
- 打印 TX/RX/解析日志，便于排查协议问题。
- 连接状态显示在状态栏。

### 10.2 协议基本约定

协议要求：

- SOF 固定 `0xAA`。
- LEN 为 Payload 长度，小端序，不包含 CRC。
- CRC16-CCITT，计算范围为 `SOF + CMD + LEN + DATA`。
- 单帧 Payload 最大 300 字节。
- 通用应答 Payload 第 1 字节为状态码。
- 应答命令码为 `REQ_CMD | 0x80`。

状态码必须映射为可读文本，包括：

- `ACK_SUCCESS`
- `ERR_FRAME_HEADER`
- `ERR_CRC_ERROR`
- `ERR_CMD_UNSUPPORTED`
- `ERR_DATA_LENGTH`
- `ERR_ADDRESS_OUT_OF_RANGE`
- `ERR_DEVICE_BUSY`
- `ERR_WRITE_FAILED`
- `ERR_DEBUG_MODE_NOT_ENTERED`
- `ERR_BREAKPOINT_OVERFLOW`
- `ERR_PACKET_SEQUENCE`
- `ERR_UNKNOWN`

### 10.3 在线 MTP 烧录

在线烧录流程：

1. 检查工程已打开。
2. 检查 `build/<工程名>.bin` 是否存在；不存在时提示先构建。
3. 读取 BIN 文件并按 16 位 word 小端转换为 MTP 数据。
4. 连接烧录器。
5. 读取设备信息并校验 MTP 容量。
6. 进入 MTP 烧录模式。
7. 分包写入 MTP 数据。
8. 如需 OPTION，则进入 OPTION 模式并写 OPTION。
9. 烧录完成后发送目标芯片上电复位命令 `CMD=0x05`。
10. 断开串口或保持连接，按用户设置执行。

MTP 分包写入单包数据最大 256 字节，协议 Payload 最大 300 字节。

### 10.4 烧录菜单复位

烧录菜单下“复位”功能只发送目标芯片上电复位命令：

```text
CMD_TARGET_POWER_RESET = 0x05
```

该命令不带任何参数。

### 10.5 OPTION 选项字

OPTION 选项字功能应支持：

- 根据寄存器表中 `kind=OPTION` 的寄存器动态生成 UI。
- 显示复位值。
- 支持寄存器整体数值输入。
- 支持 bit 复选框配置。
- 支持读取设备 OPTION。
- 支持烧录单个 OPTION 寄存器。
- 支持烧录全部 OPTION。
- 支持保存上次全部烧录的 OPTION 值到本地配置。
- 支持从工程配置加载默认 OPTION。
- 支持导出 OPTION 配置 JSON。

### 10.6 离线下载

离线下载流程：

1. 连接设备。
2. 设备复位。
3. 读取设备信息。
4. 离线代码擦除。
5. 离线代码分包写入。
6. 离线代码 CRC 校验。
7. 断开串口。

当前有效离线命令以协议中的 `0xA0/0xA1/0xA2` 为准。

## 11. 软件仿真需求

### 11.1 软件仿真能力

软件仿真应在 PC 端模拟 HK64S8x 指令执行，支持：

- 加载当前编译生成的机器码。
- 复位 PC 和运行状态。
- 单步执行。
- 连续运行。
- 暂停和停止。
- 软件断点。
- 运行到光标。
- Step Over / Step Out。
- 更新寄存器、SRAM、SFR、变量观察和代码窗口。
- 从 C 源行映射到 ASM/MTP 地址。

### 11.2 调试窗口

软件仿真状态下应显示：

- 寄存器窗口：PC、ACC、STATUS、标志位、SFR 等。
- 内存窗口：SRAM 数据。
- 变量窗口：默认空白，用户输入变量名后添加观察。
- 代码窗口：显示从 `0x0000` 到最终地址的完整 MTP 段。
- 输出/IO/波形相关调试标签页。

变量窗口要求：

- 默认无自动填充变量。
- 支持双击或回车添加变量。
- 无效名称显示 `--`。
- C 变量按调试符号读取。
- 结构体变量可展开显示成员。
- EQU 如果表示地址变量，应按变量地址读取；如果只是常量，应按常量处理。

## 12. 硬件仿真需求

### 12.1 硬件仿真入口

硬件仿真模式由项目选项选择。进入硬件仿真时：

- 连接烧录仿真器。
- 发送进入硬件仿真命令 `0x80`。
- 不自动烧录 MTP。
- 读取一次调试状态。
- UI 进入调试状态。

### 12.2 硬件限制

由于芯片硬件限制，硬件仿真当前稳定支持：

- 复位。
- 全速运行。
- 一个硬件断点。
- 断点停止主动上报。
- SFR/SRAM 状态读取。

硬件调试状态无法返回：

- PC。
- ACC。
- STATUS。

因此 PC 显示依赖主动上报地址或当前断点地址辅助定位；ACC/STATUS 在硬件模式下不能视为硬件实时返回值。

### 12.3 运行状态 UI 约束

硬件仿真运行中：

- 运行命令发送成功后进入运行状态。
- 运行状态下只有复位按钮可点击，其它不支持按钮置灰。
- 到达断点后，设备主动上报 `0x89`。
- IDE 收到 `0x89` 后停止运行状态，读取调试状态，更新 SFR/SRAM 和断点光标。

### 12.4 调试状态解析

硬件调试状态命令 `0x88` 的设备返回格式为：

```text
状态 1 字节 + SFR 128 字节 + SRAM 128 字节
```

协议层剥离状态字节后，业务层通常看到：

```text
SFR[00H~7FH] + SRAM[80H~FFH]
```

IDE 应按上述范围更新寄存器窗口和内存窗口。

### 12.5 断点处理

硬件仿真只支持一个断点：

- 设置断点时发送断点索引 `0` 和地址。
- 设置成功后界面显示断点。
- 设置断点不应强制跳转到 `0x0000`。
- 清除单个断点发送 `0x85`。
- 退出硬件仿真时强制清除本地所有断点状态。

## 13. 测试模式需求

### 13.1 测试模式入口

测试模式位于“工具”菜单和 Activity Bar，用于直接验证烧录器和芯片通信功能。测试模式必须独立于工程构建，可在未打开工程时使用。

### 13.2 测试模式页面

测试模式包含以下标签页：

- `MTP CODE`
- `SRAM`
- `SFR`
- `Writer1`
- `Writer2`

### 13.3 MTP CODE

MTP CODE 页支持：

- 设置起始地址。
- 设置读取长度。
- 读取全部 MTP。
- 按 word 形式显示读取内容。
- 导出读取结果。

读取全部 MTP 当前只发送 MTP 读取命令 `0x21`，不应先发送硬件仿真进入命令 `0x80`。

### 13.4 SRAM/SFR

SRAM/SFR 页支持：

- 单地址读取。
- 单地址写入。
- 批量读取。
- 批量写入。
- 十六进制和十进制显示切换。

批量读取应使用协议支持的批量读取命令，不应一个字节一个命令读取。

### 13.5 Writer1

Writer1 用于循环 MTP 烧录测试：

- 默认烧录次数 100。
- 默认 MTP word 个数 64。
- 烧录次数范围 1~1,000,000。
- MTP word 个数范围 1~1024。
- 每次烧录的所有 word 内容一致。
- 第 N 次烧录 word 值为 `N & 0xFFFF`。
- 两次烧录间隔 50ms。
- 显示进度条和当前烧录内容。
- 烧录失败时提示失败次数和日志。

### 13.6 Writer2

Writer2 与 Writer1 基本一致，但数据规则不同：

- 第 1 次烧录 `0xFFFF`。
- 第 2 次烧录 `0x0000`。
- 后续按 `0xFFFF` / `0x0000` 循环切换。

## 14. Kun AI 编程需求

### 14.1 Kun 移植定位

V2.0 AI 编程要求移植根目录 `Kun` 开源框架实现。Kun 不是参考 UI，而是 AI 编程基座。IDE 应复用：

- `Kun/kun` 本地 HTTP/SSE runtime。
- 线程、回合、事件、审批和用量的 JSONL 持久化机制。
- Model Provider 配置和 OpenAI-compatible/DeepSeek 等模型接入能力。
- Agent loop、工具调用、审批、sandbox、上下文压缩。
- 计划、Todo、变更审查、diff 展示能力。
- GUI 中的设置、模型配置和 runtime 状态管理思路。

移植时必须完成许可证和商用合规评估；如 Kun 当前许可证限制商业使用，发布前必须明确授权边界。

### 14.2 Kun runtime 集成

Electron 主进程负责启动 Kun runtime：

```text
kun serve --host 127.0.0.1 --port <auto> --data-dir <userData>/kun --runtime-token <token>
```

要求：

- 端口自动分配或冲突重试。
- runtime token 必须随机生成并仅本机使用。
- IDE 启动时检测 Kun runtime 健康状态。
- Kun 崩溃时显示状态并允许重启。
- 用户可在设置中查看 runtime 日志路径。

### 14.3 模型配置

AI 编程必须配置真实外部大模型参数：

- `base_url`
- `model`
- `api_key`
- 可选模型列表和备用模型。
- Provider 名称。
- 上下文窗口。
- 是否启用自动压缩。

配置优先级：

1. 内置默认值。
2. IDE 用户设置。
3. Kun config。
4. 环境变量。

### 14.4 AI 编程入口

AI 编程功能位于：

- 工具菜单：AI 编程。
- 工具菜单：AI 编程设置。
- 编译工具栏：AI 编程按钮。
- Activity Bar：AI 视图。
- 编辑器右键：解释代码、生成代码、修复诊断、生成测试。

### 14.5 HK 工程上下文

Kun AI 请求必须注入 HK 上下文：

- 当前工程文件树。
- 当前打开文件。
- 当前选中代码。
- C 编译诊断。
- ASM 汇编诊断。
- 当前 MCU 型号。
- `instruction_set` 指令集摘要。
- `register_set` 寄存器摘要。
- `mcu/*.json` 内存、引脚、外设摘要。
- 当前构建输出和 map/sym 信息。
- 烧录/仿真日志片段。

上下文注入必须有大小限制，超出时按摘要、检索或用户选择范围提供。

### 14.6 AI 生成流程

AI 编程支持：

- 用户输入自然语言需求。
- Kun 澄清需求并生成实现计划。
- 根据当前工程上下文生成 C 或 ASM 代码。
- 支持流式输出。
- 支持完整 C 文件、完整 ASM 文件、函数片段、寄存器初始化片段。
- 支持将模型输出进行后处理。
- 调用本地 C 编译器和 ASM 汇编器校验生成代码。
- 根据编译错误执行本地修复或模型修复。
- 最多模型修复 3 轮，总修复流程最多 10 轮。
- 生成 diff，用户审查后再写入文件。

### 14.7 AI 约束

AI 生成必须遵守：

- 只使用指令集和寄存器表中存在的指令/寄存器名。
- 生成 C 代码时只使用当前支持的 C 子集。
- 可使用结构体变量，但不得生成第一阶段不支持的复杂结构体能力。
- 不直接把立即数写入 RAM/SFR，应先写 A 再写目标。
- SFR 名称必须使用当前 `REG825.INC/register_set.json` 规则，例如 `PA_POE/PA_POD/PA_PPU`。
- 生成代码必须能通过当前 C 编译器或 ASM 汇编器校验。
- 未经用户确认不得自动覆盖用户文件。

### 14.8 AI 工具

Kun runtime 应注册 HK IDE 专用工具：

| 工具 | 能力 |
| --- | --- |
| `hk.readProject` | 读取工程结构和配置 |
| `hk.readChipData` | 读取当前 MCU、寄存器和指令摘要 |
| `hk.compileC` | 编译 C 并返回诊断 |
| `hk.assembleAsm` | 汇编 ASM 并返回诊断 |
| `hk.buildProject` | 构建工程 |
| `hk.readBuildArtifacts` | 读取 ASM、MAP、SYM、LST 摘要 |
| `hk.applyPatch` | 经用户审批后写入代码修改 |
| `hk.flashBin` | 经用户审批后烧录 BIN |
| `hk.readDebugState` | 读取仿真状态摘要 |

高风险工具如写文件、执行命令、烧录设备必须走 Kun 审批机制。

## 15. 外部命令接口需求

### 15.1 CLI 入口

V2.0 提供统一 CLI：

```powershell
HK64S8x_IDE.exe --cli <command> [参数]
```

同时保留 PowerShell 包装脚本以兼容外部工具：

```powershell
powershell -ExecutionPolicy Bypass -File "HK64S8x_CLI.ps1" <command> [参数]
```

### 15.2 支持命令

| 命令 | 功能 |
| --- | --- |
| `open-project` | 带界面打开 IDE，并打开指定 `.hkproj` 工程 |
| `open-project-info` | 输出工程信息 JSON，不打开界面 |
| `build-project` | 编译指定 `.hkproj` 工程 |
| `build-file` | 编译指定 C/ASM 文件 |
| `flash-bin` | 烧录指定 `.bin` 文件 |
| `validate-data` | 校验指令、寄存器、MCU 资料 |
| `kun-status` | 查询 Kun runtime 状态 |

### 15.3 JSON 输出

成功输出：

```json
{
  "success": true,
  "result": {}
}
```

失败输出：

```json
{
  "success": false,
  "error": "错误信息",
  "diagnostics": []
}
```

### 15.4 多实例要求

应用启动不应强制单实例。用户在已打开应用的情况下再次启动，应允许打开新的 IDE 窗口。CLI 命令默认不复用现有窗口，除非显式指定 `--reuse-window`。

## 16. 示例工程需求

### 16.1 C 示例工程

V2.0 必须新增 C 示例：

- `gpio_blink_c`
- `timer_delay_c`
- `pwm_output_c`
- `option_config_c`
- `struct_config_c`
- `mixed_c_asm_project`

`struct_config_c` 必须覆盖结构体变量声明、成员赋值、成员读取和寄存器初始化。

### 16.2 V1 功能测试示例

保留并迁移 `examples/function_test` 中的应用示例：

- access_control_terminal
- battery_charger_manager
- elevator_floor_dispatch
- industrial_alarm_panel
- ir_remote_decoder
- motor_soft_start_controller
- smart_lighting_controller
- temperature_humidity_logger
- washing_machine_sequence
- water_pump_controller

### 16.3 V1 指令测试示例

保留并迁移 `examples/instruction_test` 中的指令覆盖示例：

- arith_logic_basics
- bit_ops_matrix
- branch_jump_call_return
- carry_borrow_edges
- full_instruction_matrix
- move_exchange_matrix
- pseudo_directive_and_data
- shift_rotate_matrix
- skip_condition_matrix
- system_control_ops

示例工程应可通过 IDE 打开并编译，用于回归验证 C 子集、结构体、指令集、伪指令、寄存器名、DB/DW 常数表和基础工程流程。

## 17. 打包和版本需求

### 17.1 版本来源

V2.0 应用版本以 Electron 项目 `package.json` 中 `version` 为主版本来源。关于页面、安装包文件名和 CLI `--version` 输出必须一致。

### 17.2 打包方式

V2.0 使用 electron-builder 打包 Windows NSIS 安装器。打包时应包含：

- Electron 主程序。
- React 渲染资源。
- Monaco Editor worker 资源。
- 工具链可执行文件或脚本。
- Kun runtime 构建产物。
- `docs/instruction_set` / `docs/register_set` 数据文件。
- `mcu` 芯片描述。
- `include` 文件。
- `examples` 示例工程。
- 图标和 logo 资源。
- CLI/PowerShell 调用入口。
- 协议文档和用户手册。

### 17.3 构建缓存清理

打包完成后，可清理可再生成的构建缓存和中间产物，但必须保留最终 release artifacts。清理策略必须区分：

- 可删除：临时缓存、构建中间目录、Electron/Vite/Rust 等可再生成中间产物。
- 不可删除：安装包、便携包、release notes、最终构建报告。

## 18. 回归测试需求

### 18.1 文档验收

V2.0 PRD 必须逐章覆盖 V1.0 的 1-16 章功能点，并对以下功能有明确章节：

- 菜单项。
- 工具栏按钮。
- 工程文件格式。
- 汇编指令来源。
- EQU。
- DB/DW。
- 输出文件。
- 在线烧录。
- OPTION。
- 离线下载。
- 软件仿真。
- 硬件仿真。
- 测试模式 Writer 参数。
- AI 编程。
- CLI JSON 输出。
- 示例工程。
- 打包。
- 可视化验证。

### 18.2 C 编译测试

必须覆盖：

- 基础类型。
- 全局/局部变量。
- 数组。
- 函数调用。
- if/else。
- for/while。
- break/continue。
- 位运算。
- 寄存器宏访问。
- 结构体类型声明。
- 结构体变量声明。
- 结构体初始化或逐成员赋值。
- 结构体成员读写。
- C 到 ASM 输出。
- ASM 到 BIN 输出。

### 18.3 ASM 与输出测试

必须覆盖：

- 协议帧和状态码测试。
- 汇编语法和机器码生成测试。
- DB/DW 常数表测试。
- EQU 地址/位索引/立即数测试。
- MAP/SYM/LST 输出测试。
- 源行到 MTP 地址映射测试。

### 18.4 烧录与仿真测试

必须覆盖：

- 在线烧录流程测试。
- OPTION 命令流程测试。
- 离线下载测试。
- 串口异常和 CRC 错误处理。
- 软件仿真状态更新测试。
- 硬件仿真 UI 状态和主动上报测试。
- 测试模式 MTP/SFR/SRAM/Writer 测试。

### 18.5 Kun AI 测试

必须覆盖：

- Kun runtime 启动和健康检查。
- 模型配置保存和读取。
- 工程上下文注入。
- C 代码生成。
- ASM 代码生成。
- 编译诊断反馈。
- 最多 3 轮模型修复。
- diff 审查。
- 写文件审批。
- 烧录工具审批。

### 18.6 可视化验证

涉及 UI 的修改，除单元测试外，还应启动真实应用进行人工或截图验证：

- 主窗口可打开。
- 菜单/工具栏显示正常。
- 中文无乱码。
- Monaco 编辑器正常加载。
- 资源管理器显示工程树。
- C/ASM 语法高亮正常。
- 问题和输出面板显示正常。
- 调试窗口无重叠。
- 测试模式弹窗和进度条显示正常。
- AI 面板能显示 Kun runtime 状态。
- 关于页面版本正确。

## 19. 已知限制和边界

1. C 编译器第一阶段不是完整 C89/C99 编译器。
2. 第一阶段不支持复杂指针结构体、结构体位域、匿名结构体、动态内存。
3. 结构体数组、结构体整体赋值、结构体作为返回值可作为后续增强。
4. 硬件仿真受芯片限制，不能读取 PC、ACC、STATUS。
5. 硬件仿真当前只稳定支持一个断点。
6. MTP、SFR、SRAM、OPTION 操作以当前通信协议文档为准。
7. V1 旧 Python/PySide UI 不作为 V2 UI 实现基础，只作为业务功能参考。
8. Kun 框架移植必须完成许可证、模型服务和用户数据安全评估后才能发布。
9. `docs/register_set.json` 和 `mcu/*.json` 如存在编码或 JSON 格式问题，必须由资料服务报告并提供回退，不得静默失败。

## 20. 交付优先级

### 20.1 P0

- Electron + React + TypeScript 基础应用。
- VS Code 风格 Workbench Shell。
- Monaco C/ASM 编辑器。
- `.hkproj` 工程管理。
- 资料服务和启动校验。
- C 嵌入式基础子集编译，含结构体变量。
- C 到 ASM 到 BIN/HEX/MAP 构建链路。
- Problems/Output 面板。
- CLI `build-project`。

### 20.2 P1

- 在线烧录。
- OPTION 选项字。
- 软件仿真。
- 硬件仿真。
- 测试模式。
- 示例工程。
- electron-builder 打包。

### 20.3 P2

- Kun AI 编程完整移植。
- AI 代码生成、编译修复、diff 审查。
- 外部自动化增强。
- 更多 C 子集能力。
- UI 插件和图形化外设配置。
