# 变更日志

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
