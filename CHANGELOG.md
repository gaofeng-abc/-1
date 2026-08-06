# 变更日志

## 0.0.55 - 2026-08-06

- 修复 Kun 发布运行时缺失 Tailwind/PostCSS 构建配置的问题。此前 CSS 中保留了未处理的 `@tailwind` 指令，导致页面使用的布局和按钮工具类没有生成，界面退化为浏览器默认控件。
- 将 Kun 的 Tailwind 与 PostCSS 配置纳入版本源码，并在运行时打包前校验 CSS 已展开且包含关键工具类；构建不完整时会直接失败，禁止生成错误安装包。
- 将解压后的 Kun runtime 按 IDE 版本隔离，例如 `kun-runtime/0.0.55/`，避免同时运行旧版和新版时互相覆盖资源。

## 0.0.54 - 2026-08-06

- 修复 Kun 窗口在部分 Electron `file://` 环境中可能丢失主样式表的问题；现在保留原始 CSS 链接的同时，从打包运行时目录读取并原生注入同一份样式。
- Kun 的对话、依赖和工程文件不变；该修复仅涉及窗口渲染。

## 0.0.53 - 2026-08-05

- 修复工具中的 MTP 读回校验选项点击“确定”后未保存到 `.hkproj` 的问题。
- 新建项目默认关闭 MTP 读回校验；只有项目明确开启时才执行严格读回比较，兼容 0.0.47 之前的烧录流程。
- 严格校验模式使用 128 字节读回分块，降低旧版烧录器对 256 字节 `CMD_MTP_READ` 的兼容风险。
- 保留独立的安装包、便携版、blockmap、source.zip 和 source.tar.gz 发布附件。

## 0.0.52 - 2026-08-05

- 修复旧版 IDE 覆盖新版 `hk64s8x.h` 的问题：默认 SDK 头文件改为按 IDE 版本隔离保存。
- 读取到旧版生成头文件时自动使用当前版本；读取到更高版本时绝不降级覆盖。
- 识别并忽略历史版本写入的 `sdk/generated/hk64s8x.h` 配置，避免旧路径污染当前工程。
- 保留每个版本独立的安装包、便携版、源码 ZIP、源码 TAR.GZ 和校验文件。

## 0.0.51 - 2026-08-05

- 补充公共 `hk64s8x.h` 的 SDK 版本宏、固定宽度类型、布尔类型和常用位掩码。
- 增加 Timer 0 标志位、使能位、默认预分频和中断向量常量，减少直接填写魔数。
- 增加无状态 GPIO A/B 输出和写入辅助函数，以及 Timer 0 清标志和等待溢出辅助函数。
- 明确公共头文件不定义项目运行变量；跨 `.c` 文件共享变量应使用 `extern` 声明和单独的 `.c` 定义。
- 编辑器同步提供新增 SDK 宏和辅助函数补全。

## 0.0.50 - 2026-08-05

- 公共 `hk64s8x.h` 继续由“工具 - C 公共头文件”统一提供；新工程不再创建或要求复制公共头文件。
- 已配置但不可读的公共头文件现在以 `SDK_HEADER_INVALID` 阻止编译，避免多个 `.c` 文件静默使用不同 SDK。
- 公共 SDK 增加固定宽度类型别名、基础位掩码和 SDK 版本宏；示例工程移除旧的本地头文件副本。
- 检查更新结果增加受保护的 GitHub 发布页和 Windows 安装包打开入口，不执行伪自动更新。
- 编辑器补充 `enum` 关键字和命名结构体成员补全；串口自动探测异常会返回可读错误，不再让 CLI 进程崩溃。
- 手册、C 子集说明和功能验收矩阵同步更新；烧录和 ICE 仍明确标记为协议就绪，等待真实 HK64S103 板级验收。

## 0.0.49 - 2026-08-04

- 将 GitHub Actions 的 `npm ci` 改为最多三次的有限重试，避免临时 npm 网络失败阻断独立版本的 Windows 发布。
- 保持 `v0.0.48` 的源码标签不变；本版以新的不可变标签重新执行安装包、便携版和源码归档发布。

## 0.0.48 - 2026-08-04

- 固化公共 SDK 约定：每个 C 文件使用 `#include "hk64s8x.h"`，并由工具设置优先解析同一份外部 SDK，不再被工程内同名副本覆盖。
- Kun 预览改为在临时完整工程中验证，覆盖关联 C 文件、工程包含路径、目标容量限制和公共 SDK 头文件。
- 测试窗口结果明确显示“硬件执行”或“仅模拟”，避免本地模拟器结果被误认为真实板级结果。
- 安装包包含 MCU 描述文件，并新增保守的 C 生成汇编优化与严格警告诊断。
- 更新应用内书页手册与项目介绍，修复 PA0-PA4 参考工程中残留的 STM32 代码。
- 本版 Release 提供 Windows 安装包、安装包 blockmap、便携版 EXE，以及由不可变 `v0.0.48` 标签生成的源码 ZIP/TAR.GZ。

## 0.0.47 - 2026-08-04

- 新增“工具 - C 公共头文件”配置，可选择工程外部的 `.h` 文件路径。
- 每个 `.c` 文件仍需在代码中写 `#include "xxx.h"`，编译器会从配置的外部目录解析同一个头文件，不要求工程目录保存副本。
- 保留项目自身 `includePaths` 的模块头文件查找能力，并补充外部公共头文件的测试覆盖。
- 本版本同时生成本地 `release/0.0.47` 完整发布目录和 GitHub `v0.0.47` Release。

## 0.0.46 - 2026-08-04

- 用户手册改为书页式阅读布局，增加封面标题、章节编号、目录导航和响应式排版。
- 补充 `.c` 与 `.h` 的包含关系、头文件分层建议和当前 HK C 子集边界说明。
- 更新关于系统中的目标芯片列表，与当前 `HK64S103`、`HK64S8101`、`HK64S8102` 配置保持一致。
- 更新检查继续通过 GitHub Release 查询，并优先选择 Windows 安装版资产，同时显示发布时间、下载地址和发布说明。
- 保留 `v0.0.45` 原有 Release 和安装包，不覆盖历史版本。

## 0.0.45 - 2026-08-03

- Added HK64S103 as the default project target. Its 1K x 16-bit MTP, 64-byte SRAM, 128-byte SFR, and vector limits are sourced from the bundled HK64S10X SDK target; package and pin count are explicitly shown as pending confirmation.
- Added HK64S103 T0 polling, T0 interrupt, and four-digit seven-segment reference projects, plus a board-level hardware acceptance sheet. These samples compile successfully but are not represented as hardware-verified before board testing.
- Added explicit C diagnostics for unsupported pointer, function-pointer, structure-member-array, and 16-bit shift cases instead of silently compiling incomplete output.
- Programming cancellation now stops MTP/offline download immediately, closes the serial transport, and skips later verification or reset frames.

- 更新检查改为优先读取 GitHub Release：`gaofeng-abc/-1`，网络不可用时自动回退到本机 `release` 目录。
- 更新对话框显示检查进度、更新来源、当前版本、线上版本和发布页面地址。
- 编译错误保留 Keil 风格的问题列表，可点击跳转到源文件对应行，`F4` 和 `Shift+F4` 可切换错误位置。
- 硬件调试使用真实 ICE 单步和临时硬件断点完成单步跳过，并同步 PC、SFR 与 SRAM 状态。
- C 前端覆盖逗号声明、`uint8_t`、移位、取模、常见表达式和 `void HK_ISR(void) interrupt 1` 中断入口。
- Kun 代码生成规则固定为中文参数问答：先选择芯片，HK64S103 后仅询问当前外设必需的参数，并要求每项提供自定义输入。
- 新增 GitHub Actions 发布流程：推送匹配 `package.json` 的 `v0.0.x` 标签后自动测试、打包并创建 Release。

## 发布产物

- `HK64S8x_C_IDE Setup 0.0.45.exe`：Windows 安装包。
- `HK64S8x_C_IDE 0.0.45.exe`：Windows 便携版。
