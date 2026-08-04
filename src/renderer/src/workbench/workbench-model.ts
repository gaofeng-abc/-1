import { hkMcuProfiles, type ProjectSourceFile } from '../../../shared/project-schema';
import { createEditorTabId } from './editor-file-identity';
import type {
  BuildArtifactInfo,
  BuildSourceMapInfo,
  CommandId,
  EditorFileState,
  InterfaceLanguage,
  TargetOptionsTabId
} from './workbench-state';

export interface WorkbenchSection {
  id: string;
  label: string;
  shortcut?: string;
}

export interface ToolbarCommand {
  id: CommandId;
  label: string;
  shortcut?: string;
}

export interface KeilToolbarItem {
  id: string;
  label: string;
  icon: string;
  shortcut?: string;
  commandId?: CommandId;
  kind?: 'button' | 'select';
}

export interface KeilToolbarGroup {
  id: string;
  items: KeilToolbarItem[];
}

export interface KeilToolbarRow {
  id: string;
  groups: KeilToolbarGroup[];
}

export interface MainMenuPopupItem {
  id: string;
  label: string;
  icon: string;
  shortcut?: string;
  commandId?: CommandId;
  panelId?: string;
  sectionId?: string;
  dockWindowId?: string;
  checkable?: boolean;
  disabled?: boolean;
}

export interface MainMenuPopup {
  id: MainMenuId;
  title: string;
  items: MainMenuPopupItem[];
}

export interface ToolbarCommandState {
  enabled: boolean;
  reason?: string;
  busy?: boolean;
}

export interface StatusBarItem {
  id: string;
  label: string;
  value: string;
}

export interface BottomPanelTab {
  id: string;
  label: string;
}

export interface ProjectWorkspaceTab {
  id: string;
  label: string;
}

export interface ProjectTreeFile extends ProjectSourceFile {
  id: string;
  label: string;
  tabId: string;
  includedHeaders?: ProjectTreeFile[];
}

export interface ProjectTreeGroup {
  id: string;
  label: string;
  files: ProjectTreeFile[];
}

export interface ProjectTreeOptions {
  includePaths?: string[];
  folders?: string[];
  sourceContents?: Record<string, string>;
  showIncludedHeaders?: Record<string, boolean>;
}

export interface ProjectBookEntry {
  id: string;
  label: string;
  kind: 'manual' | 'header';
  path?: string;
}

export interface ProjectFunctionEntry {
  id: string;
  tabId: string;
  label: string;
  path: string;
  line: number;
  kind: 'function' | 'label';
}

export interface ProjectTemplateEntry {
  id: string;
  label: string;
  description: string;
  language: 'c' | 'asm';
}

export interface ProjectExampleEntry {
  id: string;
  label: string;
  description: string;
  projectFile: string;
}

export interface TargetOption {
  mcu: string;
  label: string;
}

export interface TargetOptionTab {
  id: TargetOptionsTabId;
  label: string;
}

export interface EditorSymbol {
  id: string;
  label: string;
  line: number;
  kind: 'function' | 'label';
}

export interface SourceMapListingRow {
  id: string;
  address: string;
  machineCode: string;
  cLocation: string;
  asmLocation: string;
  sourceText: string;
  asmText: string;
  diagnosticRefs: string;
  symbolRefs: string;
  kind: 'c-mapped' | 'asm-only';
}

export interface SourceMapSummary {
  totalRows: number;
  cMappedRows: number;
  asmOnlyRows: number;
  machineBytes: number;
}

export interface ToolbarStateInput {
  projectPath: string;
  buildStatus?: string;
  buildArtifacts: BuildArtifactInfo[];
  buildSourceMap?: BuildSourceMapInfo[];
  debugStatus: string;
  debugSessionActive?: boolean;
  kunStatus?: string;
  editorFiles?: Record<string, EditorFileState>;
  flashPorts?: Array<{ path: string }>;
  flashPortsReady?: boolean;
  flashDeviceInfo?: unknown;
  project?: {
    flash?: {
      comPort?: string;
      baudRate?: number;
      stopBits?: 1 | 2;
      parity?: 'none' | 'odd' | 'even';
      portMode?: 'auto' | 'manual';
      requireHandshake?: boolean;
    };
    debug?: {
      simulator?: 'software' | 'hardware' | string;
    };
  };
}

const mainMenuIds = ['File', 'Editor', 'View', 'Project', 'Flash', 'Debug', 'Tools', 'Help'] as const;
export type MainMenuId = (typeof mainMenuIds)[number];

export function normalizeShortcutText(shortcut: string): string {
  const parts = shortcut
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);
  const key = parts.at(-1)?.toUpperCase() ?? '';
  const modifiers = new Set(parts.slice(0, -1).map((part) => part.toLowerCase()));
  const normalized: string[] = [];

  if (modifiers.has('ctrl') || modifiers.has('control')) normalized.push('Ctrl');
  if (modifiers.has('alt')) normalized.push('Alt');
  if (modifiers.has('shift')) normalized.push('Shift');
  if (key) normalized.push(key.length === 1 ? key : key[0] + key.slice(1).toLowerCase());

  return normalized.join('+');
}

export function findMainMenuShortcutItem(
  shortcut: string,
  shortcutOverrides: Record<string, string> = {},
  language: InterfaceLanguage = 'zh-CN'
): MainMenuPopupItem | null {
  const target = normalizeShortcutText(shortcut);
  if (!target) return null;

  for (const menuId of mainMenuIds) {
    const item = getMainMenuPopup(menuId, shortcutOverrides, language).items.find(
      (candidate) => normalizeShortcutText(candidate.shortcut ?? '') === target
    );
    if (item) return item;
  }

  return null;
}

export interface MainMenuShortcutConflict {
  shortcut: string;
  items: Array<{
    menu: MainMenuId;
    id: string;
    label: string;
  }>;
}

export function getMainMenuShortcutConflicts(
  shortcutOverrides: Record<string, string> = {},
  language: InterfaceLanguage = 'zh-CN'
): MainMenuShortcutConflict[] {
  const grouped = new Map<string, MainMenuShortcutConflict['items']>();

  for (const menu of mainMenuIds) {
    for (const item of getMainMenuPopup(menu, shortcutOverrides, language).items) {
      const normalized = normalizeShortcutText(item.shortcut ?? '');
      if (!normalized) continue;
      const items = grouped.get(normalized) ?? [];
      items.push({ menu, id: item.id, label: item.label });
      grouped.set(normalized, items);
    }
  }

  return [...grouped.entries()]
    .filter(([, items]) => items.length > 1)
    .map(([shortcut, items]) => ({ shortcut, items }));
}

const zhMainMenuLabels: Record<MainMenuId, string> = {
  File: '\u6587\u4ef6',
  Editor: '\u7f16\u8f91',
  View: '\u89c6\u56fe',
  Project: '\u9879\u76ee',
  Flash: '\u70e7\u5f55',
  Debug: '\u8c03\u8bd5',
  Tools: '\u5de5\u5177',
  Help: '\u5e2e\u52a9'
};

const zhMenuItemLabels: Record<string, string> = {
  'file-new': '\u65b0\u5efa',
  'file-open': '\u6253\u5f00',
  'file-close': '\u5173\u95ed',
  'file-save': '\u4fdd\u5b58',
  'file-save-as': '\u53e6\u5b58\u4e3a',
  'file-save-all': '\u4fdd\u5b58\u6240\u6709',
  'file-exit': '\u9000\u51fa',
  'editor-undo': '\u64a4\u9500',
  'editor-redo': '\u91cd\u505a',
  'editor-cut': '\u526a\u5207',
  'editor-copy': '\u590d\u5236',
  'editor-paste': '\u7c98\u8d34',
  'editor-find': '\u67e5\u627e',
  'editor-replace': '\u66ff\u6362',
  'editor-find-next': '\u67e5\u627e\u4e0b\u4e00\u4e2a',
  'editor-find-previous': '\u67e5\u627e\u4e0a\u4e00\u4e2a',
  'editor-find-in-files': '\u4ece\u6587\u4ef6\u4e2d\u67e5\u627e',
  'editor-interface-settings': '\u754c\u9762\u914d\u7f6e',
  'view-status-bar': '\u72b6\u6001\u680f',
  'view-file-toolbar': '\u6587\u4ef6\u5de5\u5177',
  'view-build-toolbar': '\u7f16\u8bd1\u5de5\u5177',
  'view-project': '\u9879\u76ee\u7a97\u53e3',
  'view-output': '\u8f93\u51fa\u7a97\u53e3',
  'view-registers': '\u5bc4\u5b58\u5668\u7a97\u53e3',
  'view-memory': '\u5185\u5b58\u7a97\u53e3',
  'view-variables': '\u53d8\u91cf\u7a97\u53e3',
  'view-code': '\u4ee3\u7801\u7a97\u53e3',
  'project-new-project': '\u65b0\u5efa\u9879\u76ee',
  'project-open-project': '\u6253\u5f00\u9879\u76ee',
  'project-close-project': '\u5173\u95ed\u9879\u76ee',
  'project-options': '\u9009\u9879\u8bbe\u7f6e',
  'project-build': '\u7f16\u8bd1',
  'project-rebuild': '\u7f16\u8bd1\u9879\u76ee',
  'writer-download': '\u4e0b\u8f7d',
  'writer-reset': '\u7535\u6e90\u590d\u4f4d',
  'writer-option': '\u9009\u9879\u5b57',
  'writer-offline-download': '\u79bb\u7ebf\u4e0b\u8f7d',
  'writer-tool-config': '\u914d\u7f6e\u70e7\u5f55\u5de5\u5177',
  'debug-toggle': '\u5f00\u59cb/\u9000\u51fa\u8c03\u8bd5',
  'debug-reset': '\u8f6f\u4ef6\u590d\u4f4d',
  'debug-run': '\u8fd0\u884c',
  'debug-stop': '\u505c\u6b62',
  'debug-step': '\u5355\u6b65\u6267\u884c',
  'debug-run-to-cursor': '\u8fd0\u884c\u5230\u5149\u6807',
  'debug-toggle-breakpoint': '\u63d2\u5165/\u53d6\u6d88\u65ad\u70b9',
  'debug-breakpoint-list': '\u65ad\u70b9\u5217\u8868',
  'debug-clear-breakpoints': '\u53d6\u6d88\u6240\u6709\u65ad\u70b9',
  'tools-shared-c-header': 'C \u516c\u5171\u5934\u6587\u4ef6',
  'tools-ai-window': 'AI \u7f16\u7a0b\u7a97\u53e3',
  'tools-ai-settings': 'AI \u7f16\u7a0b\u8bbe\u7f6e',
  'tools-test-mode': '\u6d4b\u8bd5\u6a21\u5f0f',
  'help-user-manual': '\u7528\u6237\u624b\u518c',
  'help-check-updates': '\u68c0\u67e5\u66f4\u65b0',
  'help-about': '\u5173\u4e8e\u7cfb\u7edf'
};

const zhToolbarLabels: Record<string, string> = {
  save: '\u4fdd\u5b58',
  'compile-current-file': '\u7f16\u8bd1\u5f53\u524d\u6587\u4ef6',
  'target-options': '\u9009\u9879\u8bbe\u7f6e',
  'build-project': '\u7f16\u8bd1\u9879\u76ee',
  'rebuild-project': '\u91cd\u65b0\u7f16\u8bd1',
  'flash-download': '\u4e0b\u8f7d',
  'writer-download': '\u4e0b\u8f7d',
  'start-debug': '\u8c03\u8bd5',
  'validate-data': '\u9a8c\u8bc1',
  'new-file': '\u65b0\u5efa',
  'open-file': '\u6253\u5f00',
  'save-all': '\u4fdd\u5b58\u6240\u6709',
  undo: '\u64a4\u9500',
  redo: '\u91cd\u505a',
  cut: '\u526a\u5207',
  copy: '\u590d\u5236',
  paste: '\u7c98\u8d34',
  find: '\u67e5\u627e',
  replace: '\u66ff\u6362',
  'toggle-status-bar': '\u72b6\u6001\u680f',
  'toggle-file-toolbar': '\u6587\u4ef6\u5de5\u5177',
  'toggle-build-toolbar': '\u7f16\u8bd1\u5de5\u5177',
  'toggle-project': '\u9879\u76ee\u7a97\u53e3',
  'toggle-output': '\u8f93\u51fa\u7a97\u53e3',
  'writer-option': '\u9009\u9879\u5b57',
  'run-debug': '\u8fd0\u884c',
  'stop-debug': '\u505c\u6b62',
  'step-debug': '\u5355\u6b65\u6267\u884c',
  'step-over-debug': '\u5355\u6b65\u8df3\u8fc7'
};

function normalizeMainMenuId(menu: string): MainMenuId {
  if (menu === 'Writer') return 'Flash';
  const direct = mainMenuIds.find((item) => item === menu);
  if (direct) return direct;
  return (
    mainMenuIds.find((item) => zhMainMenuLabels[item] === menu || `${zhMainMenuLabels[item]}\uff08${item}\uff09` === menu) ??
    'File'
  );
}

function localizeMainMenuId(menu: MainMenuId, language: InterfaceLanguage): string {
  return language === 'zh-CN' ? zhMainMenuLabels[menu] : menu;
}

function localizeMenuItem(item: MainMenuPopupItem, language: InterfaceLanguage): MainMenuPopupItem {
  return language === 'zh-CN' ? { ...item, label: zhMenuItemLabels[item.id] ?? item.label } : item;
}

function localizeToolbarItem<T extends { id: string; label: string }>(item: T, language: InterfaceLanguage): T {
  return language === 'zh-CN' ? { ...item, label: zhToolbarLabels[item.id] ?? item.label } : item;
}

export function getMainMenuItems(language: InterfaceLanguage = 'zh-CN'): string[] {
  return mainMenuIds.map((menu) => localizeMainMenuId(menu, language));
}

export function getMainMenuPopup(
  menu: string,
  shortcutOverrides: Record<string, string> = {},
  language: InterfaceLanguage = 'zh-CN'
): MainMenuPopup {
  const menuId = normalizeMainMenuId(menu);
  const itemsByMenu: Record<string, MainMenuPopupItem[]> = {
    File: [
      { id: 'file-new', label: 'New', icon: 'new-file', shortcut: 'Ctrl+N' },
      { id: 'file-open', label: 'Open', icon: 'open-file', shortcut: 'Ctrl+O' },
      { id: 'file-close', label: 'Close', icon: 'close-file', shortcut: 'Ctrl+F4' },
      { id: 'file-save', label: 'Save', icon: 'save', shortcut: 'Ctrl+S', commandId: 'save' },
      { id: 'file-save-as', label: 'Save As', icon: 'save-as', shortcut: 'Ctrl+Shift+S' },
      { id: 'file-save-all', label: 'Save All', icon: 'save-all', shortcut: 'Ctrl+Alt+S' },
      { id: 'file-exit', label: 'Exit', icon: 'exit', shortcut: 'Alt+F4' }
    ],
    Editor: [
      { id: 'editor-undo', label: 'Undo', icon: 'undo', shortcut: 'Ctrl+Z' },
      { id: 'editor-redo', label: 'Redo', icon: 'redo', shortcut: 'Ctrl+Y' },
      { id: 'editor-cut', label: 'Cut', icon: 'cut', shortcut: 'Ctrl+X' },
      { id: 'editor-copy', label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C' },
      { id: 'editor-paste', label: 'Paste', icon: 'paste', shortcut: 'Ctrl+V' },
      { id: 'editor-find', label: 'Find', icon: 'find', shortcut: 'Ctrl+F' },
      { id: 'editor-replace', label: 'Replace', icon: 'replace', shortcut: 'Ctrl+H' },
      { id: 'editor-find-next', label: 'Find Next', icon: 'find', shortcut: 'F3' },
      { id: 'editor-find-previous', label: 'Find Previous', icon: 'find', shortcut: 'Shift+F3' },
      { id: 'editor-find-in-files', label: 'Find in Files', icon: 'find-in-files', shortcut: 'Ctrl+Shift+F', panelId: 'find', dockWindowId: 'output' },
      { id: 'editor-interface-settings', label: 'Interface Configuration', icon: 'interface-settings', shortcut: 'Ctrl+Alt+E' }
    ],
    View: [
      { id: 'view-status-bar', label: 'Status Bar', icon: 'status-bar', shortcut: 'Alt+1', checkable: true },
      { id: 'view-file-toolbar', label: 'File Toolbar', icon: 'file-toolbar', shortcut: 'Alt+3', checkable: true },
      { id: 'view-build-toolbar', label: 'Build Toolbar', icon: 'build-toolbar', shortcut: 'Alt+4', checkable: true },
      { id: 'view-project', label: 'Project Workspace', icon: 'project', shortcut: 'Alt+0', dockWindowId: 'project', sectionId: 'explorer', checkable: true },
      { id: 'view-output', label: 'Build Output', icon: 'output', shortcut: 'Alt+2', dockWindowId: 'output', panelId: 'output', checkable: true },
      { id: 'view-registers', label: 'Registers Window', icon: 'registers', shortcut: 'Alt+5', dockWindowId: 'registers', checkable: true },
      { id: 'view-memory', label: 'Memory Window', icon: 'memory', shortcut: 'Alt+6', dockWindowId: 'memory', panelId: 'memory', checkable: true },
      { id: 'view-variables', label: 'Variables Window', icon: 'variables', shortcut: 'Alt+7', dockWindowId: 'variables', panelId: 'variables', checkable: true },
      { id: 'view-code', label: 'Code Window', icon: 'code-window', shortcut: 'Alt+8', dockWindowId: 'code', panelId: 'code', checkable: true }
    ],
    Project: [
      { id: 'project-new-project', label: 'New Project', icon: 'new-project', shortcut: 'Ctrl+Shift+N' },
      { id: 'project-open-project', label: 'Open Project', icon: 'open-project', shortcut: 'Ctrl+Shift+O' },
      { id: 'project-close-project', label: 'Close Project', icon: 'close-project', shortcut: 'Ctrl+Shift+W' },
      { id: 'project-options', label: 'Options for Target', icon: 'options', shortcut: 'Alt+F7', commandId: 'target-options' },
      { id: 'project-build', label: 'Compile Current File', icon: 'build', shortcut: 'Ctrl+F7', commandId: 'compile-current-file' },
      { id: 'project-rebuild', label: 'Build Project', icon: 'rebuild', shortcut: 'F7', commandId: 'build-project' }
    ],
    Flash: [
      { id: 'writer-download', label: 'Download', icon: 'download', shortcut: 'F8', commandId: 'flash-download' },
      { id: 'writer-reset', label: 'Power Reset', icon: 'reset', shortcut: 'Ctrl+F8' },
      { id: 'writer-option', label: 'Option Bytes', icon: 'option', shortcut: 'Alt+F8' },
      { id: 'writer-offline-download', label: 'Offline Download', icon: 'offline-download', shortcut: 'Ctrl+Alt+F8' },
      { id: 'writer-tool-config', label: 'Configure Flash Tool', icon: 'writer-config', shortcut: 'Ctrl+Shift+F8' }
    ],
    Debug: [
      { id: 'debug-toggle', label: 'Start/Exit Debug Session', icon: 'debug', shortcut: 'Ctrl+F5', commandId: 'start-debug' },
      { id: 'debug-reset', label: 'Soft Reset', icon: 'reset', shortcut: 'Ctrl+Shift+F5' },
      { id: 'debug-run', label: 'Run', icon: 'run', shortcut: 'F5' },
      { id: 'debug-stop', label: 'Stop', icon: 'stop', shortcut: 'Shift+F5' },
      { id: 'debug-step', label: 'Step', icon: 'step', shortcut: 'F11' },
      { id: 'debug-step-over', label: 'Step Over', icon: 'step-over', shortcut: 'F10' },
      { id: 'debug-run-to-cursor', label: 'Run to Cursor', icon: 'run-to-cursor', shortcut: 'Ctrl+F10' },
      { id: 'debug-toggle-breakpoint', label: 'Insert/Remove Breakpoint', icon: 'breakpoint', shortcut: 'F9' },
      { id: 'debug-breakpoint-list', label: 'Breakpoint List', icon: 'breakpoint', shortcut: 'Ctrl+B' },
      { id: 'debug-clear-breakpoints', label: 'Clear All Breakpoints', icon: 'clear-breakpoints', shortcut: 'Ctrl+Shift+F9' }
    ],
    Tools: [
      { id: 'tools-shared-c-header', label: 'C Shared Header', icon: 'settings', shortcut: 'Ctrl+Alt+I' },
      { id: 'tools-ai-window', label: 'AI Coding Window', icon: 'ai', shortcut: 'Ctrl+Alt+A', commandId: 'open-ai' },
      { id: 'tools-ai-settings', label: 'AI Coding Settings', icon: 'ai-settings', shortcut: 'Ctrl+Alt+K' },
      { id: 'tools-test-mode', label: 'Test Mode', icon: 'test-mode', shortcut: 'Ctrl+Alt+T' }
    ],
    Help: [
      { id: 'help-user-manual', label: 'User Manual', icon: 'manual', shortcut: 'F1' },
      { id: 'help-check-updates', label: 'Check Updates', icon: 'update', shortcut: 'Ctrl+Alt+U' },
      { id: 'help-about', label: 'About HK64S8x_C_IDE', icon: 'about', shortcut: 'Ctrl+Alt+H' }
    ]
  };

  return {
    id: menuId,
    title: localizeMainMenuId(menuId, language),
    items: (itemsByMenu[menuId] ?? [{ id: `${menuId.toLowerCase()}-placeholder`, label: menuId, icon: 'menu' }]).map(
      (item) => localizeMenuItem({
        ...item,
        shortcut: shortcutOverrides[item.id] ?? item.shortcut
      }, language)
    )
  };
}

export function getToolbarCommands(language: InterfaceLanguage = 'zh-CN'): ToolbarCommand[] {
  const commands: ToolbarCommand[] = [
    { id: 'save', label: 'Save', shortcut: 'Ctrl+S' },
    { id: 'compile-current-file', label: 'Compile Current File', shortcut: 'Ctrl+F7' },
    { id: 'build-project', label: 'Build Project', shortcut: 'F7' },
    { id: 'flash-download', label: 'Download', shortcut: 'F8' },
    { id: 'target-options', label: 'Options', shortcut: 'Alt+F7' },
    { id: 'start-debug', label: 'Debug', shortcut: 'Ctrl+F5' },
    { id: 'validate-data', label: 'Validate' },
    { id: 'open-ai', label: 'Kun AI' }
  ];
  return commands.map((item) => localizeToolbarItem(item, language));
}

export function getKeilToolbarRows(language: InterfaceLanguage = 'zh-CN'): KeilToolbarRow[] {
  const rows: KeilToolbarRow[] = [
    {
      id: 'file-editor-view',
      groups: [
        {
          id: 'file-tools',
          items: [
            { id: 'new-file', label: 'New', icon: 'new-file' },
            { id: 'open-file', label: 'Open', icon: 'open-file' },
            { id: 'save', label: 'Save', icon: 'save', commandId: 'save' },
            { id: 'save-all', label: 'Save All', icon: 'save-all' }
          ]
        },
        {
          id: 'editor-tools',
          items: [
            { id: 'undo', label: 'Undo', icon: 'undo' },
            { id: 'redo', label: 'Redo', icon: 'redo' },
            { id: 'cut', label: 'Cut', icon: 'cut' },
            { id: 'copy', label: 'Copy', icon: 'copy' },
            { id: 'paste', label: 'Paste', icon: 'paste' },
            { id: 'find', label: 'Find', icon: 'find' },
            { id: 'replace', label: 'Replace', icon: 'replace' }
          ]
        },
        {
          id: 'view-controls',
          items: [
            { id: 'toggle-status-bar', label: 'Status Bar', icon: 'status-bar' },
            { id: 'toggle-file-toolbar', label: 'File Toolbar', icon: 'file-toolbar' },
            { id: 'toggle-build-toolbar', label: 'Build Toolbar', icon: 'build-toolbar' },
            { id: 'toggle-project', label: 'Project Workspace', icon: 'project' },
            { id: 'toggle-output', label: 'Output Window', icon: 'output' },
            { id: 'symbol-select', label: 'HAL_Delay', icon: 'code-window', kind: 'select' }
          ]
        }
      ]
    },
    {
      id: 'project-writer-debug',
      groups: [
        {
          id: 'project-tools',
          items: [
            { id: 'compile-current-file', label: 'Compile Current File', icon: 'build', shortcut: 'Ctrl+F7', commandId: 'compile-current-file' },
            { id: 'build-project', label: 'Build Project', icon: 'rebuild', shortcut: 'F7', commandId: 'build-project' },
            { id: 'writer-download', label: 'Download', icon: 'download', shortcut: 'F8', commandId: 'flash-download' },
            { id: 'target-options', label: 'Target Options', icon: 'options', shortcut: 'Alt+F7', commandId: 'target-options' },
            { id: 'rebuild-project', label: 'Rebuild', icon: 'rebuild', shortcut: 'F7', commandId: 'build-project' }
          ]
        },
        {
          id: 'writer-tools',
          items: [
            { id: 'writer-option', label: 'OPTION', icon: 'option' }
          ]
        },
        {
          id: 'debug-tools',
          items: [
            { id: 'start-debug', label: 'Start Debug', icon: 'debug', shortcut: 'Ctrl+F5', commandId: 'start-debug' },
            { id: 'run-debug', label: 'Run', icon: 'run', shortcut: 'F5' },
            { id: 'stop-debug', label: 'Stop', icon: 'stop', shortcut: 'Shift+F5' },
            { id: 'step-debug', label: 'Step Execute', icon: 'step', shortcut: 'F11' },
            { id: 'step-over-debug', label: 'Step Over', icon: 'step-over', shortcut: 'F10' }
          ]
        },
        {
          id: 'ai-tools',
          items: [
            { id: 'open-ai', label: 'Kun AI', icon: 'ai', commandId: 'open-ai' }
          ]
        }
      ]
    }
  ];

  return rows.map((row) => ({
    ...row,
    groups: row.groups.map((group) => ({
      ...group,
      items: group.items.map((item) => localizeToolbarItem(item, language))
    }))
  }));
}

export function getPrimaryWorkbenchSections(language: InterfaceLanguage = 'zh-CN'): WorkbenchSection[] {
  const sections: WorkbenchSection[] = [
    { id: 'explorer', label: 'Project', shortcut: 'Ctrl+Shift+E' },
    { id: 'search', label: 'Search', shortcut: 'Ctrl+Shift+F' },
    { id: 'build', label: 'Build' },
    { id: 'flash', label: 'Flash' },
    { id: 'debug', label: 'Debug' },
    { id: 'test-mode', label: 'Test' },
    { id: 'ai', label: 'AI' },
    { id: 'settings', label: 'Settings' }
  ];

  if (language !== 'zh-CN') return sections;

  const labels: Record<string, string> = {
    explorer: '\u9879\u76ee',
    search: '\u641c\u7d22',
    build: '\u7f16\u8bd1',
    flash: '\u70e7\u5f55',
    debug: '\u8c03\u8bd5',
    'test-mode': '\u6d4b\u8bd5',
    settings: '\u8bbe\u7f6e'
  };
  return sections.map((section) => ({ ...section, label: labels[section.id] ?? section.label }));
}

export function getBottomPanelTabs(language: InterfaceLanguage = 'zh-CN'): BottomPanelTab[] {
  const tabs = [
    { id: 'output', label: 'Build Output' },
    { id: 'problems', label: 'Problems' },
    { id: 'find', label: 'Find' },
    { id: 'memory', label: 'Memory' },
    { id: 'variables', label: 'Variables' },
    { id: 'code', label: 'Code' }
  ];
  if (language !== 'zh-CN') return tabs;
  return [
    { id: 'output', label: '\u7f16\u8bd1\u8f93\u51fa' },
    { id: 'problems', label: '\u95ee\u9898' },
    { id: 'find', label: '\u67e5\u627e' },
    { id: 'memory', label: '\u5185\u5b58\u7a97\u53e3' },
    { id: 'variables', label: '\u53d8\u91cf\u7a97\u53e3' },
    { id: 'code', label: '\u4ee3\u7801\u7a97\u53e3' }
  ];
}

export function getProjectWorkspaceTabs(language: InterfaceLanguage = 'zh-CN'): ProjectWorkspaceTab[] {
  const tabs = [
    { id: 'project', label: 'Project' },
    { id: 'books', label: 'Books' },
    { id: 'functions', label: 'Functions' },
    { id: 'templates', label: 'Templates' }
  ];
  if (language !== 'zh-CN') return tabs;
  return [
    { id: 'project', label: '\u9879\u76ee' },
    { id: 'books', label: '\u6587\u6863' },
    { id: 'functions', label: '\u51fd\u6570' },
    { id: 'templates', label: '\u6a21\u677f' }
  ];
}

export function getTargetOptionTabs(language: InterfaceLanguage = 'zh-CN'): TargetOptionTab[] {
  const tabs: TargetOptionTab[] = [
    { id: 'device', label: 'Device' },
    { id: 'target', label: 'Target' },
    { id: 'output', label: 'Output' },
    { id: 'listing', label: 'Listing' },
    { id: 'c-asm', label: 'C/C++' },
    { id: 'linker', label: 'Linker' },
    { id: 'debug', label: 'Debug' }
  ];
  if (language !== 'zh-CN') return tabs;
  return [
    { id: 'device', label: '\u82af\u7247\u9009\u9879' },
    { id: 'target', label: '\u76ee\u6807' },
    { id: 'output', label: '\u8f93\u51fa' },
    { id: 'listing', label: '\u6e05\u5355' },
    { id: 'c-asm', label: 'C/C++' },
    { id: 'linker', label: '\u94fe\u63a5' },
    { id: 'debug', label: '\u8c03\u8bd5' }
  ];
}

export function getProjectBookEntries(files: ProjectSourceFile[]): ProjectBookEntry[] {
  return [
    { id: 'manual:hk64s8x-user', label: 'HK64S8x User Manual', kind: 'manual' },
    { id: 'manual:hk64s8x-registers', label: 'HK64S8x Register Reference', kind: 'manual' },
    ...files
      .filter((file) => file.type === 'header')
      .map((file) => {
        const path = file.path.replace(/\\/g, '/');
        return {
          id: `header:${path}`,
          label: path.split('/').at(-1) ?? path,
          kind: 'header' as const,
          path
        };
      })
  ];
}

export function getProjectFunctionEntries(
  files: Array<Pick<EditorFileState, 'tabId' | 'path' | 'language' | 'value'>>
): ProjectFunctionEntry[] {
  return files.flatMap((file) =>
    getEditorSymbols(file.language, file.value).map((symbol) => ({
      id: `${file.tabId}:${symbol.id}`,
      tabId: file.tabId,
      label: symbol.label,
      path: file.path,
      line: symbol.line,
      kind: symbol.kind
    }))
  );
}

export function getProjectTemplateEntries(): ProjectTemplateEntry[] {
  return [
    {
      id: 'c-main',
      label: 'C Main File',
      description: 'main function and HK64S8x include',
      language: 'c'
    },
    {
      id: 'c-module',
      label: 'C Module',
      description: 'source and init function skeleton',
      language: 'c'
    },
    {
      id: 'asm-startup',
      label: 'ASM Startup',
      description: 'reset vector and startup label',
      language: 'asm'
    },
    {
      id: 'isr-handler',
      label: 'ISR Handler',
      description: 'interrupt handler template',
      language: 'c'
    }
  ];
}

export function getProjectExampleEntries(): ProjectExampleEntry[] {
  return [
    {
      id: 'blink-c',
      label: 'HK64S8x Blink C',
      projectFile: 'examples/blink-c/HK64S8x_Blink_C.hkproj',
      description: 'C GPIO blink project for editor, build, flash, and debug checks'
    },
    {
      id: 'struct_config_c',
      label: 'HK64S8x Struct Config C',
      projectFile: 'examples/struct_config_c/HK64S8x_Struct_Config_C.hkproj',
      description: 'Struct member read/write sample required by IDE design V2.0'
    },
    {
      id: 'hk64s103-t0-polling',
      label: 'HK64S103 T0 Polling C',
      projectFile: 'examples/hk64s103_t0_polling/HK64S103_T0_Polling_C.hkproj',
      description: 'PA0-PA5 running LED using T0 overflow polling; requires hardware acceptance.'
    },
    {
      id: 'hk64s103-t0-interrupt',
      label: 'HK64S103 T0 Interrupt C',
      projectFile: 'examples/hk64s103_t0_interrupt/HK64S103_T0_Interrupt_C.hkproj',
      description: 'PA0-PA5 running LED using the shared T0 interrupt entry; requires hardware acceptance.'
    },
    {
      id: 'hk64s103-seven-segment-scan',
      label: 'HK64S103 Seven Segment Scan C',
      projectFile: 'examples/hk64s103_seven_segment_scan/HK64S103_Seven_Segment_Scan_C.hkproj',
      description: 'Four-digit mixed-polarity scan for the documented reference schematic; requires hardware acceptance.'
    }
  ];
}

export function getSourceMapListingRows(entries: BuildSourceMapInfo[]): SourceMapListingRow[] {
  return entries.map((entry, index) => {
    const hasCMapping = Boolean(entry.asmSourceName && typeof entry.asmLine === 'number');
    const asmSourceName = entry.asmSourceName ?? entry.sourceName;
    const asmLine = entry.asmLine ?? entry.line;
    const asmText = entry.asmText ?? entry.text;

    return {
      id: `${formatAddressId(entry.address)}:${entry.sourceName}:${entry.line}:${index}`,
      address: formatWord(entry.address),
      machineCode: formatMachineBytes(entry.machineBytes),
      cLocation: hasCMapping ? `${entry.sourceName}:${entry.line}` : '-',
      asmLocation: `${asmSourceName}:${asmLine}`,
      sourceText: entry.text,
      asmText,
      diagnosticRefs: formatSourceMapDiagnosticRefs(entry.diagnosticRefs ?? []),
      symbolRefs: formatSourceMapSymbolRefs(entry.symbolRefs ?? []),
      kind: hasCMapping ? 'c-mapped' : 'asm-only'
    };
  });
}

export function getSourceMapSummary(entries: BuildSourceMapInfo[]): SourceMapSummary {
  const cMappedRows = entries.filter((entry) => entry.asmSourceName && typeof entry.asmLine === 'number').length;
  return {
    totalRows: entries.length,
    cMappedRows,
    asmOnlyRows: entries.length - cMappedRows,
    machineBytes: entries.reduce((total, entry) => total + entry.machineBytes.length, 0)
  };
}

export function getTargetOptions(): TargetOption[] {
  return hkMcuProfiles.map((profile) => ({
    mcu: profile.mcu,
    label: `${profile.mcu} (${profile.package === 'Unconfirmed' ? '\u5c01\u88c5\u5f85\u786e\u8ba4' : profile.package})`
  }));
}

export function getEditorSymbols(language: string, content: string): EditorSymbol[] {
  const symbols: EditorSymbol[] = [];
  const lines = content.split(/\r?\n/);

  for (const [index, line] of lines.entries()) {
    const lineNumber = index + 1;
    if (language === 'asm') {
      const match = /^\s*([A-Za-z_.$?][\w.$?]*)\s*:\s*(?:;.*)?$/.exec(line);
      if (match) {
        symbols.push({ id: `${match[1]}:${lineNumber}`, label: match[1], line: lineNumber, kind: 'label' });
      }
      continue;
    }

    const match = /^\s*(?:static\s+)?(?:void|int|char|unsigned\s+char|unsigned\s+int|signed\s+char|signed\s+int)\s+([A-Za-z_]\w*)\s*\([^;]*\)\s*\{/.exec(line);
    if (match) {
      symbols.push({ id: `${match[1]}:${lineNumber}`, label: match[1], line: lineNumber, kind: 'function' });
    }
  }

  return symbols;
}

export function getStatusBarItems(language: InterfaceLanguage = 'zh-CN'): StatusBarItem[] {
  const items = [
    { id: 'target', label: 'MCU', value: 'HK64S8101' },
    { id: 'build', label: 'Build', value: 'Idle' },
    { id: 'serial', label: 'COM', value: 'Disconnected' },
    { id: 'debug', label: 'Debug', value: 'Stopped' },
    { id: 'kun', label: 'Kun', value: 'Offline' },
    { id: 'cursor', label: 'LN', value: '1, COL 1' }
  ];

  if (language !== 'zh-CN') return items;

  return [
    { id: 'target', label: '\u82af\u7247', value: 'HK64S8101' },
    { id: 'build', label: '\u7f16\u8bd1', value: '\u7a7a\u95f2' },
    { id: 'serial', label: 'COM', value: '\u672a\u8fde\u63a5' },
    { id: 'debug', label: '\u8c03\u8bd5', value: '\u5df2\u505c\u6b62' },
    { id: 'kun', label: 'Kun', value: '\u79bb\u7ebf' },
    { id: 'cursor', label: '\u884c', value: '1, COL 1' }
  ];
}

export function getProjectTreeGroups(
  projectName: string,
  files: ProjectSourceFile[],
  options: ProjectTreeOptions = {}
): ProjectTreeGroup[] {
  const groups = new Map<string, ProjectTreeGroup>();
  const projectPaths = getProjectTreeKnownPaths(files, options.sourceContents);

  for (const folderPath of options.folders ?? []) {
    const normalizedFolder = normalizeProjectFolderPath(folderPath);
    if (!normalizedFolder) continue;
    if (!groups.has(normalizedFolder)) {
      groups.set(normalizedFolder, {
        id: normalizedFolder,
        label: normalizedFolder,
        files: []
      });
    }
  }

  for (const file of files) {
    if (file.type === 'header') continue;

    const normalizedPath = file.path.replace(/\\/g, '/');
    const segments = normalizedPath.split('/').filter(Boolean);
    const filename = segments.at(-1) ?? normalizedPath;
    const folder = segments.length > 1 ? segments.slice(0, -1).join('/') : 'root';
    const label = folder === 'root' ? projectName : folder;

    if (!groups.has(folder)) {
      groups.set(folder, { id: folder, label, files: [] });
    }

    groups.get(folder)?.files.push({
      ...file,
      path: normalizedPath,
      id: filename,
      label: filename,
      tabId: createEditorTabId(normalizedPath, projectPaths),
      ...(file.type === 'c' && options.showIncludedHeaders?.[normalizedPath] !== false
        ? { includedHeaders: getIncludedHeaderFiles(normalizedPath, options, projectPaths) }
        : {})
    });
  }

  return [...groups.values()];
}

function getProjectTreeKnownPaths(
  files: ProjectSourceFile[],
  sourceContents: Record<string, string> | undefined
): string[] {
  return [
    ...new Set([
      ...files.map((file) => normalizeProjectTreePath(file.path)),
      ...Object.keys(sourceContents ?? {}).map((filePath) => normalizeProjectTreePath(filePath))
    ])
  ];
}

function getIncludedHeaderFiles(
  sourcePath: string,
  options: ProjectTreeOptions,
  projectPaths: string[]
): ProjectTreeFile[] {
  const source = options.sourceContents?.[sourcePath];
  if (!source) return [];

  return parseCIncludes(source).map((includeName) => {
    const path = resolveIncludedHeaderPath(includeName, sourcePath, projectPaths, options.includePaths ?? []);
    const label = path.split('/').at(-1) ?? path;
    return {
      id: label,
      label,
      tabId: createEditorTabId(path, projectPaths),
      path,
      type: 'header',
      role: 'include'
    };
  });
}

function normalizeProjectFolderPath(folderPath: string): string {
  return normalizeProjectTreePath(folderPath).replace(/^\/+|\/+$/g, '');
}

function parseCIncludes(source: string): string[] {
  const includes: string[] = [];
  const includePattern = /^\s*#\s*include\s+["<]([^">]+)[">]/gm;
  let match: RegExpExecArray | null;

  while ((match = includePattern.exec(source)) !== null) {
    includes.push(match[1].replace(/\\/g, '/'));
  }

  return [...new Set(includes)];
}

function resolveIncludedHeaderPath(
  includeName: string,
  sourcePath: string,
  projectPaths: string[],
  includePaths: string[]
): string {
  const normalizedInclude = normalizeProjectTreePath(includeName);
  const normalizedProjectPaths = projectPaths.map((filePath) => normalizeProjectTreePath(filePath));
  const exactProjectPath = findMatchingProjectPath(normalizedInclude, normalizedProjectPaths);
  if (exactProjectPath) return exactProjectPath;

  if (!normalizedInclude.includes('/')) {
    const sourceSegments = normalizeProjectTreePath(sourcePath).split('/').filter(Boolean);
    const sourceFolder = sourceSegments.length > 1 ? sourceSegments.slice(0, -1).join('/') : '';
    const siblingPath = normalizeProjectTreePath(sourceFolder ? `${sourceFolder}/${normalizedInclude}` : normalizedInclude);
    const siblingProjectPath = findMatchingProjectPath(siblingPath, normalizedProjectPaths);
    if (siblingProjectPath) return siblingProjectPath;

    const basenameProjectPath = normalizedProjectPaths.find((candidate) => candidate.split('/').at(-1) === normalizedInclude);
    if (basenameProjectPath) return basenameProjectPath;
  }

  const basePath = includePaths[0]?.replace(/\\/g, '/').replace(/\/+$/, '');
  const includePath = basePath ? normalizeProjectTreePath(`${basePath}/${normalizedInclude}`) : normalizedInclude;
  return findMatchingProjectPath(includePath, normalizedProjectPaths) ?? includePath;
}

function findMatchingProjectPath(path: string, projectPaths: string[]): string | null {
  const normalizedPath = normalizeProjectTreePath(path).toLowerCase();
  return projectPaths.find((candidate) => candidate.toLowerCase() === normalizedPath) ?? null;
}

function normalizeProjectTreePath(filePath: string): string {
  const segments: string[] = [];

  for (const segment of filePath.replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      segments.pop();
      continue;
    }
    segments.push(segment);
  }

  return segments.join('/');
}

export function getToolbarCommandState(
  commandId: CommandId,
  state: ToolbarStateInput
): ToolbarCommandState {
  if (commandId === 'flash-download' && !state.projectPath) {
    return { enabled: false, reason: 'Open or create a project before downloading.' };
  }

  if (commandId === 'flash-download' && state.project?.flash?.requireHandshake && !state.flashDeviceInfo) {
    return { enabled: false, reason: 'Run Connection Test before downloading.' };
  }

  if (commandId === 'start-debug' && state.debugSessionActive) {
    return { enabled: true };
  }

  if (commandId === 'start-debug' && state.debugStatus === 'Running') {
    return { enabled: false, reason: 'Debug session is running.' };
  }

  if (
    commandId === 'start-debug'
    && !state.debugSessionActive
    && state.debugStatus === 'Stopped'
    && state.buildStatus !== 'SUCCESS'
  ) {
    return { enabled: false, reason: 'Build the project successfully before debugging.' };
  }

  if (
    commandId === 'start-debug'
    && !state.debugSessionActive
    && state.debugStatus === 'Stopped'
    && !hasBinaryArtifact(state.buildArtifacts)
  ) {
    return { enabled: false, reason: 'Build successfully to generate a BIN file first.' };
  }

  if (
    commandId === 'start-debug'
    && !state.debugSessionActive
    && state.debugStatus === 'Stopped'
    && state.buildSourceMap
    && state.buildSourceMap.length === 0
    && state.buildStatus === 'SUCCESS'
  ) {
    return { enabled: false, reason: 'Build successfully to generate debug source mappings first.' };
  }

  if (
    commandId === 'start-debug'
    && !state.debugSessionActive
    && state.debugStatus === 'Stopped'
    && state.buildSourceMap
    && state.buildSourceMap.length > 0
    && hasDirtyEditorFile(state.editorFiles)
  ) {
    return { enabled: false, reason: 'Save and rebuild modified source files before debugging.' };
  }

  if (
    commandId === 'start-debug'
    && !state.debugSessionActive
    && state.debugStatus === 'Stopped'
    && state.project?.debug?.simulator === 'hardware'
    && !hasSerialPrerequisite(state)
  ) {
    return { enabled: false, reason: 'Select a COM port before hardware debugging.' };
  }

  if (commandId === 'open-ai' && state.kunStatus === 'Opening native Kun AI window') {
    return { enabled: false, busy: true, reason: 'Kun AI is starting...' };
  }

  return { enabled: true };
}

function hasBinaryArtifact(artifacts: BuildArtifactInfo[]): boolean {
  return artifacts.some((artifact) => artifact.kind === 'bin');
}

function hasDirtyEditorFile(editorFiles: Record<string, EditorFileState> | undefined): boolean {
  return Object.values(editorFiles ?? {}).some((file) => file.dirty);
}

function hasSerialPrerequisite(state: ToolbarStateInput): boolean {
  const ports = state.flashPorts ?? [];
  const selected = state.project?.flash?.comPort ?? '';
  if (selected) {
    if (!state.flashPortsReady) return true;
    return ports.some((port) => port.path === selected);
  }
  return ports.some((port) => port.path);
}

function formatAddressId(value: number): string {
  return (value & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

function formatWord(value: number): string {
  return `0x${formatAddressId(value)}`;
}

function formatMachineBytes(bytes: number[]): string {
  return bytes.map((value) => value.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

function formatSourceMapDiagnosticRefs(refs: NonNullable<BuildSourceMapInfo['diagnosticRefs']>): string {
  if (refs.length === 0) return '-';
  return refs.map((ref) => `${ref.code}@${ref.sourceName}:${ref.line}`).join(', ');
}

function formatSourceMapSymbolRefs(refs: NonNullable<BuildSourceMapInfo['symbolRefs']>): string {
  if (refs.length === 0) return '-';
  return refs.map((ref) => `${ref.name}:${ref.kind}@${ref.sourceName}:${ref.line}`).join(', ');
}
