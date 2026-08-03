# HK64S8x IDE 详细完善计划清单

> 版本：2026-07-16  
> 依据：  
> - `docs/IDE应用设计需求文档V2.0.md`（设计基线）  
> - 主线一（编译）/ 主线二（烧录）截图清单  
> - Keil μVision 对照（功能 · 界面 · 快捷键）  
> - 当前仓库实现差距盘点  
> 产品目标：靠近 `C:\Keil_v5` 的日常手感与工作流，功能子集够用；**不集成** armclang / Pack / `.uvprojx` / ULINK 全家桶  

> 当前对照和下一步执行顺序以 [keil-feature-comparison-checklist.md](keil-feature-comparison-checklist.md) 为准。本文件第 1 节保留了开工时基线，已同步标注当前实现。

---

## 0. 与 V2.0 需求文档对齐结论（2026-07-16）

### 0.A V2.0 P0 对照现状

| V2.0 P0 项 | 现状 | 备注 |
|------------|------|------|
| Electron + React + TS 应用 | 有 | 主进程/渲染/preload 分层已落地 |
| Workbench Shell | 有 | Keil 密度菜单/双工具栏；非完整 VS Code Activity Bar |
| Monaco C/ASM | 有 | 诊断/部分语言服务 |
| `.hkproj` v2 | 有 | 含 V1 兼容加载 |
| 资料服务 | 有 | instruction/register JSON |
| C 子集含结构体 | 半→增强中 | if/while/for/struct 已有；一维数组仍 fail-closed |
| C→ASM→BIN/HEX/MAP | 有 | Program Size 已改为真实统计 |
| Problems/Output | 有 | F4/Shift+F4 跳错误已接线 |
| CLI build-project | 有 | |

### 0.B V2.0 P1 对照现状

| V2.0 P1 项 | 现状 | 备注 |
|------------|------|------|
| 在线烧录 | 半 | 协议/MTP 有；握手连接测试已接线（本轮） |
| OPTION | 半 | 读写有；写后回读仍弱 |
| 软件仿真 | 半 | 有基础；窗口密度不足 |
| 硬件仿真 | 半 | ICE 命令有；gutter/单硬件断点 UX 待齐 |
| 测试模式 | 半 | 服务存在 |
| 示例工程 | 增强 | 新增 `struct_config_c`（本轮） |
| NSIS 打包 | 有 | Kun stage v9，Setup <100MB |

### 0.C 本轮已落地改进（相对计划清单）

- [x] `compile-current-file` 真正走 `onlySourcePaths`（非整工程）
- [x] F10 Step Over 菜单接线（硬件路径暂映射 step）
- [x] 串口 open 应用 stopBits/parity
- [x] `FlashService.getDeviceInfo` + `testFlashConnection` + UI「连接测试」
- [x] 示例 `struct_config_c` + 工程打开入口
- [x] 需求原文入库：`docs/IDE应用设计需求文档V2.0.md`

### 0.C2 本轮分步交付（Step 1–5）

- [x] Step1：一维数组 + 标量/数组初始化器（含 `c-frontend` 回归）
- [x] Step2：MTP 进度条 + 写后校验 + OPTION 写后回读 + Flash UI 进度
- [x] Step3：Monaco gutter 断点 + PC 高亮
- [x] Step4：相关单测修复与验收（MTP verify mocks / workbench open-AI）
- [x] Step5：COM 热插拔轮询（Flash 面板可见时 2s 扫描；拔出禁用 Download；状态栏标红）

### 0.C3 本轮分步交付（Step 6–8）

- [x] Step6：软件多断点 vs 硬件单断点（服务层 `breakpoints[]`、gutter 按地址清除、硬件替换提示）
- [x] Step7：诊断列精确（`column` 贯通 build → markers → 跳转/Problems）
- [x] Step8：Writer 超时/重试（`.hkproj` `timeoutMs`/`retryCount` + 配置 UI → FlashService）

### 0.C4 本轮分步交付（Step 9–11）

- [x] Step9：更多 C 诊断补齐 `column`（语法/缺分号/指针/声明/赋值/resolveOperand）
- [x] Step10：Ctrl+B 断点列表对话框（跳转/按地址清除/Clear All）
- [x] Step11：Writer 日志时间戳 + RX elapsed + Result 汇总 + Flash 清空/复制 + 日志截断

### 0.C5 本轮分步交付（Step 12–14）

- [x] Step12：ASM 诊断列号（`parseRequiredByte/Word`、`EmitUnit.sourceColumn`、未知指令）
- [x] Step13：主菜单 `Writer` → `Flash`（中文「烧录（Flash）」；兼容旧名 Writer）
- [x] Step14：`docs/hardware-smoke.md` + 连接测试失败分类（TIMEOUT/CRC/NACK/无端口）

### 0.C6 本轮分步交付（Step 15–17）

- [x] Step15：`docs/flash-protocol.md` 与 `flash-protocol.ts` 常量同步
- [x] Step16：ASM 操作数诊断列精确（`argColumns` / DB·DW·MOV·CALL/JMP）
- [x] Step17：串口 `open` 选项完整单测（默认 8N1 + 自定义 baud/stop/parity）

### 0.C7 本轮分步交付（Step 18–20）

- [x] Step18：Writer 超时矩阵 / 可配置重试 / busy 线性退避 + 单测
- [x] Step19：`CMD_GET_DEVICE_INFO` 解析 Chip/Ver + Flash/状态栏展示 + 可选手握门禁
- [x] Step20：TX/RX 日志字段确认 + `onLog` / `flash-log-appended` 钩子

### 0.C8 本轮分步交付（Step 21–23）

- [x] Step21：复位矩阵（MTP 前/后电源复位、Writer 电源复位 vs Debug 软件复位）
- [x] Step22：OPTION 脏标记 + 面板保持 + Raw hex
- [x] Step23：OPTION 写后回读字段级 diff（寄存器/位名）

### 0.C9 本轮分步交付（Step 24–25）

- [x] Step24：`docs/mtp-programming.md` + `MTP_CHUNK_BYTES` + 失败已写范围日志
- [x] Step25：`flash.staleBuildPolicy`（block/warn）+ Flash 配置 UI + 单测

### 0.D 下一刀优先

1. MTP 合作式取消（可选）
2. 离线/在线校验错误格式统一巩固
3. 真机核对 `CMD_GET_DEVICE_INFO` chipId 表

---

## 0. 文档用法与约束

### 0.1 如何使用本文档

- 每个小块均为可独立完成、可勾选的工作单元。
- 状态约定：`[ ]` 未做 / `[~]` 进行中 / `[x]` 已验收。
- 每完成一小块，必须同时满足本节「交付门槛」。
- 修改代码时遵循仓库既有约束：TS/TSX 尽量 ASCII；窄补丁；改 UI 后跑 `test` + `typecheck` + `build`。

### 0.2 交付门槛（每一小块通用）

1. 有对应用例或手动验收步骤写在该小块下。
2. 相关单测通过；若属 UI，至少覆盖 reducer / workflow / 服务层之一。
3. 不引入未接线菜单入口；做不完的入口宁可隐藏。
4. 文档中若标注「依赖」，上游未完成不得宣称本块完成。

### 0.3 明确不做（本阶段）

- 对接 `C:\Keil_v5` 工具链、Pack Installer、CMSIS、RTE Component Viewer。
- 完整 ANSI C / 浮点 / 标准库 / RTOS。
- GDB / DAP / J-Link / ULINK 调试驱动。
- 多工程 Workspace（Keil Multi-Project）完整实现（可列为远期）。
- Kun AI 冷启动优化、飞书/微信渠道（打包与宿主窗口已可用，深化后置）。
- 通用串口终端（COM 优先服务写手/调试协议）。

### 0.4 关键路径速查

| 领域 | 主要路径 |
|------|----------|
| C 前端 | `src/shared/compiler/c-frontend.ts` |
| 汇编器 | `src/shared/compiler/asm-assembler.ts` |
| 构建 | `src/main/build-service.ts` |
| 工程 Schema | `src/shared/project-schema.ts` |
| 烧录协议 | `src/shared/flash-protocol.ts` |
| 烧录服务 | `src/shared/flash-service.ts` |
| 串口 | `src/main/serial-flash-transport.ts`, `serialport-adapter.ts` |
| 烧录工作流 | `src/main/flash-program-service.ts` |
| 调试 | `src/main/hardware-debug-service.ts`, `software-simulator.ts` |
| UI 菜单/快捷键 | `src/renderer/src/workbench/workbench-model.ts` |
| UI 总控 | `src/renderer/src/App.tsx` |
| 状态 | `src/renderer/src/workbench/workbench-state.ts` |

---

## 1. 现状基线（开工前认知）

### 1.1 主线一 · 编译（对照截图 10 项）

| # | 项 | 现状 | 说明 |
|---|----|------|------|
| 1 | C 子集语法 | 有限但可用 | 已支持常用控制流、数组、结构体、位/算术/逻辑运算；边界见 C 子集文档 |
| 2 | 词法语法 + 定位 | 有 | 诊断已贯通文件、行、列和错误码 |
| 3 | 语义分析 | 有限 | 已有未定义、重复定义、参数和中断入口检查 |
| 4 | 中间表示 IR | 明确边界 | 当前采用 C 直出 ASM，未引入独立 IR |
| 5 | ASM 生成 + 映射 | 有 | 生成 ASM、BIN 和 C/ASM 源码映射 |
| 6 | ASM 汇编器 | 有限 | 当前芯片指令集和伪指令已覆盖，非通用汇编器 |
| 7 | 机器码产物 | 有 | `.bin/.hex/.lst/.map/.asm` |
| 8 | 地址与容量 | 有 | BIN/MTP 容量在构建和烧录前检查 |
| 9 | Program Size 规范 | 有 | 输出真实 Code、RO-data、RW-data、ZI-data 统计 |
| 10 | UI 集成 | 有 | Build、Problems、源码映射和单文件编译已接线 |

### 1.2 主线二 · 烧录（对照截图 10 项）

| # | 项 | 现状 | 说明 |
|---|----|------|------|
| 1 | 串口库 | 有 | 枚举/开关/收发 |
| 2 | COM 自动刷新 | 有 | 自动探测、手动刷新和热插拔轮询 |
| 3 | 烧录工具配置 | 有 | 连接测试、波特率、停止位、校验位和超时重试均已接线 |
| 4 | 协议帧 | 有 | CRC/命令/状态 |
| 5 | 握手/芯片识别 | 有 | `GET_DEVICE_INFO` 连接测试返回芯片和固件版本 |
| 6 | 复位流程 | 有 | MTP 前后电源复位、软件复位均有明确路径 |
| 7 | OPTION | 有 | 读写、写后回读以及寄存器/位字段差异 |
| 8 | MTP 写入 | 有 | 分块、进度、过期构建保护和日志 |
| 9 | 校验 | 有 | MTP 默认写后读回，离线协议自带校验 |
| 10 | Writer 日志 | 有 | TX/RX、时间戳、耗时、吞吐和结果汇总 |

### 1.3 推荐实施总序

```
里程碑 A（可写简单工程）  → 主线一：语法子集 + 真 Size + 诊断列号 + UI 纠偏
里程碑 B（可稳烧）        → 主线二：握手 + 串口参数生效 + 进度/校验/OPTION 回读
里程碑 C（可调）          → 主线三：gutter 断点 + Run/Step 手感 + 调试窗内容
里程碑 D（像 Keil）       → 主线四/五：快捷键焦点、F4、工具栏、工程树打磨
里程碑 E（可发 0.1.x）    → 主线七：回归 + 安装包验证
```

---

## 2. 主线一：编译功能（细化）

### 2.0 编译主线目标与验收

**目标：** 用户能用受支持子集写出 Blink 级以上工程（含简单循环与分支），编译失败时准确定位到行列，产物真实可用，Build Output 像 Keil。

**总验收：**

- [ ] `examples/blink-c` 及新增样例全部编译通过。
- [ ] 含 `if` / `while` 的最小样例可生成正确 BIN 并能烧录运行（依赖主线二）。
- [ ] 故意写错语法时，Problems + Monaco + Output 三者指向同一行列。
- [ ] Program Size 与实际 BIN/CODE 用量一致（或可解释的口径文档化）。
- [ ] `npm run test` 中 compiler / build-service 相关套件全绿。

---

### 2.1 C 子集语法定义

#### 2.1.1 语法边界文档

- [ ] 撰写 `docs/hk-c-subset.md`：列出「支持 / 不支持 / 计划支持」三表。
- [ ] 表中至少覆盖：类型、变量/常量、函数、控制流、数组、指针、位操作、SFR、预处理。
- [ ] 每个「不支持」项约定诊断码前缀（如 `C_IF_UNSUPPORTED`）。
- [ ] 在 README 或 Books 页链接该文档。

**验收：** 文档审阅通过；与 `c-frontend.ts` 行为一致（无文档夸大）。

#### 2.1.2 词法记号（为解析器铺路）

- [ ] 定义 Token 类型枚举：keyword / ident / number / op / punct / comment / eof。
- [ ] 实现或抽出 lexer：记录每个 token 的 `offset/line/column`。
- [ ] 数字：十进制、十六进制（`0x`）、二进制（若 ISA 需要）。
- [ ] 注释：`//` 与 `/* */`；未闭合注释报错带列。
- [ ] 单测：空白、注释、运算符边界、非法字符。

**文件倾向：** `src/shared/compiler/c-lexer.ts`（新建）或集中在 `c-frontend.ts` 内分模块。  
**验收：** lexer 单测独立可跑。

#### 2.1.3 已支持语法回归锁定

- [ ] 为现有能力写/补黄金样例：标量、`struct`（若有）、函数、`return`、`&|^`、`+-`、SFR 访问。
- [ ] 快照：期望 ASM 片段或 sourcemap 行数。
- [ ] 确保后续改控制流时不破坏此集。

**验收：** `c-frontend.test.ts` 中「supported」分组全绿。

#### 2.1.4 变量与常量

- [ ] 局部/全局变量声明：`int`、`unsigned`、`char`（按子集约定宽度）。
- [ ] `const` / 立即数初始化。
- [ ] 重复定义 → 诊断；使用未声明 → 诊断。
- [ ] 作用域：块作用域（与控制流一起验收）。

**验收：** 样例 + 故意错误用例。

#### 2.1.5 函数

- [ ] 无参 / 有参函数定义与调用。
- [ ] 参数个数不匹配诊断。
- [ ] 返回值类型基本检查（子集范围内）。
- [ ] `main` / 入口约定与工程「主文件」关系写清。

**验收：** 多函数互调样例；参数错误用例。

#### 2.1.6 控制流：`if` / `else`

- [ ] 解析 `if (cond) stmt` / `if ... else ...` / `else if` 链。
- [ ] 条件表达式：比较运算（`== != < > <= >=`）与布尔语义约定。
- [ ] 代码生成：条件跳转标签（依赖 2.5）。
- [ ] 原 `C_*_UNSUPPORTED` 对 if 的失败用例改为**成功**黄金用例 + 保留非法结构失败用例。

**依赖：** 2.1.2 或现有解析扩展；2.5 ASM 生成。  
**验收：** if/else 样例反汇编语义正确（单测或对照手工 ASM）。

#### 2.1.7 控制流：`while` / `for`

- [ ] `while (cond) stmt`。
- [ ] `for (init; cond; step) stmt`（init/step 可为声明或表达式，按子集裁）。
- [ ] `break` / `continue`（若首版不做，文档标明并 fail-closed）。
- [ ] 循环样例：延时循环、计数翻转 GPIO（贴近 Blink）。

**验收：** while/for 各至少 2 个正例 + 语法错误反例。

#### 2.1.8 `return`

- [ ] 函数内 `return;` / `return expr;`。
- [ ] void/非 void 不一致时诊断（子集约定）。
- [ ] 控制流到达函数末尾无 return 的策略（警告或错误）文档化。

#### 2.1.9 数组（一维优先）

- [ ] 声明：`T name[N];` 与初始化列表（子集长度上限）。
- [ ] 下标读写生成对应 ASM（地址计算）。
- [ ] 越界常量下标可选静态诊断。
- [ ] 多维 / VLA → 明确不支持并诊断。

**验收：** 数组读写样例；非法声明诊断。

#### 2.1.10 基础指针（可二期，但清单含则需排期）

- [ ] 阶段 A（可选延后）：仅支持 `&var`、指针参数、解引用读；写指针算术报错。
- [ ] 阶段 B：简单指针赋值 / 解引用写。
- [ ] 与 SFR 地址取址规则冲突时的约定。

**验收：** 阶段 A 用例；其余 fail-closed。

#### 2.1.11 位操作与 SFR

- [ ] 位运算：`& | ^ ~`、移位 `<< >>`（若硬件支持；不支持则诊断）。
- [ ] SFR / 位域寄存器：对齐 `docs/register_set.json` 与 `include/*.h`。
- [ ] 非法 SFR 名诊断。
- [ ] 补全/hover 留给主线六，此处保证语义正确。

**验收：** 位操作样例；未知 SFR 报错。

#### 2.1.12 Fail-closed 总开关

- [ ] 凡未支持结构**禁止静默丢弃**；必须带 `sourceLine`（及列）。
- [ ] 单测扫描：随机不支持语法仍返回 diagnostic，且无空 ASM 冒充成功。

---

### 2.2 词法 / 语法解析（定位与编辑器同步）

#### 2.2.1 诊断数据结构

- [ ] 统一 `Diagnostic`：`code, message, sourceName, line, column, endLine?, endColumn?, severity`。
- [ ] 构建层透传至 renderer：`BuildDiagnosticInfo` 对齐字段。
- [ ] 旧「仅 line」路径迁移，列默认 1 但注明。

#### 2.2.2 Monaco markers

- [ ] `diagnostic-markers.ts` 使用真实 `column` / `endColumn`。
- [ ] severity 映射：error / warning。
- [ ] 多文件工程：marker 归属正确 model URI。

#### 2.2.3 Build Output / Problems 同步

- [ ] Output 行格式含 `path(line,column): error Cxxxx: message`（贴近 Keil）。
- [ ] Problems 面板与 Output 点击同一路径。
- [ ] 清除旧构建时清空 markers 与 problems。

#### 2.2.4 点击 / 快捷键跳转

- [ ] 点击 diagnostic → 打开文件 + 光标到行列（已有点跳行，补列）。
- [ ] **F4** 下一条错误、**Shift+F4** 上一条（见主线四）。

**验收：** 人为制造 3 个错误，跳转位置正确。

---

### 2.3 语义分析

#### 2.3.1 符号表

- [ ] 作用域栈：全局 / 函数 / 块。
- [ ] 符号：变量、函数、参数、标签（若 C 标签支持）。
- [ ] 查询 API：`lookup` / `define` / 冲突策略。

#### 2.3.2 检查项清单

- [ ] 未定义标识符。
- [ ] 重复定义（同作用域）。
- [ ] 类型不匹配赋值（子集类型系统内）。
- [ ] 函数调用参数个数 / 类型。
- [ ] `#include` 路径：复用并加强 `validateCIncludes`（缺失文件、循环 include）。
- [ ] 宏：见 2.3.3。

#### 2.3.3 宏与工程 `defines`

- [ ] 决定：首版是否实现简易 `#define` 常量替换。
- [ ] 若实现：目标 Options 的 `defines` 数组注入预处理器。
- [ ] 若不实现：Options UI 灰显「未生效」并文档说明（禁止假装生效）。
- [ ] `#ifdef` 等复杂预处理 → 明确不支持或最小子集。

**验收：** defines 要么真生效用例，要么 UI 诚实灰显 + 测试锁定。

---

### 2.4 中间表示 IR

> 策略：里程碑 A 可不阻塞控制流；里程碑 A+ 建议引入，避免 if/循环在字符串拼 ASM 上失控。

#### 2.4.1 IR 设计

- [ ] 文档 `docs/hk-c-ir.md`：指令集（如 `MOV`, `BINOP`, `LOAD`, `STORE`, `CMP`, `JMP`, `BR`, `CALL`, `RET`, `LABEL`）。
- [ ] TypeScript 类型：`IrModule` / `IrFunction` / `IrBlock` / `IrInstr`。
- [ ] 约定临时变量 `t0..tn`、标签命名规则。

#### 2.4.2 AST → IR

- [ ] 表达式降级到临时元。
- [ ] 控制流转基本块。
- [ ] 保留 `sourceLine/column` 附着在 IR 指令上。

#### 2.4.3 IR → ASM（接 2.5）

- [ ] 每条 IR 映射到一条或多条 HK ASM。
- [ ] 单测：小函数 IR 快照。

#### 2.4.4 可选优化（后期）

- [ ] 常量折叠、死代码消除（仅文档占位，不阻塞验收）。

**验收：** 至少一条 if-else 路径经 IR 再生成 ASM；旧直出路径可删除或仅留调试开关。

---

### 2.5 ASM 生成（含行映射）

#### 2.5.1 生成器职责

- [ ] 输入：IR（或过渡期内 AST）；输出：`.asm` 文本 + `CSourceMapEntry[]`。
- [ ] 映射字段：`cPath, cLine, cColumn?, asmPath, asmLine, irOp?`。
- [ ] 每条控制流分支有稳定标签名，避免冲突。

#### 2.5.2 映射质量

- [ ] 复合语句：块内多行分别映射。
- [ ] 宏展开行（若有）映射策略写明。
- [ ] sourcemap JSON 与面板列一致。

#### 2.5.3 与汇编器衔接

- [ ] 生成代码必须被现有 `asm-assembler` 接受。
- [ ] 非法生成视为编译器 bug（单测抓）。

---

### 2.6 ASM 汇编器完善

#### 2.6.1 指令与操作数

- [ ] 对照 `docs/instruction_set.json` 建「已实现 / 未实现」表。
- [ ] 未实现指令：清晰诊断（指令名 + 行）。
- [ ] 寄存器名校验；非法寄存器报错。
- [ ] 立即数范围按指令约束检查。

#### 2.6.2 标签与伪指令

- [ ] 标签前向/后向引用。
- [ ] `EQU` / `ORG` / `DB` / `DW` / `INCLUDE` 回归。
- [ ] 重复标签、未定义标签诊断。

#### 2.6.3 段信息

- [ ] 最小模型：CODE 段地址连续；DATA 区规则文档化。
- [ ] 若引入 `.code` / `.data` 伪指令，解析 + 默认段。
- [ ] 与 MCU `code_range` 交叉校验。

#### 2.6.4 列表与符号

- [ ] `.lst` 含地址、机器码、源行。
- [ ] `.sym` / map 符号表完整（函数、全局、标签）。

**验收：** `asm-assembler.test.ts` 扩展覆盖新指令与段错误。

---

### 2.7 机器码生成

#### 2.7.1 产物清单（保持并验收）

- [ ] `.asm` 生成文件  
- [ ] `.bin`  
- [ ] `.hex`  
- [ ] `.lst`  
- [ ] `.map`  
- [ ] `.sourcemap.json`（或等价）  
- [ ] `.sym`（若有）

#### 2.7.2 产物一致性

- [ ] BIN 长度与 map 中 CODE 用量一致。
- [ ] HEX 可被离线下载路径消费。
- [ ] 多文件工程：明确「最终烧录镜像」是哪一个 BIN（主文件/链接策略）。

#### 2.7.3 多文件策略（小块）

- [ ] **方案选定并文档化**（三选一写进文档）：  
  - A. 仅编译主 C 文件（含 include）；或  
  - B. 多 C 分别编译再「连接」；或  
  - C. 当前扁平拼装。  
- [ ] 实现与选项 UI 一致。  
- [ ] 「编译当前文件」真正只编译活动编辑器文件（见 2.10）。

---

### 2.8 地址分配与容量检查

#### 2.8.1 区域模型

- [ ] 从 MCU profile（HK64S8101/8102）读取：CODE/MTP/SRAM/SFR 范围与大小。
- [ ] 文档化各区单位（字节/字）。

#### 2.8.2 分配器

- [ ] CODE：指令地址递增；ORG 尊重。  
- [ ] DATA/SRAM：全局与临时分配策略。  
- [ ] SFR：不占 DATA 配额。

#### 2.8.3 超限错误

- [ ] CODE 超 `code_range` → 构建失败 + 指明超出字节。  
- [ ] DATA 超限 → 失败。  
- [ ] 单测：人为超小 range。

---

### 2.9 编译输出规范（Program Size）

#### 2.9.1 去掉假数据

- [ ] 删除 `build-service.ts` 中写死的 `Program Size: Code=27024...`。  
- [ ] 按实际统计：  
  - `Code` = CODE 映像字节  
  - `RO-data` / `RW-data` / `ZI-data`：按子集能区分则真实，否则文档降级字段  

#### 2.9.2 Keil 风格 transcript

- [ ] Build started 时间戳  
- [ ] 目标 MCU 名  
- [ ] 每个文件 translating 行  
- [ ] error/warning 计数  
- [ ] Program Size 行  
- [ ] Build time elapsed  
- [ ] 「creating hex file from ...」类收尾行  

#### 2.9.3 CLI JSON

- [ ] `cli` 输出包含 sizes 字段，供回归。  

**验收：** 改一小段代码后 Size 数值变化符合预期。

---

### 2.10 UI 集成（编译）

#### 2.10.1 命令语义纠正

- [ ] `compile-current-file`：仅编译当前 tab 对应源（或 include 闭包）；不暗中整工程。  
- [ ] `build-project`：整工程。  
- [ ] `rebuild`：与 build 区分（清理产物再编）或合并文案，禁止两个按钮同一暗行为无说明。  

#### 2.10.2 Source Map 面板

- [ ] 列：地址、机器码、C 位置、ASM 位置、源文本、诊断/符号引用。  
- [ ] 点击行 → 打开 C 并定位；可选同时高亮 ASM 视图。  
- [ ] Code Window：能打开生成的 `.asm`。  

#### 2.10.3 日志跳错误

- [ ] Output 行可点击。  
- [ ] Problems 列表可点击。  
- [ ] F4 / Shift+F4（主线四）。  

#### 2.10.4 工具栏 / 菜单

- [ ] Build 组图标 tooltip 显示 `F7` / `Ctrl+F7`。  
- [ ] 构建中禁用重复点击或显示 busy。  
- [ ] Stop build（若异步）：可取消或文档说明同步阻塞。  

#### 2.10.5 Options 与编译选项诚实化

- [ ] `optimization` / `warningLevel` / `defines`：接线或灰显。  
- [ ] Linker 页：无链接器则隐藏或只读说明「当前无需链接脚本」。  

---

### 2.11 主线一测试矩阵（强制）

- [ ] `c-frontend.test.ts`：支持集 + 不支持集。  
- [ ] `asm-assembler.test.ts`：新指令与段。  
- [ ] `build-service.test.ts`：产物、Size、超限、include。  
- [ ] CLI build JSON 冒烟。  
- [ ] 至少 1 个硬件无关端到端：源 → bin 哈希稳定。  

---

## 3. 主线二：烧录功能（细化）

### 3.0 烧录主线目标与验收

**目标：** 选好 COM → 连接测试成功识别芯片 → F8 下载带进度 → 校验通过 → OPTION 可安全读写 → 日志可审计。

**总验收：**

- [ ] 真机：握手显示芯片型号/版本。  
- [ ] Blink BIN 下载成功，进度可见，失败有地址级信息。  
- [ ] OPTION 写后回读一致。  
- [ ] 拔插 USB 串口后列表更新（热插拔或轮询）。  
- [ ] 协议相关单测 + fake transport 全绿。  

---

### 3.1 串口库接入（巩固）

#### 3.1.1 主进程 API

- [ ] 枚举：`listPorts` 返回 path/manufacturer/serialNumber。  
- [ ] 打开/关闭：错误码映射为可读中文/英文。  
- [ ] 收发：帧级与原始字节日志开关。  

#### 3.1.2 生命周期

- [ ] 应用退出关闭端口。  
- [ ] 操作互斥：烧录中禁止重入。  

#### 3.1.3 回归

- [ ] `serial-flash-transport.test.ts` 覆盖断开/超时。  

---

### 3.2 COM 自动刷新

#### 3.2.1 手动刷新（保持）

- [x] Flash 面板 Refresh 按钮。  
- [x] 刷新后保持用户已选端口（若仍存在）。  

#### 3.2.2 定时扫描

- [x] 配置间隔（如 2s），仅 Flash 面板可见时运行。  
- [x] 增量 diff：新增/消失提示到 Writer 日志一行。  

#### 3.2.3 热插拔（Windows）

- [x] 评估：采用轮询（2s），无需依赖平台热插拔事件。  
- [x] 选中端口拔出：状态栏 COM 变红 + 禁用 Download。  

**验收：** 拔插设备列表变化 < 3s 体现。 

---

### 3.3 烧录工具配置

#### 3.3.1 参数模型

- [x] 持久化：COM、baud、stopBits、parity、timeoutMs、retryCount。  
- [x] 写入 `.hkproj` flash 段。  

#### 3.3.2 打开串口真实应用

- [x] `SerialOpenOptions` 传入 baud **以及** stopBits、parity、dataBits。  
- [ ] 单测断言 adapter 收到完整选项。  

#### 3.3.3 连接测试（独立）

- [x] UI「连接测试」≠「刷新」。  
- [x] 流程：开串口 → 握手命令 → 显示结果 → 关或保持。  
- [x] 失败：超时/CRC/无设备 分类提示。  

#### 3.3.4 Writer 配置对话框

- [x] 超时、重试可编辑。  
- [x] 保存后立即影响下一次操作。  

---

### 3.4 通信协议帧（巩固与可观测）

#### 3.4.1 帧规范文档

- [x] `docs/flash-protocol.md`：SOF、命令字表、CRC、ACK/NACK、错误码表。  
- [x] 与 `flash-protocol.ts` 常量双向同步。  

#### 3.4.2 可靠性

- [x] 每命令默认超时。  
- [x] 可配置重试；busy 状态退避。  
- [x] 确定性单测：超时、CRC 错、NACK、busy。  

#### 3.4.3 日志钩子

- [x] 每帧 TX/RX 回调到 Writer Output（已有则补齐字段）。  

---

### 3.5 设备连接与握手

#### 3.5.1 启用 `CMD_GET_DEVICE_INFO`（或等价）

- [x] 在握手流程中实际发送。  
- [x] 解析芯片 ID /固件版本 / 状态字节。  

#### 3.5.2 UI 展示

- [x] Flash 面板或状态栏显示：`Chip: HK64S810x  Ver: x.y`。  
- [x] 未握手禁止 MTP（可配置强制）。  

#### 3.5.3 测试

- [x] fake 设备返回 info 帧。  
- [x] 真机手测清单写入 `docs/hardware-smoke.md`。  

---

### 3.6 复位流程

#### 3.6.1 命令矩阵

- [x] 软件复位命令路径。  
- [x] 硬件/电源复位（现有 `TARGET_POWER_RESET`）时机：烧录前、烧录后、菜单 Reset。  

#### 3.6.2 序列模板

- [x] Download 成功路径：`[可选前置复位] → 擦写 → 校验 → 后置复位`。  
- [x] 每步写入日志。  

#### 3.6.3 Debug 复位与 Writer 复位

- [x] 菜单两项语义区分或合并说明，避免重复混乱。  

---

### 3.7 OPTION 字

#### 3.7.1 读

- [x] 读入 UI 位表/字段。  
- [x] 原始 hex 可查看。  

#### 3.7.2 编辑

- [x] 位编辑校验：只读位不可改。  
- [x] 脏标记：未写回前提示。  

#### 3.7.3 写 + 回读验证

- [x] 写后自动 readback。  
- [x] 不一致：指出字段/字节偏移/期望/实际。  

#### 3.7.4 与 MTP 联动

- [x] `programOptionAfterMtp`：整链 renderer → preload → IPC → 服务（文档曾列剩余节点）。  
- [x] 默认安全：失败不静默。  

---

### 3.8 MTP / CODE 写入

#### 3.8.1 分块（保持）

- [x] 块大小策略文档化（如 256）。  
- [x] 失败中断：已写地址范围日志。  

#### 3.8.2 进度 UI

- [x] 百分比或 `written/total`。  
- [x] 进度条组件在 Flash 面板。  
- [ ] 可选：取消按钮（合作式取消）。  

#### 3.8.3 重试

- [x] 块级重试计数；超过则中止。  
- [x] 日志含重试次数。  

#### 3.8.4 前置条件

- [x] 无有效 BIN → Download 禁用 + reason。  
- [x] 构建过期（源比 BIN 新）→ 警告或阻止（可配置）。  

---

### 3.9 校验流程

#### 3.9.1 离线校验（巩固）

- [ ] 保持 `CMD_OFFLINE_VERIFY` 路径。  
- [ ] 失败展示地址/期望/实际。  

#### 3.9.2 MTP 在线校验

- [ ] 写后读回抽样或全量（按性能选）。  
- [ ] UI 同离线错误格式。  

#### 3.9.3 CRC 摘要（可选）

- [ ] 镜像 CRC 与设备 CRC 对比。  

---

### 3.10 Writer Output 日志

#### 3.10.1 字段规范

- [x] 时间戳、方向 TX/RX、命令名、状态码、耗时 ms。  
- [x] 可读错误字符串（映射表）。  

#### 3.10.2 会话汇总

- [x] 每次 Download/OPTION/Reset 结束一行：`Result=OK|FAIL elapsed=xxms`。  

#### 3.10.3 交互

- [x] 清空日志。  
- [x] 复制全部。  
- [x] 长日志截断策略（防止 UI 卡顿）。  

---

### 3.11 Flash / Writer UI 与快捷键衔接

- [x] 菜单名评估：`Writer` → `Flash`（或双语「烧录(Flash)」）降低 Keil 用户成本。  
- [x] F8 Download；Ctrl+F8 Reset；Alt+F8 OPTION（已有键位则验证编辑器焦点下可用）。  
- [ ] tooltip 显示快捷键。  

---

### 3.12 主线二测试矩阵

- [ ] `flash-protocol.test.ts`  
- [ ] `flash-service.test.ts`  
- [ ] `flash-program-service.test.ts`  
- [ ] `serial-flash-transport.test.ts`  
- [ ] fake 串流：握手、分块失败、校验失败、OPTION mismatch  
- [x] 硬件冒烟文档：`docs/hardware-smoke.md`  

---

## 4. 主线三：调试与仿真（图外必备）

### 4.0 目标

源码行打断点 → Ctrl+F5 进调试 → F5 跑 → F9/F10/F11 → 停在源码行 → 寄存器/内存窗有数。

### 4.1 断点 UX

- [ ] Monaco gutter 点击切换断点（红点）。  
- [ ] F9 对**当前行**切换（非纯地址输入框）。  
- [ ] Ctrl+Shift+F9 清除全部。  
- [ ] Ctrl+F9 启用/禁用（可选）。  
- [x] Ctrl+B 断点列表对话框（可选）。  
- [ ] 断点与 sourcemap 地址解析失败时提示。  

### 4.2 执行控制

- [ ] Ctrl+F5 进入/退出调试（与 Run 的 F5 语义分离）。  
- [ ] F5 Run；Shift+F5 或工具栏 Stop。  
- [ ] F11 Step Into；**F10 Step Over**（补齐）；Ctrl+F11 Step Out（可选）。  
- [ ] Ctrl+F10 Run to Cursor（行为可靠）。  
- [ ] 0x89 停点：PC → 源码揭示。  

### 4.3 调试视觉

- [ ] 当前执行行黄色高亮。  
- [ ] 断点行红点。  
- [ ] 状态栏 Debugger 槽：Running / Halted / Idle。  

### 4.4 调试窗口内容

- [ ] Registers：真实 SFR/CPU 快照刷新。  
- [ ] Memory：可编辑地址与长度；刷新。  
- [ ] Variables/Watch：子集变量（可先只读全局）。  
- [ ] Code/Disassembly：当前 PC 附近 ASM。  
- [ ] MTP CODE / SRAM / Writer 测试窗行为按协议补齐。  

### 4.5 软件仿真

- [ ] 指令驱动执行（非固定假快照）。  
- [ ] 无硬件时可完整 Run/Step（子集指令）。  
- [ ] 与硬件路径 UI 状态机共用。  

### 4.6 测试

- [ ] `hardware-debug-service.test.ts`  
- [ ] `software-simulator.test.ts`  
- [ ] `debug-run-to-cursor-workflow.test.ts`  
- [ ] gutter 相关 UI/reducer 测试  

---

## 5. 主线四：界面与快捷键（靠近 Keil 手感）

### 5.1 全局快捷键焦点策略（高优先级）

#### 5.1.1 问题

当前编辑器内几乎只放行 `Ctrl+S`，导致 F7/F8/F5/F9 在写代码时经常无效。

#### 5.1.2 改造

- [ ] 分类键表：  
  - **始终全局**：F5–F12、F7、F8、F9、Ctrl+F5、Alt+F7、F4…  
  - **编辑器优先**：Ctrl+F/H/Z/C/V/X、Ctrl+G…  
  - **仅非编辑态**：部分 View Alt+数字  
- [ ] 修改 `App.tsx` `handleWindowKeyDown` / `isEditableKeyboardTarget` 逻辑。  
- [ ] 单测或手动清单：焦点在 Monaco 时 F7/F8/F9 触发。  

### 5.2 Keil 键位对齐表（逐项勾选）

| 操作 | Keil | 本 IDE | 任务 |
|------|------|--------|------|
| Build | F7 | 有 | [ ] 焦点策略验收 |
| Translate | Ctrl+F7 | 有 | [ ] 真单文件后验收 |
| Options | Alt+F7 | 有 | [ ] |
| Download | F8 | 有 | [ ] |
| Debug Session | Ctrl+F5 | 有 | [ ] 与工具栏文案统一 |
| Run | F5 | 有 | [ ] 工具栏勿标成 Debug=F5 |
| Step Into | F11 | 有 | [ ] |
| Step Over | F10 | 缺 | [ ] 增加 |
| Step Out | Ctrl+F11 | 缺 | [ ] 可选 |
| Run to Cursor | Ctrl+F10 | 有 | [ ] |
| Toggle BP | F9 | 有 | [ ] gutter |
| Clear BPs | Ctrl+Shift+F9 | 有 | [ ] |
| Next Error | F4 | 缺 | [ ] 增加 |
| Prev Error | Shift+F4 | 缺 | [ ] 增加 |
| Go to Line | Ctrl+G | 缺 | [ ] Monaco 命令或自做 |
| Bookmark | Ctrl+F2/F2 | 缺 | [ ] 可选 |
| Goto Def | F12 | 缺 | [ ] 依赖语言服务 |
| Next Pane | F6 | 缺 | [ ] 可选 |
| Find next | F3 | 部分 | [ ] 确认 Monaco |

### 5.3 快捷键设置页

- [ ] 界面配置 → 快捷键：改动能覆盖 `menuShortcuts`。  
- [ ] 冲突检测与提示（双绑定警告）。  
- [ ] 恢复默认按钮。  

### 5.4 工具栏

- [ ] 每个图标 `title`/`tooltip`：名称 + 快捷键。  
- [ ] **隐藏** `not wired` / `not implemented` 入口（分屏等）。  
- [ ] Rebuild 与 Build 文案/行为一致。  
- [ ] 符号下拉：真实函数列表，点击跳转。  
- [ ] Target 下拉：切换 MCU 并保存工程。  

### 5.5 菜单与命名

- [ ] 评估 Writer→Flash。  
- [ ] 去掉「已在菜单中提供」空对话框；改为真实动作或删除项。  
- [ ] Help Check Updates：诚实本地通道文案（已有则可保留）。  

### 5.6 布局与视觉密度

- [ ] 底栏标签命名贴近 Keil（Build Output 等）。  
- [ ] 调试窗打开时默认布局（可记住尺寸）。  
- [ ] 主题：保持工程工具风（参考已有 ui-theme 文档，不赶时尚）。  

### 5.7 状态栏

- [ ] Debugger / Target / COM / Cursor / 插入模式。  
- [ ] COM 异常着色。  
- [ ] 构建中显示 Building…  

---

## 6. 主线五：工程与工作区

### 6.1 工程树

- [ ] 右键：新建文件、添加已有、删除、重命名、设为主文件、属性（多数已有则回归锁测）。  
- [ ] 拖拽添加文件（可选）。  
- [ ] 显示/隐藏 include 的 `.h`（已有则验收）。  
- [ ] 主文件角标可视化。  

### 6.2 工程页签

- [ ] **Project**：树。  
- [ ] **Functions**：大纲跳转（与符号下拉共用提取器）。  
- [ ] **Templates**：插入模板片段真能用。  
- [ ] **Books**：手册/头文件可开。  

### 6.3 最近工程 MRU

- [ ] File/Project 菜单最近列表（最多 10）。  
- [ ] 存 userData。  

### 6.4 Target Options

- [ ] Device / Target / Output / Listing / C / Linker / Debug / Flash 每页：  
  - [ ] 有用字段接线  
  - [ ] 无用字段隐藏或灰显说明  
- [ ] Save 后写回 `.hkproj` 并触发必要重建提示。  

### 6.5 示例工程

- [ ] Blink（无控制流 / 有循环）两档。  
- [ ] 一键 Open Example。  

---

## 7. 主线六：语言服务（体验增强，不阻塞烧录）

### 7.1 语法高亮

- [ ] HK C：关键字、SFR、注释、数字。  
- [ ] HK ASM：助记符、标签、伪指令。  

### 7.2 补全

- [ ] SFR / 位 / 指令 / 片段 / 工程符号 / include 路径。  

### 7.3 Hover

- [ ] 自 `register_set.json` / `instruction_set.json`。  

### 7.4 定义跳转

- [ ] F12 函数/全局（子集）。  

### 7.5 测试

- [ ] `hk-language-service.test.ts` 扩展。  

---

## 8. 主线七：回归、打包与发布

### 8.1 每日门禁

- [ ] `npm run check:encoding`  
- [ ] `npm run test`  
- [ ] `npm run typecheck`  
- [ ] `npm run build`  

### 8.2 CLI 回归

- [ ] build JSON（含 sizes、diagnostics、sourcemap）  
- [ ] flash dry-run  
- [ ] debug 相关命令（若有）  

### 8.3 UI 冒烟

- [ ] Keil 壳层截图/runtime smoke（修复缺失的 `.codex-run` 脚本若需要）  
- [ ] Flash / Debug / Source Map / Kun 面板可见性  

### 8.4 安装包

- [ ] Setup 体积继续守住 **< 100MB**（Kun stage v9 策略）。  
- [ ] 无嵌套 Electron、无 Claude 平台大二进制。  
- [ ] 版本 bump `0.1.0` / `0.1.1`。  
- [ ] 安装路径验证（文档约定路径）。  

### 8.5 硬件冒烟清单

- [ ] 握手 → 下载 → 校验 → OPTION → 调试步进 全流程签字。  

---

## 9. 里程碑切分与依赖图

### 9.1 里程碑 A — 可写简单工程（预计最大价值）

依赖：无硬件亦可。  

包含小块：`2.1.4–2.1.8`（控制流优先）、`2.2`、`2.9`、`2.10.1`、`5.1`、`5.2` 中 F7/F4。  

完成定义：带 while 的 Blink 源在 IDE 内 F7 通过，错误可 F4 跳转，Program Size 为真。

### 9.2 里程碑 B — 可稳烧

依赖：A 的 BIN 可用。  

包含：`3.3–3.10` 核心、`3.5` 握手。  

完成定义：真机 F8 成功且有进度与校验信息。

### 9.3 里程碑 C — 可调

依赖：B。  

包含：主线三全部必做项。  

完成定义：源码行断点 → 停住 → 寄存器窗有值。

### 9.4 里程碑 D — 像 Keil

包含：主线四剩余、主线五打磨、主线六基础补全。  

完成定义：Keil 用户不看手册能完成编辑-编译-下载-调试主路径。

### 9.5 里程碑 E — 0.1.x 发布

包含：主线七。  

完成定义：门禁绿、Setup&lt;100MB、硬件清单签字。

### 9.6 IR（2.4）插入点

- 若 2.1.6–2.1.7 在直出 ASM 上已难维护，则在里程碑 A 中段插入 2.4。  
- 否则放在 A 与 C 之间作为加固。

---

## 10. 任务检查总表（执行看板）

### 10.1 主线一

- [ ] 2.1 C 子集（含文档、lexer、变量、函数、if、while/for、return、数组、指针阶段、位/SFR、fail-closed）  
- [ ] 2.2 诊断行列 + Monaco + Output  
- [ ] 2.3 语义 + include + defines 诚实化  
- [ ] 2.4 IR（按插入点）  
- [ ] 2.5 ASM 生成与映射  
- [ ] 2.6 汇编器完善  
- [ ] 2.7 产物与多文件策略  
- [ ] 2.8 容量检查  
- [ ] 2.9 真 Program Size + transcript  
- [ ] 2.10 UI 命令纠正 + Source Map + Options 诚实  
- [ ] 2.11 测试矩阵  

### 10.2 主线二

- [ ] 3.1 串口巩固  
- [ ] 3.2 COM 刷新/热插拔  
- [ ] 3.3 配置真生效 + 真连接测试  
- [ ] 3.4 协议可靠性与文档  
- [ ] 3.5 握手识别  
- [ ] 3.6 复位序列  
- [ ] 3.7 OPTION 回读  
- [ ] 3.8 MTP 进度  
- [ ] 3.9 校验地址级错误  
- [ ] 3.10 日志耗时汇总  
- [ ] 3.11 Flash 命名与快捷键  
- [ ] 3.12 测试矩阵  

### 10.3 主线三～七

- [ ] 4.x 调试  
- [ ] 5.x 界面快捷键  
- [ ] 6.x 工程  
- [ ] 7.x 语言服务  
- [ ] 8.x 回归发布  

---

## 11. 单块任务卡片模板（复制用）

```markdown
### 任务 ID：M?-<章节>-<序号>
- 标题：
- 状态：[ ]
- 依赖：
- 涉及文件：
- 步骤：
  1.
  2.
- 单测/验收：
- 风险/备注：
```

---

## 12. 参考资料

- 本仓库：`docs/keil-mdk-aligned-development-tasks.md`  
- 本仓库：`docs/superpowers/plans/2026-07-08-keil-mdk-full-alignment.md`  
- Keil μVision Shortcut Keys：https://www.keil.com/support/man/docs/uv4/uv4_dg_shortkeys.asp  
- 本机对照：`C:\Keil_v5`（UV4 + ARM MDK 5.38）  
- 差距画布：`canvases/keil-gap-roadmap.canvas.tsx`（Cursor）  

---

## 13. 修订记录

| 日期 | 说明 |
|------|------|
| 2026-07-15 | 初版：合并编译/烧录截图清单、Keil 功能界面快捷键差距、仓库现状盘点，细化到可勾选小块 |
