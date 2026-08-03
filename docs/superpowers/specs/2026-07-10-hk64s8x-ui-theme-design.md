# HK64S8x_C_IDE 主界面 UI 主题与实心图标设计

## 目标

将当前主界面优化为“Keil MDK 工具型 + 天空蓝增强”的默认亮色主题。界面应保持嵌入式 IDE 的密集、可扫描、可重复操作特征，不做营销化、卡片化或大面积装饰化设计。

本轮实施范围包括整体风格、控件样式、快捷工具栏图标、主菜单子菜单弹窗、通用弹窗和状态色。快捷工具栏图标与子菜单弹窗图标必须共用同一套实心图标映射。

## 视觉方向

采用已确认的 A 方案：保留 Keil MDK 风格的信息密度和布局结构，增强视觉清晰度。

- 主菜单保留顶部横向菜单栏，交互行为不改变。
- 快捷工具栏保留两行结构，按钮更清晰，分组边界更稳定。
- 左侧项目管理器、编辑区、底部输出区维持现有工作台布局。
- 窗口和弹窗使用轻量边框、明确标题栏、稳定阴影和紧凑内容间距。

## 色彩系统

默认主题为亮色主题。

- 主色：天空蓝 `#1E9BE8`，用于工具栏实心图标、主要选中态、焦点边框、强调文本。
- 浅蓝面板：`#DFF1FF` / `#E9F6FF`，用于菜单 hover、选中行、工具栏按钮 hover、弹窗标题背景。
- 成功/运行色：绿色 `#25A866`，用于 Build/Run/成功状态图标与状态文本。
- 错误/停止色：红色 `#E54B4B`，用于 Stop/错误/危险动作。
- 默认背景：`#F8FCFF`，用于应用外层和浅色工作区背景。
- 面板背景：白色 `#FFFFFF`，用于编辑区、树、输出、弹窗内容。
- 主文本：深蓝灰 `#18324A`。
- 次级文本：蓝灰 `#5D7488`。
- 边框：浅蓝灰 `#B8D9EF`、强边框 `#7DBCE8`。

## 实心图标系统

新增一套 IDE 专用实心图标组件或映射，不依赖当前菜单中的字母占位。

图标规则：

- 工具栏和子菜单弹窗使用同一图标源。
- 图标默认尺寸：工具栏 18px，子菜单 16px。
- 图标容器尺寸：工具栏按钮 32px 左右，子菜单图标列 28px 左右。
- 普通命令图标使用天空蓝。
- Build/Run/成功类图标使用绿色。
- Stop/错误/删除/危险类图标使用红色。
- 禁用状态图标使用低饱和蓝灰，不使用透明到难以识别的状态。

需要覆盖的命令至少包括：

- File：New、Open、Close、Save、Save As、Save All、Exit。
- Editor：Undo、Redo、Cut、Copy、Paste、Find、Replace、Find in Files、Interface Configuration。
- View：Status Bar、File Toolbar、Build Toolbar、Project Window、Output Window、Registers、Memory、Variables、Code Window。
- Project：New Project、Open Project、Close Project、Options for Target、Build、Rebuild。
- Writer：Download、Reset、Option Bytes、Offline Download、Configure Writer Tool。
- Debug：Start/Stop Debug、Reset、Run、Stop、Step、Run to Cursor、Toggle Breakpoint、Clear Breakpoints。
- Tools：AI Programming、AI Settings、Test Mode。
- Help：Manual、Check Updates、About。

## 菜单弹窗

主菜单点击后的子菜单弹窗保持靠近点击位置，不占用项目管理器区域。

子菜单行结构固定为：

1. 实心图标
2. 菜单名称
3. 快捷键

样式要求：

- 弹窗不显示重复标题栏。
- 背景白色，边框使用强浅蓝 `#7DBCE8`。
- hover/active 行使用浅蓝 `#E9F6FF`。
- 快捷键列右对齐，颜色为次级文本。
- 禁用项降低对比度，但仍保留图标占位，避免行宽跳动。
- 分隔线使用浅蓝灰，不使用深灰粗线。

## 快捷工具栏

两行快捷工具栏继续保留。

样式要求：

- 按钮尺寸稳定，不随 hover 或图标变化跳动。
- 图标为实心图标，默认天空蓝。
- Build/Run 类为绿色，Stop/错误类为红色。
- 分组分隔线更轻，使用浅蓝灰。
- hover 状态为浅蓝背景和天空蓝边框。
- active/pressed 状态使用略深浅蓝背景。
- disabled 状态使用蓝灰图标和浅灰蓝背景。

## 控件样式

输入框、下拉框、复选框、按钮在工作台内保持一致。

- 默认按钮：浅蓝背景、天空蓝边框、深蓝文本。
- 主按钮：天空蓝背景、白色文本。
- 危险按钮：浅红背景、红色文本和红色边框。
- 输入框/下拉框：白色背景、浅蓝边框、5px 圆角。
- 焦点态：天空蓝边框和轻微外发光。
- 复选框/开关：选中态使用天空蓝或绿色，按语义区分。

## 弹窗

所有二级界面弹窗使用统一弹窗框架，包括选项设置、选项字、配置类、关于、更新、AI 设置等。

样式要求：

- 标题栏浅蓝背景，标题深蓝灰。
- 右上角关闭按钮使用实心关闭图标或清晰的关闭控件。
- 内容区白色，表单控件一致。
- 底部按钮区浅背景，主操作按钮用天空蓝，取消/关闭按钮用默认按钮。
- 大型工具弹窗可使用较大宽高，但必须保持视口内可滚动。

## 验证标准

实施完成后需要验证：

- `npm run check:encoding`
- `npm test`
- `npm run build`
- `npm run smoke:runtime`
- 打包安装器
- 安装后启动应用并截图检查

视觉验收重点：

- 主界面默认亮色主题清晰。
- 天空蓝是主导强调色，但界面不是单一蓝色铺满。
- 红绿状态色只用于语义动作和状态反馈。
- 快捷工具栏和子菜单使用同一套实心图标。
- 菜单弹窗仍靠近点击位置，不进入项目管理器区域。
- 弹窗、菜单、控件风格一致。
