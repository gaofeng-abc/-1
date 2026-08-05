import Editor, { loader } from '@monaco-editor/react';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import TypeScriptWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import {
  Bot,
  Bug,
  CheckCircle2,
  ChevronDown,
  Copy,
  Cpu,
  FileCode2,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Hammer,
  Info,
  Download,
  ExternalLink,
  Pencil,
  Pin,
  Play,
  RefreshCw,
  Save,
  Search,
  Square,
  Trash2,
  Upload,
  X,
  type LucideIcon
} from 'lucide-react';
import * as monaco from 'monaco-editor';
import {
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type MutableRefObject,
  type ReactNode
} from 'react';
import { createDefaultProject, type HkProjectV2, type OutputFileKey, type ProjectSourceFile } from '../../shared/project-schema';
import registerSetData from '../../../docs/register_set.json';
import {
  getOptionRegisters,
  isOptionBitEnabled,
  parseOptionByteValue,
  setOptionBitValue,
  type OptionRegister
} from '../../shared/option-registers';
import {
  createEditorMarkers,
  createSourceMapDecorations,
  type EditorMarkerSeverity
} from './workbench/diagnostic-markers';
import { matchesDiagnosticOutputLine } from './workbench/diagnostic-output';
import {
  createEditorTabId,
  findEditorTabIdByPath,
  getEditorTabLabel
} from './workbench/editor-file-identity';
import { resolveSourceLineBreakpoint } from './workbench/debug-source-address';
import { createProgramMtpRequest, type OptionWritePayload } from './workbench/flash-program-workflow';
import { runTemporaryBreakpointToCursor } from './workbench/debug-run-to-cursor-workflow';
import { runProjectBuildWorkflow } from './workbench/project-build-workflow';
import { resolveSourceMapEditorTarget } from './workbench/source-map-navigation';
import { CodeWindow, MemoryWindow, RegistersWindow, WatchWindow } from './workbench/debug-window-components';
import {
  ProjectFindDialog,
  type FindDialogApi,
  type FindDialogMode,
  type FindMatch
} from './workbench/project-find-dialog';
import {
  getAsmCompletionItems,
  getHkAsmMonarchLanguage,
  getHkCCompletionItems,
  getHkCMonarchLanguage,
  getHkCSignatureHelpItems,
  getHoverMarkdown,
  parseHkCStructContext
} from './workbench/hk-language-service';
import {
  getBottomPanelTabs,
  getEditorSymbols,
  findMainMenuShortcutItem,
  getMainMenuShortcutConflicts,
  getKeilToolbarRows,
  getMainMenuItems,
  getMainMenuPopup,
  getProjectBookEntries,
  getProjectExampleEntries,
  getProjectFunctionEntries,
  getProjectTemplateEntries,
  getProjectTreeGroups,
  getSourceMapListingRows,
  getSourceMapSummary,
  getProjectWorkspaceTabs,
  getStatusBarItems,
  getTargetOptionTabs,
  getTargetOptions,
  getToolbarCommandState,
  type EditorSymbol,
  type KeilToolbarItem,
  type KeilToolbarRow,
  type MainMenuPopupItem,
  type ProjectBookEntry,
  type ProjectFunctionEntry,
  type ProjectTemplateEntry,
  type ProjectTreeFile,
  type ProjectTreeGroup
} from './workbench/workbench-model';
import { configureMonacoEnvironment, type MonacoEnvironmentHost } from './workbench/monaco-worker-service';
import { resolveKunWorkflowProjectTarget } from './workbench/kun-workflow-runner';
import {
  createInitialWorkbenchState,
  filterFlashLogLines,
  isSelectedFlashPortMissing,
  resolveProjectTreeEditorFile,
  workbenchReducer,
  type BuildDiagnosticInfo,
  type BuildSourceMapInfo,
  type CommandId,
  type DockWindowId,
  type FlashLogFilter,
  type FlashProgressState,
  type InterfaceLanguage,
  type InterfaceSettingsState,
  type InterfaceSettingsTabId,
  type SdkHeaderConfigState,
  type KunWorkspaceMode,
  type ProjectWorkspaceTabId,
  type TargetOptionsPatch,
  type TargetOptionsTabId,
  type TestWindowId,
  type WorkbenchAction,
  type WorkbenchState
} from './workbench/workbench-state';
import { SolidIdeIcon } from './workbench/solid-icons';

configureMonacoEnvironment(globalThis as MonacoEnvironmentHost, (_moduleId, label) => {
  if (label === 'typescript' || label === 'javascript') return new TypeScriptWorker();
  return new EditorWorker();
});
loader.config({ monaco });

const monacoThemePalettes: Record<
  InterfaceSettingsState['theme'],
  { base: 'vs' | 'vs-dark'; background: string; foreground: string; line: string; selection: string }
> = {
  'gray-white': { base: 'vs', background: '#ffffff', foreground: '#263446', line: '#eef3f8', selection: '#d9e8f4' },
  'blue-white': { base: 'vs', background: '#f5fbff', foreground: '#18324a', line: '#e3f3ff', selection: '#cceaff' },
  'purple-white': { base: 'vs', background: '#f8f4ff', foreground: '#2e2748', line: '#eee7ff', selection: '#ddcffb' },
  black: { base: 'vs-dark', background: '#15191f', foreground: '#e7eef7', line: '#202832', selection: '#34495e' },
  'dark-blue': { base: 'vs-dark', background: '#121f30', foreground: '#eaf4ff', line: '#1d3047', selection: '#294b6d' }
};

for (const [name, palette] of Object.entries(monacoThemePalettes)) {
  monaco.editor.defineTheme(`hk-${name}`, {
    base: palette.base,
    inherit: true,
    rules: [],
    colors: {
      'editor.background': palette.background,
      'editor.foreground': palette.foreground,
      'editorGutter.background': palette.background,
      'editor.lineHighlightBackground': palette.line,
      'editor.selectionBackground': palette.selection,
      'editor.inactiveSelectionBackground': palette.selection
    }
  });
}

let hkLanguagesRegistered = false;
let hkCCompletionDefines: Record<string, string> = {};
let hkCCompletionIncludeFiles: string[] = [];
let hkCCompletionProjectSymbols: string[] = [];
let hkCCompletionStructMembers: Record<string, import('./workbench/hk-language-service').HkStructMember[]> = {};
let hkCCompletionStructVariables: Record<string, string> = {};
const optionRegisters = getOptionRegisters(registerSetData);
const debugSfrRegisters = getRegisterEntries(registerSetData, 'SFR');
interface DebugBuildContext {
  projectPath: string;
  project?: HkProjectV2;
  buildSourceMap: BuildSourceMapInfo[];
  buildSuccess: boolean;
}
const testWindows: Array<{ id: TestWindowId; label: string; baseAddress: number }> = [
  { id: 'mtp-code', label: 'MTP CODE', baseAddress: 0x0000 },
  { id: 'sram', label: 'SRAM', baseAddress: 0x80 },
  { id: 'sfr', label: 'SFR', baseAddress: 0x00 },
  { id: 'writer1', label: 'Writer1', baseAddress: 0x00 },
  { id: 'writer2', label: 'Writer2', baseAddress: 0x00 }
];

type HardwareDebugCommand =
  | 'enter'
  | 'exit'
  | 'run'
  | 'step'
  | 'stepOver'
  | 'stop'
  | 'refreshState'
  | 'setBreakpoint'
  | 'clearBreakpoint'
  | 'clearAllBreakpoints'
  | 'pollBreakpointStop';

type MenuDialogKind =
  | 'about'
  | 'ai-settings'
  | 'breakpoint-list'
  | 'interface-settings'
  | 'manual'
  | 'option-bytes'
  | 'shared-c-header'
  | 'target-options'
  | 'test-mode'
  | 'updates'
  | 'writer-config';

interface AppInfoView {
  name: string;
  version: string;
  supportedTargets: string[];
  electron: string;
  chrome: string;
  node: string;
  appPath: string;
  executablePath: string;
}

interface UpdateCheckInfo {
  currentVersion: string;
  latestVersion: string;
  latestPath: string;
  isLatest: boolean;
  currentIsNewer: boolean;
  releaseCount: number;
  checkedAt: string;
  source: 'github' | 'local';
  releaseUrl: string;
  downloadUrl: string;
  publishedAt: string;
  releaseNotes: string;
  fallbackWarning?: string;
}

interface MenuDialogState {
  title: string;
  message: string;
  kind?: MenuDialogKind;
  aboutInfo?: AppInfoView;
  updateInfo?: UpdateCheckInfo;
}

interface RegisterBitFieldView {
  bit: string;
  field: string;
  description: string;
  details: string[];
  reserved: boolean;
}

interface RegisterEntryView {
  name: string;
  address: string;
  addressInt: number;
  kind: string;
  resetValue: string;
  description: string;
  bitFields: RegisterBitFieldView[];
  rawBitLines: string[];
}

interface RawRegisterEntry {
  name?: unknown;
  address?: unknown;
  address_int?: unknown;
  kind?: unknown;
  reset_value?: unknown;
  description?: unknown;
  bit_fields?: unknown;
  raw_bit_lines?: unknown;
}

interface ProjectContextMenuItem {
  id: string;
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  onSelect: () => void;
}

interface ProjectContextMenuState {
  left: number;
  top: number;
  items: ProjectContextMenuItem[];
}

interface OutputContextMenuState {
  left: number;
  top: number;
}

interface ProjectActionDialogState {
  title: string;
  message: string;
  inputLabel?: string;
  value: string;
  selectLabel?: string;
  selectValue?: string;
  selectOptions?: Array<{ value: string; label: string }>;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: (value: string, selectValue?: string) => void;
}

function getVisibleToolbarRows(state: WorkbenchState): KeilToolbarRow[] {
  return getKeilToolbarRows(state.interfaceSettings.language)
    .filter((row) => {
      if (row.id === 'file-editor-view') return state.uiChrome.fileToolbar;
      if (row.id === 'project-writer-debug') return state.uiChrome.buildToolbar;
      return true;
    })
    .map((row) => ({
      ...row,
      groups: row.groups.map((group) => ({
        ...group,
        items: group.items
      }))
    }));
}

function getKeilToolbarButtonState(
  item: KeilToolbarItem,
  state: WorkbenchState
): { enabled: boolean; busy?: boolean; reason?: string } {
  if (item.commandId) return getToolbarCommandState(item.commandId, state);

  const isDebugControl = ['run-debug', 'stop-debug', 'step-debug', 'step-over-debug'].includes(item.id);
  if (!isDebugControl) return { enabled: true };
  if (!state.debugSessionActive) {
    return { enabled: false, reason: 'Start Debug before using this command.' };
  }
  if (item.id === 'stop-debug') {
    return state.debugStatus === 'Running'
      ? { enabled: true }
      : { enabled: false, reason: 'The debugger is already stopped.' };
  }
  if (state.debugStatus === 'Running') {
    return { enabled: false, reason: 'Stop the running debugger first.' };
  }
  return { enabled: true };
}

function getViewCheckedItems(state: WorkbenchState): Record<string, boolean> {
  return {
    'view-status-bar': state.uiChrome.statusBar,
    'view-file-toolbar': state.uiChrome.fileToolbar,
    'view-build-toolbar': state.uiChrome.buildToolbar,
    'view-project': state.dockWindows.project.open,
    'view-output': state.dockWindows.output.open,
    'view-registers': state.dockWindows.registers.open,
    'view-memory': state.dockWindows.memory.open,
    'view-variables': state.dockWindows.variables.open,
    'view-code': state.dockWindows.code.open
  };
}

function localizeStatusValue(value: string, isChinese: boolean): string {
  if (!isChinese) return value;
  const labels: Record<string, string> = {
    Disconnected: '\u672a\u8fde\u63a5',
    Stopped: '\u5df2\u505c\u6b62',
    Running: '\u8fd0\u884c\u4e2d',
    Offline: '\u79bb\u7ebf',
    Idle: '\u7a7a\u95f2',
    SUCCESS: '\u6210\u529f',
    FAILED: '\u5931\u8d25',
    'Building...': '\u7f16\u8bd1\u4e2d...',
    'Programming MTP...': '\u6b63\u5728\u70e7\u5f55 MTP...',
    'Flash completed': '\u70e7\u5f55\u5b8c\u6210',
    'Flash failed': '\u70e7\u5f55\u5931\u8d25',
    'Opening native Kun AI window': '\u6b63\u5728\u6253\u5f00 Kun AI \u7a97\u53e3'
  };
  return labels[value] ?? value;
}

function localizeCommandReason(reason: string | undefined, isChinese: boolean): string | undefined {
  if (!reason || !isChinese) return reason;
  const labels: Record<string, string> = {
    'Build successfully to generate a BIN file first.': '\u8bf7\u5148\u7f16\u8bd1\u6210\u529f\u4ee5\u751f\u6210 BIN \u6587\u4ef6\u3002',
    'Build the project successfully before downloading.': '\u8bf7\u5148\u6210\u529f\u7f16\u8bd1\u9879\u76ee\u518d\u4e0b\u8f7d\u3002',
    'Save and rebuild modified source files before downloading.': '\u8bf7\u5148\u4fdd\u5b58\u5e76\u91cd\u65b0\u7f16\u8bd1\u5df2\u4fee\u6539\u7684\u6e90\u6587\u4ef6\u3002',
    'Select a COM port before downloading.': '\u8bf7\u5148\u9009\u62e9 COM \u53e3\u518d\u4e0b\u8f7d\u3002',
    'Debug session is running.': '\u8c03\u8bd5\u4f1a\u8bdd\u6b63\u5728\u8fd0\u884c\u3002',
    'Kun AI is starting...': 'Kun AI \u6b63\u5728\u542f\u52a8...'
  };
  return labels[reason] ?? reason;
}

function shortcutFromKeyboardEvent(event: globalThis.KeyboardEvent): string {
  if (event.isComposing) return '';
  const key = normalizeKeyboardKey(event.key);
  if (!key) return '';

  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

function normalizeKeyboardKey(key: string): string {
  if (!key || ['Control', 'Shift', 'Alt', 'Meta'].includes(key)) return '';
  if (/^F\d{1,2}$/i.test(key)) return key.toUpperCase();
  if (key.length === 1) return key.toUpperCase();
  const specialKeys: Record<string, string> = {
    Escape: 'Esc',
    Delete: 'Del',
    Insert: 'Ins'
  };
  return specialKeys[key] ?? key[0].toUpperCase() + key.slice(1).toLowerCase();
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

function isMonacoKeyboardTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('.editor-frame, .monaco-editor'));
}

const EDITOR_OWNED_SHORTCUTS = new Set([
  'Ctrl+Z',
  'Ctrl+Y',
  'Ctrl+X',
  'Ctrl+C',
  'Ctrl+V',
  'Ctrl+A',
  'Ctrl+F',
  'Ctrl+H',
  'Ctrl+G'
]);

function isEditorOwnedShortcut(shortcut: string): boolean {
  return EDITOR_OWNED_SHORTCUTS.has(shortcut);
}

function getActivePanelText(state: WorkbenchState): string {
  if (state.activeBottomPanel === 'output') return state.logLines.join('\n');
  if (state.activeBottomPanel === 'problems') {
    return state.buildDiagnostics
      .map((diagnostic) => `[${diagnostic.severity}] ${diagnostic.sourceName}(${diagnostic.line}): ${diagnostic.message}`)
      .join('\n');
  }
  if (state.activeBottomPanel === 'flash') return state.flashLogLines.join('\n');
  if (state.activeBottomPanel === 'debug') return state.debugLogLines.join('\n');
  if (state.activeBottomPanel === 'test') return state.testLogLines.join('\n');
  if (state.activeBottomPanel === 'find') {
    if (state.findResults.length === 0) {
      return state.findQuery
        ? `Searching for '${state.findQuery}'...\nNo matches found.`
        : 'Find in Files results appear here after Find All.';
    }
    return [
      `Searching for '${state.findQuery}'...`,
      ...state.findResults.map((match) => `${match.path.replace(/\\/g, '/')}(${match.line}) : ${match.text}`),
      `Files matched: ${new Set(state.findResults.map((match) => match.path)).size}  Total files searched: ${state.findFilesSearched}`
    ].join('\n');
  }
  return '';
}

function isDebugBottomPanelId(panelId: string): panelId is 'memory' | 'variables' | 'code' {
  return panelId === 'memory' || panelId === 'variables' || panelId === 'code';
}

const DEBUG_WINDOW_MENU_IDS = new Set([
  'view-registers',
  'view-memory',
  'view-variables',
  'view-code'
]);

function isDebugWindowMenuItem(itemId: string): boolean {
  return DEBUG_WINDOW_MENU_IDS.has(itemId);
}

function getBottomDockTitle(panelId: string, isChinese: boolean): string {
  if (panelId === 'problems') return isChinese ? '\u95ee\u9898' : 'Problems';
  if (panelId === 'find') return isChinese ? '\u67e5\u627e' : 'Find';
  if (panelId === 'memory') return isChinese ? '\u5185\u5b58\u7a97\u53e3' : 'Memory Window';
  if (panelId === 'variables') return isChinese ? '\u53d8\u91cf\u7a97\u53e3' : 'Variables Window';
  if (panelId === 'code') return isChinese ? '\u4ee3\u7801\u7a97\u53e3' : 'Code Window';
  return isChinese ? '\u7f16\u8bd1\u8f93\u51fa' : 'Build Output';
}

function selectElementContents(element: HTMLElement | null): void {
  if (!element) return;
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

async function writeClipboardText(text: string): Promise<void> {
  if (!text) return;
  await navigator.clipboard?.writeText(text);
}

async function saveFlashLogWithDialog(
  text: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  if (!text) return;
  const result = await window.hkIde?.saveFlashLogWithDialog(text);
  if (result?.ok) {
    dispatch({
      type: 'flash-log-appended',
      lines: [`[flash] Log saved: ${result.value.filePath}`]
    });
    return;
  }

  const message = result
    ? `${result.error.code}: ${result.error.message}`
    : 'Save log service is unavailable.';
  dispatch({ type: 'flash-log-appended', lines: [`[flash] ${message}`] });
}

type MenuDialogSetter = (dialog: MenuDialogState | null) => void;

async function openUserManualHelp(
  title: string,
  language: InterfaceLanguage,
  setMenuDialog: MenuDialogSetter,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const isChinese = language === 'zh-CN';
  const result = await window.hkIde?.getUserManual();
  if (result?.ok) {
    dispatch({ type: 'append-log', line: `[help] User manual loaded: ${result.value.manualPath}` });
    setMenuDialog({
      title,
      message: result.value.content,
      kind: 'manual'
    });
    return;
  }

  const message = result
    ? `${result.error.code}: ${result.error.message}`
    : 'Help service is unavailable.';
  dispatch({ type: 'append-log', line: `[help] ${message}` });
  setMenuDialog({
    title,
    message: isChinese ? `\u65e0\u6cd5\u6253\u5f00\u7528\u6237\u624b\u518c\uff1a${message}` : `Unable to open the user manual: ${message}`,
    kind: 'manual'
  });
}

async function checkUpdatesHelp(
  title: string,
  language: InterfaceLanguage,
  setMenuDialog: MenuDialogSetter,
  dispatch: Dispatch<WorkbenchAction>,
  onProgress?: (progress: number, stage: string) => void
): Promise<void> {
  const isChinese = language === 'zh-CN';
  onProgress?.(15, isChinese ? '\u6b63\u5728\u8bfb\u53d6\u5f53\u524d IDE \u7248\u672c...' : 'Reading the current IDE version...');
  await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
  onProgress?.(48, isChinese ? '\u6b63\u5728\u8fde\u63a5 GitHub \u53d1\u5e03\u9875...' : 'Checking the GitHub release...');
  const result = await window.hkIde?.checkUpdates();
  onProgress?.(82, isChinese ? '\u6b63\u5728\u5bf9\u6bd4\u7248\u672c...' : 'Comparing versions...');
  await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
  if (result?.ok) {
    const update = result.value;
    const message = update.isLatest
      ? (isChinese
          ? (update.currentIsNewer
              ? `\u5f53\u524d IDE \u7248\u672c ${update.currentVersion}\u6bd4 GitHub \u6700\u65b0\u53d1\u5e03\u7248\u672c ${update.latestVersion} \u66f4\u65b0\uff0c\u5c1a\u672a\u4e0a\u4f20\u5230\u7ebf\u4e0a\u53d1\u5e03\u9875\u3002`
              : update.source === 'github'
              ? `\u5f53\u524d IDE \u7248\u672c ${update.currentVersion}\u3002GitHub \u6700\u65b0\u53d1\u5e03\u7248\u672c\u4e3a ${update.latestVersion}\uff0c\u5f53\u524d\u5df2\u662f\u6700\u65b0\u7248\u672c\u3002`
              : `\u5f53\u524d IDE \u7248\u672c ${update.currentVersion}\u3002\u7f51\u7edc\u68c0\u67e5\u4e0d\u53ef\u7528\uff0c\u5df2\u56de\u9000\u5230 ${update.releaseCount} \u4e2a\u672c\u5730\u53d1\u5e03\u7248\u672c\u7684\u6bd4\u5bf9\u3002`)
          : `Current IDE version ${update.currentVersion} is up to date.`)
      : (isChinese
          ? `\u68c0\u67e5\u5230\u65b0\u7248\u672c ${update.latestVersion}\uff0c\u5f53\u524d\u7248\u672c\u4e3a ${update.currentVersion}\u3002`
          : `Found version ${update.latestVersion}; current version is ${update.currentVersion}.`);
    dispatch({ type: 'append-log', line: `[help] ${message}` });
    onProgress?.(100, isChinese ? '\u68c0\u67e5\u5b8c\u6210' : 'Check complete');
    setMenuDialog({ title, message: '', kind: 'updates', updateInfo: update });
    return;
  }

  const message = result
    ? `${result.error.code}: ${result.error.message}`
    : 'Update service is unavailable.';
  dispatch({ type: 'append-log', line: `[help] ${message}` });
  onProgress?.(100, isChinese ? '\u68c0\u67e5\u5931\u8d25' : 'Check failed');
  setMenuDialog({
    title,
    message: isChinese ? `\u68c0\u67e5\u66f4\u65b0\u5931\u8d25\uff1a${message}` : `Update check failed: ${message}`,
    kind: 'updates'
  });
}

async function openUpdateUrl(url: string, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  const result = await window.hkIde?.openExternalUrl(url);
  if (result?.ok) {
    dispatch({ type: 'append-log', line: `[help] Opened GitHub release link: ${url}` });
    return;
  }
  const message = result
    ? `${result.error.code}: ${result.error.message}`
    : 'External link service is unavailable.';
  dispatch({ type: 'append-log', line: `[help] ${message}` });
}

async function showAboutSystemHelp(
  language: InterfaceLanguage,
  targetMcu: string,
  setMenuDialog: MenuDialogSetter,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const isChinese = language === 'zh-CN';
  const info = await window.hkIde?.getAppInfo();
  if (!info) {
    setMenuDialog({
      title: isChinese ? '\u5173\u4e8e\u7cfb\u7edf' : 'About HK64S8x_C_IDE',
      message: isChinese ? '\u65e0\u6cd5\u8bfb\u53d6\u5e94\u7528\u4fe1\u606f\u3002' : 'Unable to read application information.',
      kind: 'about'
    });
    return;
  }

  const message = [
    `${info.name} ${info.version}`,
    isChinese
      ? `\u5f53\u524d\u76ee\u6807\u82af\u7247\uff1a${targetMcu}`
      : `Current target: ${targetMcu}`,
    isChinese
      ? `\u652f\u6301\u82af\u7247\uff1a${info.supportedTargets.join(' / ')}`
      : `Supported targets: ${info.supportedTargets.join(' / ')}`,
    `Electron ${info.electron} / Chromium ${info.chrome} / Node ${info.node}`,
    isChinese ? `\u7a0b\u5e8f\u8def\u5f84\uff1a${info.executablePath}` : `Executable: ${info.executablePath}`,
    isChinese ? `\u5e94\u7528\u8d44\u6e90\uff1a${info.appPath}` : `App resources: ${info.appPath}`
  ].join('\n');
  dispatch({ type: 'append-log', line: `[help] About opened for ${info.name} ${info.version}` });
  setMenuDialog({
    title: isChinese ? '\u5173\u4e8e\u7cfb\u7edf' : 'About HK64S8x_C_IDE',
    message: '',
    kind: 'about',
    aboutInfo: info
  });
}

export function App(): JSX.Element {
  const [state, dispatch] = useReducer(workbenchReducer, undefined, createInitialWorkbenchState);
  const [activeMenu, setActiveMenu] = useState<{ name: string; left: number; top: number } | null>(null);
  const [menuDialog, setMenuDialog] = useState<MenuDialogState | null>(null);
  const [updateCheckBusy, setUpdateCheckBusy] = useState(false);
  const [updateCheckProgress, setUpdateCheckProgress] = useState(0);
  const [updateCheckStage, setUpdateCheckStage] = useState('');
  const [projectContextMenu, setProjectContextMenu] = useState<ProjectContextMenuState | null>(null);
  const [outputContextMenu, setOutputContextMenu] = useState<OutputContextMenuState | null>(null);
  const [projectActionDialog, setProjectActionDialog] = useState<ProjectActionDialogState | null>(null);
  const [findDialogMode, setFindDialogMode] = useState<FindDialogMode | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const outputPanelRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef(state);
  const activeDiagnosticIndexRef = useRef(-1);
  const sourceMapDecorationIdsRef = useRef<string[]>([]);
  const targetOptionsSnapshotRef = useRef<HkProjectV2 | null>(null);
  const findDialogApiRef = useRef<FindDialogApi | null>(null);
  const pendingFindDirectionRef = useRef<1 | -1 | null>(null);
  const softwareDebugPollInFlightRef = useRef(false);
  const debugCommandQueueRef = useRef<Promise<void>>(Promise.resolve());
  const flashAutoConnectionTestInFlightRef = useRef(false);
  const lastFindQueryRef = useRef('');
  const invokeDebugCommand = (command: HardwareDebugCommand, address?: number): Promise<boolean> => {
    const queued = debugCommandQueueRef.current.then(() =>
      runHardwareDebugCommand(stateRef, command, dispatch, address)
    );
    debugCommandQueueRef.current = queued.then(() => undefined, () => undefined);
    return queued;
  };
  const isChinese = state.interfaceSettings.language === 'zh-CN';
  const menuItems = getMainMenuItems(state.interfaceSettings.language);
  const activeMenuPopup = useMemo(() => {
    if (!activeMenu) return null;
    const popup = getMainMenuPopup(
      activeMenu.name,
      state.interfaceSettings.menuShortcuts,
      state.interfaceSettings.language
    );
    return {
      ...popup,
      items: popup.items.map((item) => ({
        ...item,
        disabled: item.disabled || (isDebugWindowMenuItem(item.id) && !state.debugSessionActive)
      }))
    };
  }, [activeMenu, state.debugSessionActive, state.interfaceSettings.language, state.interfaceSettings.menuShortcuts]);
  const toolbarRows = useMemo(
    () => getVisibleToolbarRows(state),
    [state.interfaceSettings.language, state.uiChrome.buildToolbar, state.uiChrome.fileToolbar]
  );
  const toolbarHeight = toolbarRows.length * 34;
  const statusHeight = state.uiChrome.statusBar ? 24 : 0;
  const shellStyle = useMemo(
    () => ({
      ...getInterfaceThemeStyle(state.interfaceSettings),
      gridTemplateRows: state.dockWindows.output.open
        ? `34px 29px ${toolbarHeight}px minmax(0, 1fr) ${state.dockWindows.output.height}px ${statusHeight}px`
        : `34px 29px ${toolbarHeight}px minmax(0, 1fr) ${statusHeight}px`
    }),
    [
      state.dockWindows.output.height,
      state.dockWindows.output.open,
      state.interfaceSettings,
      statusHeight,
      toolbarHeight
    ]
  );
  const bottomTabs = getBottomPanelTabs(state.interfaceSettings.language).filter((tab) => (
    !isDebugBottomPanelId(tab.id)
    || (state.debugSessionActive && state.dockWindows[tab.id].open)
  ));
  const workspaceTabs = getProjectWorkspaceTabs(state.interfaceSettings.language);
  const treeGroups = useMemo(
    () =>
      getProjectTreeGroups(state.projectName, state.projectFiles, {
        includePaths: state.project.includePaths,
        folders: state.projectFolders,
        showIncludedHeaders: state.projectTreeIncludedHeaders,
        sourceContents: {
          ...state.projectSourceContents,
          ...Object.fromEntries(Object.values(state.editorFiles).map((file) => [file.path, file.value]))
        }
      }),
    [
      state.editorFiles,
      state.project.includePaths,
      state.projectFiles,
      state.projectFolders,
      state.projectName,
      state.projectSourceContents,
      state.projectTreeIncludedHeaders
    ]
  );
  const bookEntries = useMemo(() => getProjectBookEntries(state.projectFiles), [state.projectFiles]);
  const functionEntries = useMemo(
    () => getProjectFunctionEntries(Object.values(state.editorFiles)),
    [state.editorFiles]
  );
  const templateEntries = useMemo(() => getProjectTemplateEntries(), []);
  const exampleEntries = useMemo(() => getProjectExampleEntries(), []);
  const statusItems = getStatusBarItems(state.interfaceSettings.language).map((item) => {
    if (item.id === 'build') return { ...item, value: state.buildStatus };
    if (item.id === 'serial') return { ...item, value: localizeStatusValue(state.serialStatus, isChinese) };
    if (item.id === 'debug') return { ...item, value: localizeStatusValue(state.debugStatus, isChinese) };
    if (item.id === 'kun') return { ...item, value: localizeStatusValue(state.kunStatus, isChinese) };
    if (item.id === 'cursor') return { ...item, value: `L:${state.cursorPosition.line} C:${state.cursorPosition.column}` };
    return item;
  });
  const statusValue = (id: string): string => statusItems.find((item) => item.id === id)?.value ?? '';
  const activeEditor = getEditorContent(state.activeEditorTab, state.editorFiles);
  const editorSymbols = useMemo(
    () => getEditorSymbols(activeEditor.language, activeEditor.value),
    [activeEditor.language, activeEditor.value]
  );
  const currentProject = state.project;
  const editorMarkers = useMemo(
    () => createEditorMarkers(state.buildDiagnostics, state.activeEditorTab),
    [state.activeEditorTab, state.buildDiagnostics]
  );
  const sourceMapDecorations = useMemo(
    () => createSourceMapDecorations(
      state.buildSourceMap,
      state.activeEditorTab,
      state.activeSourceMapIndex,
      state.hardwareBreakpoints,
      state.debugCursorAddress,
      state.sourceBreakpoints
    ),
    [
      state.activeEditorTab,
      state.activeSourceMapIndex,
      state.buildSourceMap,
      state.debugCursorAddress,
      state.hardwareBreakpoints,
      state.sourceBreakpoints
    ]
  );

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const shouldPoll =
      state.debugSessionActive
      && state.debugStatus === 'Running';
    if (!shouldPoll) {
      softwareDebugPollInFlightRef.current = false;
      return undefined;
    }

    const timerId = window.setInterval(() => {
      if (softwareDebugPollInFlightRef.current) return;
      softwareDebugPollInFlightRef.current = true;
      void invokeDebugCommand('pollBreakpointStop')
        .finally(() => {
          softwareDebugPollInFlightRef.current = false;
        });
    }, 25);

    return () => {
      window.clearInterval(timerId);
    };
  }, [state.debugSessionActive, state.debugStatus, state.project.debug.simulator]);

  useEffect(() => {
    if (!state.projectPath) return undefined;

    void refreshFlashPorts(stateRef.current, dispatch, 'poll', flashAutoConnectionTestInFlightRef);
    const timerId = window.setInterval(() => {
      void refreshFlashPorts(stateRef.current, dispatch, 'poll', flashAutoConnectionTestInFlightRef);
    }, 2000);

    return () => {
      window.clearInterval(timerId);
    };
  }, [state.projectPath]);

  useEffect(() => {
    hkCCompletionDefines = state.project.defines;
    hkCCompletionIncludeFiles = collectProjectIncludeCompletionFiles(state);
    hkCCompletionProjectSymbols = functionEntries.map((entry) => entry.label);
    const structContext = parseHkCStructContext(Object.values(state.editorFiles).map((file) => file.value));
    hkCCompletionStructMembers = structContext.structMembers;
    hkCCompletionStructVariables = structContext.structVariables;
  }, [functionEntries, state.editorFiles, state.project, state.project.files, state.project.includePaths, state.sdkHeaderConfig]);

  useEffect(() => {
    void loadSdkHeaderConfig(dispatch);
  }, []);

  useEffect(() => {
    document.title = '\u822a\u987aC\u4ee3\u7801\u7f16\u8bd1\u5668';
  }, []);

  useEffect(() => {
    const colors = getWindowChromeColors(state.interfaceSettings.theme);
    void window.hkIde?.setWindowTheme(colors.backgroundColor, colors.symbolColor);
  }, [state.interfaceSettings.theme]);

  useEffect(() => {
    if (!window.hkIde?.onExternalProjectOpen) return undefined;
    return window.hkIde.onExternalProjectOpen((result) => {
      dispatch({
        type: 'project-loaded',
        projectPath: result.projectPath,
        projectName: result.project.name,
        projectFiles: result.project.files,
        project: result.project
      });
      void loadProjectEditorFiles(result.projectPath, result.project.files, dispatch);
    });
  }, []);

  useEffect(() => {
    if (!window.hkIde?.onFlashProgress) return undefined;
    return window.hkIde.onFlashProgress((progress) => {
      const statusKey = normalizeFlashProgressStatusKey(progress.phase);
      dispatch({
        type: 'flash-progress',
        written: progress.written,
        total: progress.total,
        percent: progress.percent,
        statusKey
      });
    });
  }, []);

  useEffect(() => {
    const progress = state.flashProgress;
    if (!progress?.dialogOpen) return undefined;
    if (progress.phase !== 'completed' && progress.phase !== 'failed' && progress.phase !== 'cancelled') return undefined;
    const timer = window.setTimeout(() => {
      dispatch({ type: 'flash-progress-dismissed' });
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [state.flashProgress]);

  useEffect(() => {
    registerHkMonacoLanguages();
    applyEditorMarkers(editorRef.current, editorMarkers);
    sourceMapDecorationIdsRef.current = applySourceMapDecorations(
      editorRef.current,
      sourceMapDecorationIdsRef.current,
      sourceMapDecorations
    );
  }, [editorMarkers, sourceMapDecorations]);

  useEffect(() => {
    const reveal = state.pendingEditorReveal;
    if (!reveal || reveal.tabId !== state.activeEditorTab) return;

    editorRef.current?.revealLineInCenter(reveal.line);
    editorRef.current?.setPosition({
      lineNumber: reveal.line,
      column: Math.max(1, reveal.column ?? 1)
    });
    editorRef.current?.focus();
  }, [state.activeEditorTab, state.pendingEditorReveal]);

  useEffect(() => {
    if (!state.kunWorkspace.open || state.kunWorkspace.serviceBaseUrl || !window.hkIde?.getKunLocalServiceLaunch) {
      return;
    }

    let canceled = false;
    void window.hkIde.getKunLocalServiceLaunch().then((result) => {
      if (canceled || !result.ok) return;
      dispatch({
        type: 'kun-workspace-service-linked',
        launch: {
          baseUrl: result.value.baseUrl,
          entry: result.value.entry
        }
      });
    }).catch(() => {
      // Runtime smoke windows do not register main-process IPC handlers.
    });

    return () => {
      canceled = true;
    };
  }, [state.kunWorkspace.open, state.kunWorkspace.serviceBaseUrl]);

  const handleCommand = (commandId: CommandId): void => {
    const commandState = getToolbarCommandState(commandId, state);
    if (!commandState.enabled) {
      dispatch({ type: 'append-log', line: `[command] ${commandState.reason}` });
      return;
    }

    if (commandId === 'save') {
      dispatch({ type: 'run-command', commandId });
      void saveActiveFileOrProject(state, currentProject, dispatch);
    }

    if (commandId === 'build-project') {
      dispatch({ type: 'run-command', commandId });
      void buildCurrentProject(state, dispatch);
    }

    if (commandId === 'compile-current-file') {
      dispatch({ type: 'run-command', commandId });
      void buildCurrentProject(state, dispatch, { currentFileOnly: true });
      return;
    }

    if (commandId === 'target-options') {
      targetOptionsSnapshotRef.current = structuredClone(state.project);
      setMenuDialog({
        title: state.interfaceSettings.language === 'zh-CN'
          ? `\u9879\u76ee\u9009\u9879\u8bbe\u7f6e - ${state.projectName}`
          : `Project Options - ${state.projectName}`,
        message: '',
        kind: 'target-options'
      });
      return;
    }

    if (commandId === 'flash-download') {
      dispatch({ type: 'run-command', commandId });
      void programCurrentProject(state, dispatch);
      return;
    }

    if (commandId === 'start-debug') {
      const debugActive = stateRef.current.debugSessionActive;
      if (!debugActive) {
        dispatch({ type: 'run-command', commandId });
      }
      void invokeDebugCommand(debugActive ? 'exit' : 'enter');
      return;
    }

    if (commandId === 'open-ai') {
      dispatch({ type: 'run-command', commandId });
      void openKunAiWindow(dispatch);
      return;
    }

    if (commandId !== 'save' && commandId !== 'build-project') {
      dispatch({ type: 'run-command', commandId });
    }
  };

  const handleMenu = (item: string, event: MouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    setActiveMenu(activeMenu?.name === item ? null : { name: item, left: rect.left, top: rect.bottom });
  };

  const openProjectContextMenu = (
    event: MouseEvent<HTMLElement>,
    items: ProjectContextMenuItem[]
  ): void => {
    event.preventDefault();
    event.stopPropagation();
    setActiveMenu(null);
    setProjectContextMenu({ left: event.clientX, top: event.clientY, items });
  };

  const openOutputContextMenu = (event: MouseEvent<HTMLElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    setActiveMenu(null);
    setProjectContextMenu(null);
    setOutputContextMenu({ left: event.clientX, top: event.clientY });
  };

  const clearOutputWindow = (): void => {
    setOutputContextMenu(null);
    dispatch({ type: 'select-bottom-panel', panelId: visibleBottomPanel });
    dispatch({ type: 'clear-active-panel' });
  };

  const selectOutputWindowText = (): void => {
    setOutputContextMenu(null);
    selectElementContents(outputPanelRef.current);
  };

  const copyOutputWindowText = (): void => {
    setOutputContextMenu(null);
    const selectedText = window.getSelection()?.toString() ?? '';
    const text = selectedText || getActivePanelText({ ...stateRef.current, activeBottomPanel: visibleBottomPanel });
    void writeClipboardText(text);
  };

  const handleOutputPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const shortcut = shortcutFromKeyboardEvent(event.nativeEvent);
    if (shortcut === 'Ctrl+L') {
      event.preventDefault();
      event.stopPropagation();
      clearOutputWindow();
      return;
    }
    if (shortcut === 'Ctrl+A') {
      event.preventDefault();
      event.stopPropagation();
      selectOutputWindowText();
      return;
    }
    if (shortcut === 'Ctrl+C') {
      event.preventDefault();
      event.stopPropagation();
      copyOutputWindowText();
    }
  };

  const runProjectContextAction = (item: ProjectContextMenuItem): void => {
    if (item.disabled) return;
    setProjectContextMenu(null);
    item.onSelect();
  };

  const openProjectInputDialog = (
    title: string,
    message: string,
    inputLabel: string,
    initialValue: string,
    onConfirm: (value: string) => void
  ): void => {
    setProjectActionDialog({
      title,
      message,
      inputLabel,
      value: initialValue,
      confirmLabel: isChinese ? '\u786e\u5b9a' : 'OK',
      onConfirm
    });
  };

  const openProjectConfirmDialog = (
    title: string,
    message: string,
    confirmLabel: string,
    onConfirm: () => void
  ): void => {
    setProjectActionDialog({
      title,
      message,
      value: '',
      confirmLabel,
      danger: true,
      onConfirm
    });
  };

  const openProjectInfoDialog = (
    title: string,
    message: string
  ): void => {
    setProjectActionDialog({
      title,
      message,
      value: '',
      confirmLabel: isChinese ? '\u786e\u5b9a' : 'OK',
      onConfirm: () => undefined
    });
  };

  const getFolderContextItems = (group: ProjectTreeGroup): ProjectContextMenuItem[] => [
    {
      id: 'folder-create',
      label: isChinese ? '\u521b\u5efa\u5b50\u6587\u4ef6\u5939' : 'Create Sub Folder',
      icon: FolderPlus,
      disabled: !state.projectPath,
      onSelect: () => {
        const parentPath = group.id === 'root' ? 'src' : group.id;
        openProjectInputDialog(
          isChinese ? '\u521b\u5efa\u5b50\u6587\u4ef6\u5939' : 'Create Sub Folder',
          isChinese ? `\u5728 ${parentPath} \u4e0b\u521b\u5efa\u6587\u4ef6\u5939\u3002` : `Create a folder under ${parentPath}.`,
          isChinese ? '\u6587\u4ef6\u5939\u8def\u5f84' : 'Folder path',
          `${parentPath}/new_folder`,
          (folderPath) => void createProjectSubFolder(state, folderPath, dispatch)
        );
      }
    },
    {
      id: 'folder-add-new-c',
      label: isChinese ? '\u6dfb\u52a0\u65b0 C \u6587\u4ef6' : 'Add New C File',
      icon: FilePlus,
      onSelect: () => {
        const folderPath = group.id === 'root' ? 'src' : group.id;
        openProjectInputDialog(
          isChinese ? '\u6dfb\u52a0\u65b0 C \u6587\u4ef6' : 'Add New C File',
          isChinese ? `\u5728 ${folderPath} \u4e0b\u521b\u5efa C \u6e90\u6587\u4ef6\u3002` : `Create a C source file under ${folderPath}.`,
          isChinese ? 'C \u6587\u4ef6\u8def\u5f84' : 'C file path',
          `${folderPath}/new_file.c`,
          (filePath) => void addProjectCFileInFolder(state, filePath, dispatch)
        );
      }
    },
    {
      id: 'folder-add-external-c',
      label: isChinese ? '\u6dfb\u52a0\u5916\u90e8 C \u6587\u4ef6' : 'Add External C File',
      icon: Upload,
      disabled: !state.projectPath,
      onSelect: () => void addExternalCFileToFolder(state, group.id, dispatch)
    },
    {
      id: 'folder-delete',
      label: isChinese ? '\u5220\u9664\u6587\u4ef6\u5939' : 'Delete Folder',
      icon: Trash2,
      disabled: !state.projectPath || group.id === 'root',
      onSelect: () => openProjectConfirmDialog(
        isChinese ? '\u5220\u9664\u6587\u4ef6\u5939' : 'Delete Folder',
        isChinese ? `\u5220\u9664 ${group.id} \u53ca\u5176\u4e2d\u6240\u6709\u9879\u76ee\u6587\u4ef6\uff1f` : `Delete ${group.id} and all project files inside it?`,
        isChinese ? '\u5220\u9664' : 'Delete',
        () => void deleteProjectFolder(state, group.id, dispatch)
      )
    }
  ];

  const getCFileContextItems = (file: ProjectTreeFile): ProjectContextMenuItem[] => [
    {
      id: 'file-rename',
      label: isChinese ? '\u91cd\u547d\u540d\u6587\u4ef6' : 'Rename File',
      icon: Pencil,
      onSelect: () => openProjectInputDialog(
        isChinese ? '\u91cd\u547d\u540d\u6587\u4ef6' : 'Rename File',
        isChinese ? `\u5728\u5f53\u524d\u9879\u76ee\u4e2d\u91cd\u547d\u540d ${file.path}\u3002` : `Rename ${file.path} inside the current project.`,
        isChinese ? '\u65b0\u9879\u76ee\u8def\u5f84' : 'New project path',
        file.path,
        (nextPath) => void renameProjectFileByPath(state, file.path, nextPath, dispatch)
      )
    },
    {
      id: 'file-set-main',
      label: isChinese ? '\u8bbe\u4e3a\u4e3b\u6e90\u6587\u4ef6' : 'Set as Main Source',
      icon: CheckCircle2,
      disabled: file.type !== 'c',
      onSelect: () => void setProjectFileAsMainByPath(state, file.path, dispatch)
    },
    {
      id: 'file-properties',
      label: isChinese ? '\u5c5e\u6027...' : 'Properties...',
      icon: Info,
      onSelect: () => {
        dispatch({ type: 'project-file-properties-selected', path: file.path });
        openProjectInfoDialog(
          isChinese ? '\u6587\u4ef6\u5c5e\u6027' : 'File Properties',
          isChinese
            ? `${file.path}\n\u7c7b\u578b: ${file.type.toUpperCase()}\n\u89d2\u8272: ${file.role}`
            : `${file.path}\nType: ${file.type.toUpperCase()}\nRole: ${file.role}`
        );
      }
    },
    {
      id: 'file-delete',
      label: isChinese ? '\u5220\u9664\u6587\u4ef6' : 'Delete File',
      icon: Trash2,
      onSelect: () => openProjectConfirmDialog(
        isChinese ? '\u5220\u9664\u6587\u4ef6' : 'Delete File',
        isChinese ? `\u4ece\u78c1\u76d8\u548c\u9879\u76ee\u4e2d\u5220\u9664 ${file.path}\uff1f` : `Delete ${file.path} from disk and from the project?`,
        isChinese ? '\u5220\u9664' : 'Delete',
        () => void removeProjectFileByPath(state, file.path, dispatch)
      )
    },
    {
      id: 'file-toggle-headers',
      label: state.projectTreeIncludedHeaders[file.path] === false
        ? (isChinese ? '\u663e\u793a\u5305\u542b\u7684 .h \u6587\u4ef6' : 'Show Included .h Files')
        : (isChinese ? '\u9690\u85cf\u5305\u542b\u7684 .h \u6587\u4ef6' : 'Hide Included .h Files'),
      icon: FileText,
      onSelect: () => dispatch({ type: 'project-tree-included-headers-toggled', path: file.path })
    }
  ];

  const getEditorTabContextItems = (tabId: string): ProjectContextMenuItem[] => {
    const file = state.editorFiles[tabId];
    const tabIds = Object.keys(state.editorFiles);

    return [
      {
        id: 'tab-close',
        label: isChinese ? '\u5173\u95ed' : 'Close',
        icon: X,
        disabled: !file,
        onSelect: () => dispatch({ type: 'close-editor-tab', tabId })
      },
      {
        id: 'tab-close-others',
        label: isChinese ? '\u5173\u95ed\u5176\u4ed6' : 'Close All But This',
        icon: X,
        disabled: !file || tabIds.length <= 1,
        onSelect: () => {
          for (const candidate of tabIds.filter((candidateTabId) => candidateTabId !== tabId)) {
            dispatch({ type: 'close-editor-tab', tabId: candidate });
          }
        }
      },
      {
        id: 'tab-close-all',
        label: isChinese ? '\u5168\u90e8\u5173\u95ed' : 'Close All',
        icon: X,
        disabled: tabIds.length === 0,
        onSelect: () => {
          for (const candidate of tabIds) {
            dispatch({ type: 'close-editor-tab', tabId: candidate });
          }
        }
      },
      {
        id: 'tab-copy-full-path',
        label: isChinese ? '\u590d\u5236\u5b8c\u6574\u8def\u5f84' : 'Copy Full Path',
        icon: Copy,
        disabled: !file,
        onSelect: () => {
          if (file) void copyTextToClipboard(resolveEditorFileFullPath(state, file.path), dispatch);
        }
      },
      {
        id: 'tab-open-containing-folder',
        label: isChinese ? '\u6253\u5f00\u6240\u5728\u6587\u4ef6\u5939' : 'Open Containing Folder',
        icon: FolderOpen,
        disabled: !file || !state.projectPath,
        onSelect: () => {
          if (file) void showEditorFileInFolder(state, file.path, dispatch);
        }
      },
      {
        id: 'tab-new-horizontal-group',
        label: isChinese ? '\u65b0\u5efa\u6c34\u5e73\u6807\u7b7e\u7ec4' : 'New Horizontal Tab Group',
        icon: FileText,
        onSelect: () => dispatch({ type: 'append-log', line: '[editor] Horizontal tab group layout is not implemented yet.' })
      },
      {
        id: 'tab-new-vertical-group',
        label: isChinese ? '\u65b0\u5efa\u5782\u76f4\u6807\u7b7e\u7ec4' : 'New Vertical Tab Group',
        icon: FileText,
        onSelect: () => dispatch({ type: 'append-log', line: '[editor] Vertical tab group layout is not implemented yet.' })
      }
    ];
  };

  const handleMenuItem = (item: MainMenuPopupItem): void => {
    setActiveMenu(null);

    if (isDebugWindowMenuItem(item.id) && !stateRef.current.debugSessionActive) {
      dispatch({ type: 'append-log', line: '[debug] Start Debug before opening debug windows.' });
      return;
    }

    const findModeByItem: Partial<Record<string, FindDialogMode>> = {
      'editor-find': 'find',
      'editor-replace': 'replace',
      'editor-find-in-files': 'find-in-files'
    };
    const findMode = findModeByItem[item.id];
    if (findMode) {
      setFindDialogMode(findMode);
      return;
    }

    if (item.id === 'editor-find-next' || item.id === 'editor-find-previous') {
      const direction: 1 | -1 = item.id === 'editor-find-next' ? 1 : -1;
      if (findDialogApiRef.current) {
        findDialogApiRef.current.reveal(direction);
        return;
      }
      if (lastFindQueryRef.current) {
        pendingFindDirectionRef.current = direction;
      }
      setFindDialogMode((current) => current ?? 'find');
      return;
    }

    if (item.commandId) {
      handleCommand(item.commandId);
      return;
    }

    if (item.id === 'file-new') {
      openProjectInputDialog(
        state.interfaceSettings.language === 'zh-CN' ? '\u65b0\u5efa\u6587\u4ef6' : 'New File',
        state.interfaceSettings.language === 'zh-CN'
          ? '\u521b\u5efa\u65b0\u7684\u9879\u76ee\u6e90\u6587\u4ef6\u3002'
          : 'Create a new project source file.',
        state.interfaceSettings.language === 'zh-CN' ? '\u9879\u76ee\u6587\u4ef6\u8def\u5f84' : 'Project file path',
        'src/new_file.c',
        (filePath) => void addProjectFile(state, filePath, dispatch)
      );
      return;
    }

    if (item.id === 'file-open') {
      void openProject(dispatch);
      return;
    }

    if (item.id === 'file-close') {
      dispatch({ type: 'close-editor-tab', tabId: state.activeEditorTab });
      return;
    }

    if (item.id === 'file-save-all') {
      void saveAllProjectFiles(state, currentProject, dispatch);
      return;
    }

    if (item.id === 'file-save-as') {
      void saveProjectAs(state, dispatch);
      return;
    }

    if (item.id === 'file-exit') {
      void window.hkIde?.closeApp();
      return;
    }

    if (item.id.startsWith('editor-')) {
      handleEditorMenuAction(item.id, editorRef.current, dispatch);
      if (item.id === 'editor-interface-settings') {
        setMenuDialog({
          title: item.label,
          message: state.interfaceSettings.language === 'zh-CN'
            ? '\u7f16\u8f91\u5668\u5916\u89c2\u548c\u7a97\u53e3\u754c\u9762\u8bbe\u7f6e\u3002'
            : 'Editor appearance and window chrome settings.',
          kind: 'interface-settings'
        });
      }
      return;
    }

    if (item.id === 'view-status-bar') {
      dispatch({ type: 'ui-chrome-toggled', target: 'statusBar' });
      return;
    }

    if (item.id === 'view-file-toolbar') {
      dispatch({ type: 'ui-chrome-toggled', target: 'fileToolbar' });
      return;
    }

    if (item.id === 'view-build-toolbar') {
      dispatch({ type: 'ui-chrome-toggled', target: 'buildToolbar' });
      return;
    }

    if (item.id.startsWith('view-') && item.dockWindowId) {
      const windowId = item.dockWindowId as DockWindowId;
      const isOpen = stateRef.current.dockWindows[windowId]?.open ?? false;

      if (isOpen) {
        dispatch({ type: 'dock-window-closed', windowId });
        if (item.panelId && stateRef.current.activeBottomPanel === item.panelId) {
          dispatch({ type: 'select-bottom-panel', panelId: 'output' });
        }
        return;
      }

      if (item.sectionId) {
        dispatch({ type: 'activate-section', sectionId: item.sectionId });
      }
      if (item.panelId) {
        dispatch({ type: 'select-bottom-panel', panelId: item.panelId });
        dispatch({ type: 'dock-window-opened', windowId: 'output' });
      }
      dispatch({ type: 'dock-window-opened', windowId });
      return;
    }

    if (item.id === 'project-new-project') {
      setProjectActionDialog({
        title: isChinese ? '\u65b0\u5efa\u7a7a\u5de5\u7a0b' : 'New Empty Project',
        message: isChinese ? '\u5f53\u524d\u7f16\u8bd1\u5668\u9ed8\u8ba4\u76ee\u6807\uff1aHK64S8101\u3002\u521b\u5efa\u6700\u5c0f main.c \u548c\u5bc4\u5b58\u5668\u5934\u6587\u4ef6\u3002LED \u7b49\u793a\u4f8b\u8bf7\u4ece\u201c\u9879\u76ee\u793a\u4f8b\u201d\u5355\u72ec\u6253\u5f00\u3002' : 'Current compiler target: HK64S8101. Create a minimal main.c and register header. Open LED samples separately from Project Examples.',
        inputLabel: isChinese ? '\u9879\u76ee\u540d\u79f0' : 'Project name',
        value: 'HK64S8101_Project',
        confirmLabel: isChinese ? '\u521b\u5efa' : 'Create',
        onConfirm: (projectName) => void createProject(projectName, dispatch, 'HK64S8101')
      });
      return;
    }

    if (item.id === 'project-open-project') {
      void openProject(dispatch);
      return;
    }

    if (item.id === 'project-open-example') {
      void openExampleProject(dispatch);
      return;
    }

    if (item.id.startsWith('example:')) {
      void openExampleProject(dispatch, item.id.slice('example:'.length));
      return;
    }

    if (item.id === 'project-close-project') {
      dispatch({ type: 'project-closed' });
      return;
    }

    if (item.id === 'writer-reset') {
      void resetCurrentTarget(state, dispatch, 'power');
      return;
    }

    if (item.id === 'debug-reset') {
      void resetCurrentTarget(state, dispatch, 'software');
      return;
    }

    if (item.id === 'writer-option') {
      setMenuDialog({
        title: state.interfaceSettings.language === 'zh-CN' ? '\u9009\u9879\u5b57' : 'Option Bytes',
        message: '',
        kind: 'option-bytes'
      });
      return;
    }

    if (item.id === 'writer-offline-download') {
      dispatch({ type: 'activate-section', sectionId: 'flash' });
      void programCurrentProjectOffline(state, dispatch);
      return;
    }

    if (item.id === 'writer-tool-config') {
      setMenuDialog({
        title: item.label,
        message: state.interfaceSettings.language === 'zh-CN'
          ? '\u5f53\u524d HK64S8x \u9879\u76ee\u7684\u4e32\u53e3\u70e7\u5f55\u5de5\u5177\u914d\u7f6e\u3002'
          : 'Serial writer configuration for the active HK64S8x project.',
        kind: 'writer-config'
      });
      void refreshFlashPorts(state, dispatch, 'manual');
      return;
    }

    if (item.id === 'debug-run') {
      void invokeDebugCommand('run');
      return;
    }

    if (item.id === 'debug-stop') {
      void invokeDebugCommand('stop');
      return;
    }

    if (item.id === 'debug-step') {
      void invokeDebugCommand('step');
      return;
    }

    if (item.id === 'debug-step-over') {
      void invokeDebugCommand('stepOver');
      return;
    }

    if (item.id === 'debug-run-to-cursor') {
      void runHardwareDebugToCursor(stateRef, dispatch);
      return;
    }

    if (item.id === 'debug-toggle-breakpoint') {
      void toggleHardwareBreakpointAtCursor(stateRef, dispatch);
      return;
    }

    if (item.id === 'debug-breakpoint-list') {
      setMenuDialog({
        title: item.label,
        message: state.interfaceSettings.language === 'zh-CN'
          ? '\u5f53\u524d\u8c03\u8bd5\u65ad\u70b9\u5217\u8868\uff08\u8f6f\u4ef6\u591a\u65ad\u70b9 / \u786c\u4ef6\u5355\u65ad\u70b9\uff09\u3002'
          : 'Active debug breakpoints (software multi-BP / hardware single-BP).',
        kind: 'breakpoint-list'
      });
      return;
    }

    if (item.id === 'debug-clear-breakpoints') {
      void invokeDebugCommand('clearAllBreakpoints')
        .then((ok) => {
          if (ok) dispatch({ type: 'source-breakpoints-cleared' });
        });
      return;
    }

    if (item.id === 'tools-ai-settings') {
      setMenuDialog({
        title: item.label,
        message: state.interfaceSettings.language === 'zh-CN'
          ? 'Kun AI \u672c\u5730\u670d\u52a1\u548c\u81ea\u52a8\u5316\u8bbe\u7f6e\u3002'
          : 'Kun AI local service and automation settings.',
        kind: 'ai-settings'
      });
      return;
    }

    if (item.id === 'tools-shared-c-header') {
      setMenuDialog({
        title: item.label,
        message: state.interfaceSettings.language === 'zh-CN'
          ? '\u8bbe\u7f6e\u6240\u6709 .c \u6587\u4ef6\u4f7f\u7528\u7684\u5916\u90e8 .h \u8def\u5f84\u3002\u6bcf\u4e2a .c \u4ecd\u9700\u5199 #include \u8bed\u53e5\u3002'
          : 'Choose the external .h file directory used to resolve #include statements in each .c file.',
        kind: 'shared-c-header'
      });
      return;
    }

    if (item.id === 'tools-test-mode') {
      setMenuDialog({
        title: item.label,
        message: '',
        kind: 'test-mode'
      });
      return;
    }

    if (item.id === 'help-user-manual') {
      dispatch({ type: 'dock-window-opened', windowId: 'project' });
      void openUserManualHelp(item.label, state.interfaceSettings.language, setMenuDialog, dispatch);
      return;
    }

    if (item.id === 'help-check-updates') {
      setUpdateCheckProgress(0);
      setUpdateCheckStage('');
      setMenuDialog({
        title: item.label,
        message: '',
        kind: 'updates'
      });
      return;
    }

    if (item.id === 'help-about') {
      void showAboutSystemHelp(state.interfaceSettings.language, state.project.target.mcu, setMenuDialog, dispatch);
      return;
    }

    if (item.sectionId) {
      dispatch({ type: 'activate-section', sectionId: item.sectionId });
    }

    if (item.panelId) {
      dispatch({ type: 'select-bottom-panel', panelId: item.panelId });
    }

    if (item.dockWindowId) {
      dispatch({ type: 'dock-window-opened', windowId: item.dockWindowId as DockWindowId });
    }

    if (item.sectionId || item.panelId || item.dockWindowId) {
      return;
    }

    setMenuDialog({
      title: item.label,
      message: state.interfaceSettings.language === 'zh-CN'
        ? `${item.label} \u5df2\u5728\u5f53\u524d IDE \u83dc\u5355\u4e2d\u63d0\u4f9b\u3002`
        : `${item.label} is available from this IDE menu.`
    });
  };

  const checkUpdatesFromDialog = (): void => {
    if (!menuDialog || menuDialog.kind !== 'updates' || updateCheckBusy) return;
    const isChinese = state.interfaceSettings.language === 'zh-CN';
    setUpdateCheckBusy(true);
    setUpdateCheckProgress(8);
    setUpdateCheckStage(isChinese ? '\u6b63\u5728\u51c6\u5907\u68c0\u67e5...' : 'Preparing update check...');
    setMenuDialog({
      ...menuDialog,
      message: isChinese ? '\u6b63\u5728\u68c0\u67e5\u53d1\u5e03\u7248\u672c...' : 'Checking available releases...',
      updateInfo: undefined
    });
    void checkUpdatesHelp(
      menuDialog.title,
      state.interfaceSettings.language,
      setMenuDialog,
      dispatch,
      (progress, stage) => {
        setUpdateCheckProgress(progress);
        setUpdateCheckStage(stage);
      }
    )
      .finally(() => setUpdateCheckBusy(false));
  };

  useEffect(() => {
    const handleWindowKeyDown = (event: globalThis.KeyboardEvent): void => {
      const shortcut = shortcutFromKeyboardEvent(event);
      if (!shortcut) return;

      if (shortcut === 'F4' || shortcut === 'Shift+F4') {
        const diagnostics = stateRef.current.buildDiagnostics;
        if (diagnostics.length === 0) return;
        event.preventDefault();
        const delta = shortcut === 'F4' ? 1 : -1;
        const current = activeDiagnosticIndexRef.current;
        const next =
          ((current + delta) % diagnostics.length + diagnostics.length) % diagnostics.length;
        activeDiagnosticIndexRef.current = next;
        dispatch({ type: 'go-to-diagnostic', diagnosticIndex: next });
        return;
      }

      if ((shortcut === 'Ctrl+F' || shortcut === 'Ctrl+H' || shortcut === 'Ctrl+Shift+F') && isMonacoKeyboardTarget(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        setFindDialogMode(
          shortcut === 'Ctrl+H' ? 'replace' : shortcut === 'Ctrl+Shift+F' ? 'find-in-files' : 'find'
        );
        return;
      }

      if (shortcut === 'F3' || shortcut === 'Shift+F3') {
        event.preventDefault();
        event.stopPropagation();
        const direction: 1 | -1 = shortcut === 'F3' ? 1 : -1;
        if (findDialogApiRef.current) {
          findDialogApiRef.current.reveal(direction);
          return;
        }
        if (lastFindQueryRef.current) {
          pendingFindDirectionRef.current = direction;
        }
        setFindDialogMode((current) => current ?? 'find');
        return;
      }

      if (isEditableKeyboardTarget(event.target) && isEditorOwnedShortcut(shortcut) && shortcut !== 'Ctrl+S') {
        return;
      }

      const item = findMainMenuShortcutItem(
        shortcut,
        stateRef.current.interfaceSettings.menuShortcuts,
        stateRef.current.interfaceSettings.language
      );
      if (!item) return;

      event.preventDefault();
      setActiveMenu(null);
      setProjectContextMenu(null);
      setOutputContextMenu(null);
      handleMenuItem(item);
    };

    window.addEventListener('keydown', handleWindowKeyDown, true);
    return () => window.removeEventListener('keydown', handleWindowKeyDown, true);
  });

  const handleKeilToolAction = (item: KeilToolbarItem): void => {
    if (item.commandId) {
      handleCommand(item.commandId);
      return;
    }

    if (item.id === 'new-file') {
      openProjectInputDialog(
        state.interfaceSettings.language === 'zh-CN' ? '\u65b0\u5efa\u6587\u4ef6' : 'New File',
        state.interfaceSettings.language === 'zh-CN'
          ? '\u521b\u5efa\u65b0\u7684\u9879\u76ee\u6e90\u6587\u4ef6\u3002'
          : 'Create a new project source file.',
        state.interfaceSettings.language === 'zh-CN' ? '\u9879\u76ee\u6587\u4ef6\u8def\u5f84' : 'Project file path',
        'src/new_file.c',
        (filePath) => void addProjectFile(state, filePath, dispatch)
      );
      return;
    }

    if (item.id === 'open-file') {
      void openProject(dispatch);
      return;
    }

    if (item.id === 'find' || item.id === 'replace') {
      setFindDialogMode(item.id);
      return;
    }

    if (['undo', 'redo', 'cut', 'copy', 'paste'].includes(item.id)) {
      handleEditorMenuAction(`editor-${item.id}`, editorRef.current, dispatch);
      return;
    }

    if (item.id === 'save-all') {
      void saveAllProjectFiles(state, currentProject, dispatch);
      return;
    }

    if (item.id === 'toggle-status-bar') {
      dispatch({ type: 'ui-chrome-toggled', target: 'statusBar' });
      return;
    }

    if (item.id === 'toggle-file-toolbar') {
      dispatch({ type: 'ui-chrome-toggled', target: 'fileToolbar' });
      return;
    }

    if (item.id === 'toggle-build-toolbar') {
      dispatch({ type: 'ui-chrome-toggled', target: 'buildToolbar' });
      return;
    }

    if (item.id === 'toggle-project') {
      dispatch({ type: 'activate-section', sectionId: 'explorer' });
      dispatch({ type: 'dock-window-opened', windowId: 'project' });
      return;
    }

    if (item.id === 'toggle-output') {
      dispatch({ type: 'dock-window-opened', windowId: 'output' });
      dispatch({ type: 'select-bottom-panel', panelId: 'output' });
      return;
    }

    if (item.id === 'run-debug') {
      void invokeDebugCommand('run');
      return;
    }

    if (item.id === 'step-debug') {
      void invokeDebugCommand('step');
      return;
    }

    if (item.id === 'step-over-debug') {
      void invokeDebugCommand('stepOver');
      return;
    }

    if (item.id === 'stop-debug') {
      void invokeDebugCommand('stop');
      return;
    }

    if (item.id === 'writer-option') {
      setMenuDialog({
        title: state.interfaceSettings.language === 'zh-CN' ? '\u9009\u9879\u5b57' : 'Option Bytes',
        message: '',
        kind: 'option-bytes'
      });
      return;
    }

    dispatch({ type: 'append-log', line: `[ui] ${item.label} is not wired yet.` });
  };

  const handleDiagnosticClick = (diagnostic: BuildDiagnosticInfo, index: number): void => {
    void (async () => {
      const currentState = stateRef.current;
      if (!currentState.projectPath) {
        dispatch({ type: 'go-to-diagnostic', diagnosticIndex: index });
        return;
      }

      const target = await resolveSourceMapEditorTarget(
        {
          projectPath: currentState.projectPath,
          sourceName: diagnostic.sourceName,
          editorFiles: currentState.editorFiles,
          projectPaths: currentState.projectFiles.map((file) => file.path)
        },
        async (projectPath, sourceName) => {
          const result = await window.hkIde?.readProjectFile(projectPath, sourceName);
          if (!result) {
            return {
              ok: false,
              code: 'PROJECT_FILE_SERVICE_UNAVAILABLE',
              message: 'Project file service is unavailable.'
            };
          }
          if (!result.ok) {
            return {
              ok: false,
              code: result.error.code,
              message: result.error.message
            };
          }
          return { ok: true, content: result.value.content };
        }
      );

      if (!target.ok) {
        dispatch({ type: 'append-log', line: `[diagnostic] ${target.code}: ${target.message}` });
        return;
      }

      if (target.file) {
        dispatch({ type: 'editor-file-opened', file: target.file });
      }
      dispatch({ type: 'go-to-diagnostic', diagnosticIndex: index });
    })();
  };

  const panelActions = {
    dispatch,
    onRefreshFlashPorts: () => {
      void refreshFlashPorts(stateRef.current, dispatch, 'manual');
    },
    onTestFlashConnection: () => {
      void testCurrentFlashConnection(state, dispatch);
    },
    onSelectFlashPort: (portPath: string) => {
      void selectFlashPort(state, portPath, dispatch);
    },
    onResetTarget: () => {
      void resetCurrentTarget(state, dispatch, 'power');
    },
    onProgramOffline: () => {
      void programCurrentProjectOffline(state, dispatch);
    },
    onProgramMtp: () => {
      void programCurrentProject(state, dispatch);
    },
    onReadOption: () => {
      void readTargetOption(state, dispatch);
    },
    onWriteOption: () => {
      void writeTargetOption(state, dispatch);
    },
    onOptionBitToggle: (register: OptionRegister, bit: string, enabled: boolean) => {
      updateOptionBit(state, register, bit, enabled, dispatch);
    },
    onDebugEnter: () => {
      void invokeDebugCommand('enter');
    },
    onDebugRun: () => {
      void invokeDebugCommand('run');
    },
    onDebugStep: () => {
      void invokeDebugCommand('step');
    },
    onDebugRefreshState: () => {
      void invokeDebugCommand('refreshState');
    },
    onDebugStop: () => {
      void invokeDebugCommand('stop');
    },
    onDebugExit: () => {
      void invokeDebugCommand('exit');
    },
    onDebugSetBreakpoint: () => {
      void setHardwareBreakpointFromInput(stateRef, dispatch);
    },
    onDebugClearBreakpoint: () => {
      void runHardwareDebugCommand(stateRef, 'clearBreakpoint', dispatch)
        .then((ok) => {
          if (ok) dispatch({ type: 'source-breakpoints-cleared' });
        });
    },
    onDebugEnableBreakpointAt: (address: number) => {
      void runHardwareDebugCommand(stateRef, 'setBreakpoint', dispatch, address)
        .then((ok) => {
          if (ok) dispatch({ type: 'source-breakpoint-enabled', address });
        });
    },
    onDebugDisableBreakpointAt: (address: number) => {
      void runHardwareDebugCommand(stateRef, 'clearBreakpoint', dispatch, address)
        .then((ok) => {
          if (ok) dispatch({ type: 'source-breakpoint-disabled', address });
        });
    },
    onDebugClearAllBreakpoints: () => {
      void runHardwareDebugCommand(stateRef, 'clearAllBreakpoints', dispatch)
        .then((ok) => {
          if (ok) dispatch({ type: 'source-breakpoints-cleared' });
        });
    },
    onDebugClearBreakpointAt: (address: number) => {
      void runHardwareDebugCommand(stateRef, 'clearBreakpoint', dispatch, address)
        .then((ok) => {
          if (ok) dispatch({ type: 'source-breakpoint-cleared', address });
        });
    },
    onRevealBreakpointAddress: (address: number) => {
      const sourceMapIndex = state.buildSourceMap.findIndex(
        (entry) => (entry.address & 0xffff) === (address & 0xffff)
      );
      if (sourceMapIndex < 0) {
        dispatch({
          type: 'append-log',
          line: `[debug] No source mapping for breakpoint ${formatDebugAddress(address)}.`
        });
        return;
      }
      dispatch({ type: 'go-to-source-map-entry', sourceMapIndex });
    },
    onDebugPollBreakpointStop: () => {
      void invokeDebugCommand('pollBreakpointStop');
    },
    onDebugBreakpointInputChange: (value: string) => {
      dispatch({ type: 'debug-breakpoint-input-changed', value });
    },
    onCopyDebugMemory: (title: string, baseAddress: number, bytes: number[]) => {
      void writeClipboardText(formatDebugMemoryDump(title, baseAddress, bytes));
    },
    onClearFlashLog: () => {
      dispatch({ type: 'select-bottom-panel', panelId: 'flash' });
      dispatch({ type: 'clear-active-panel' });
    },
    onCopyFlashLog: () => {
      void writeClipboardText(state.flashLogLines.join('\n'));
    },
    onSaveFlashLog: () => {
      void saveFlashLogWithDialog(state.flashLogLines.join('\n'), dispatch);
    },
    onFlashLogFilterChange: (filter: FlashLogFilter) => {
      dispatch({ type: 'flash-log-filter-changed', filter });
    },
    onRunTestWindow: () => {
      void runActiveTestWindow(state, dispatch);
    },
    onSelectTestWindow: (windowId: TestWindowId) => {
      dispatch({ type: 'select-test-window', windowId });
    },
    onTestWriterSettingsChange: (patch: { writerIteration?: number; wordCount?: number }) => {
      dispatch({ type: 'test-writer-settings-updated', ...patch });
    },
    onSelectSourceMapEntry: (sourceMapIndex: number) => {
      void navigateToSourceMapEntry(state, sourceMapIndex, dispatch);
    },
    onApplyKunPreview: () => {
      void applyKunPreview(state, dispatch);
    },
    onRejectKunPreview: () => {
      dispatch({ type: 'kun-preview-rejected' });
    },
    onTargetOptionsChange: (patch: TargetOptionsPatch) => {
      dispatch({ type: 'target-options-updated', patch });
    },
    onSelectTargetOptionsTab: (tabId: TargetOptionsTabId) => {
      dispatch({ type: 'select-target-options-tab', tabId });
    },
    onSaveTargetOptions: () => {
      void saveTargetOptions(state, dispatch);
    },
    onBrowseIncludeDirectory: () => {
      void browseIncludeDirectory(stateRef.current, dispatch);
    },
    onInterfaceSettingsChange: (patch: Partial<InterfaceSettingsState>) => {
      dispatch({ type: 'interface-settings-updated', patch });
    },
    onSelectInterfaceSettingsTab: (tabId: InterfaceSettingsTabId) => {
      dispatch({ type: 'select-interface-settings-tab', tabId });
    },
    onBrowseSdkHeaderPath: () => {
      void browseSdkHeaderPath(dispatch);
    },
    onResetSdkHeaderPath: () => {
      void resetSdkHeaderPath(dispatch);
    },
    onShowSdkHeaderInFolder: () => {
      void showSdkHeaderInFolder(dispatch);
    },
    onFindMatchSelect: async (path: string, line: number, column: number) => {
      const currentState = stateRef.current;
      const normalizedPath = path.replace(/\\/g, '/');
      const tabId = findEditorTabIdByPath(currentState.editorFiles, normalizedPath);
      if (tabId) {
        dispatch({ type: 'editor-symbol-selected', tabId, line, column });
        return;
      }

      const projectFile = currentState.projectFiles.find((file) => file.path.replace(/\\/g, '/') === normalizedPath);
      if (!projectFile || !currentState.projectPath) {
        dispatch({ type: 'append-log', line: `[find] ${normalizedPath}:${line}:${column} is not open in the editor.` });
        return;
      }

      const result = await window.hkIde?.readProjectFile(currentState.projectPath, normalizedPath);
      if (!result) return;
      if (!result.ok) {
        dispatch({ type: 'append-log', line: `[find] ${result.error.code}: ${result.error.message}` });
        return;
      }

      const openedTabId = createEditorTabId(
        normalizedPath,
        currentState.projectFiles.map((file) => file.path)
      );
      dispatch({
        type: 'editor-file-opened',
        file: {
          tabId: openedTabId,
          path: result.value.filePath,
          language: projectFile.type === 'asm' ? 'asm' : 'c',
          value: result.value.content
        }
      });
      dispatch({ type: 'editor-symbol-selected', tabId: openedTabId, line, column });
    },
    onOpenFindResult: (index: number) => {
      const match = stateRef.current.findResults[index];
      if (!match) return;
      dispatch({ type: 'find-result-selected', index });
      void (async () => {
        const currentState = stateRef.current;
        const normalizedPath = match.path.replace(/\\/g, '/');
        const tabId = findEditorTabIdByPath(currentState.editorFiles, normalizedPath);
        if (tabId) {
          dispatch({ type: 'editor-symbol-selected', tabId, line: match.line, column: match.column });
          return;
        }
        const projectFile = currentState.projectFiles.find((file) => file.path.replace(/\\/g, '/') === normalizedPath);
        if (!projectFile || !currentState.projectPath) return;
        const result = await window.hkIde?.readProjectFile(currentState.projectPath, normalizedPath);
        if (!result?.ok) return;
        const openedTabId = createEditorTabId(
          normalizedPath,
          currentState.projectFiles.map((file) => file.path)
        );
        dispatch({
          type: 'editor-file-opened',
          file: {
            tabId: openedTabId,
            path: result.value.filePath,
            language: projectFile.type === 'asm' ? 'asm' : 'c',
            value: result.value.content
          }
        });
        dispatch({ type: 'editor-symbol-selected', tabId: openedTabId, line: match.line, column: match.column });
      })();
    }
  };
  const replaceFindMatches = (matches: FindMatch[], replacement: string): void => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const activeFile = stateRef.current.editorFiles[stateRef.current.activeEditorTab];
    if (!editor || !model || !activeFile || matches.length === 0) return;
    const activePath = activeFile.path.replace(/\\/g, '/');
    const edits = matches
      .filter((match) => match.path.replace(/\\/g, '/') === activePath)
      .map((match) => ({
        range: new monaco.Range(match.line, match.column, match.line, match.column + match.length),
        text: replacement,
        forceMoveMarkers: true
      }));
    if (edits.length === 0) return;
    editor.executeEdits('hk-find-replace', edits);
  };
  const visibleBottomPanel =
    state.activeBottomPanel === 'flash'
      ? 'output'
      : isDebugBottomPanelId(state.activeBottomPanel) && !state.dockWindows[state.activeBottomPanel].open
      ? 'output'
      : state.activeBottomPanel;
  const useKeilPanelBody = visibleBottomPanel === 'find' || isDebugBottomPanelId(visibleBottomPanel);

  return (
    <main
      className="app-shell"
      style={shellStyle}
    >
      <header className="app-titlebar">
        <span className="app-titlebar-icon" aria-hidden="true">
          <AppBrandIcon />
        </span>
        <span>{'\u822a\u987aC\u4ee3\u7801\u7f16\u8bd1\u5668'}</span>
      </header>
      <nav className="menu-bar" aria-label="Main menu">
        {menuItems.map((item) => (
          <button
            key={item}
            className={activeMenu?.name === item ? 'active' : ''}
            onClick={(event) => handleMenu(item, event)}
          >
            {item}
          </button>
        ))}
      </nav>
      {activeMenu ? (
        <MenuPopup
          popup={activeMenuPopup!}
          anchor={{ left: activeMenu.left, top: activeMenu.top }}
          examples={exampleEntries}
          checkedItems={getViewCheckedItems(state)}
          onSelect={handleMenuItem}
          onClose={() => setActiveMenu(null)}
        />
      ) : null}
      {projectContextMenu ? (
        <ProjectContextMenu
          menu={projectContextMenu}
          onSelect={runProjectContextAction}
          onClose={() => setProjectContextMenu(null)}
        />
      ) : null}
      {outputContextMenu ? (
        <OutputContextMenu
          menu={outputContextMenu}
          isChinese={isChinese}
          onClear={clearOutputWindow}
          onSelectAll={selectOutputWindowText}
          onCopy={copyOutputWindowText}
          onClose={() => setOutputContextMenu(null)}
        />
      ) : null}
      {projectActionDialog ? (
        <ProjectActionDialog
          dialog={projectActionDialog}
          isChinese={isChinese}
          onValueChange={(value) => setProjectActionDialog((current) => current ? { ...current, value } : current)}
          onSelectValueChange={(value) => setProjectActionDialog((current) => current ? { ...current, selectValue: value } : current)}
          onClose={() => setProjectActionDialog(null)}
          onConfirm={() => {
            const dialog = projectActionDialog;
            setProjectActionDialog(null);
            dialog.onConfirm(dialog.value.trim(), dialog.selectValue);
          }}
        />
      ) : null}
      {findDialogMode ? (
        <ProjectFindDialog
          mode={findDialogMode}
          state={state}
          pendingDirectionRef={pendingFindDirectionRef}
          lastQueryRef={lastFindQueryRef}
          apiRef={findDialogApiRef}
          onModeChange={setFindDialogMode}
          onSelectMatch={panelActions.onFindMatchSelect}
          onReplaceMatches={replaceFindMatches}
          onFindAllResults={({ query, matches, filesSearched }) => {
            dispatch({
              type: 'find-results-loaded',
              query,
              matches,
              filesSearched
            });
          }}
          onHelp={() =>
            void openUserManualHelp(
              state.interfaceSettings.language === 'zh-CN' ? '\u67e5\u627e\u5e2e\u52a9' : 'Find Help',
              state.interfaceSettings.language,
              setMenuDialog,
              dispatch
            )
          }
          onClose={() => setFindDialogMode(null)}
        />
      ) : null}
      {menuDialog ? (
        <WorkbenchDialog
          title={menuDialog.title}
          message={menuDialog.message}
          kind={menuDialog.kind}
          aboutInfo={menuDialog.aboutInfo}
          updateInfo={menuDialog.updateInfo}
          updatesBusy={updateCheckBusy}
          updateCheckProgress={updateCheckProgress}
          updateCheckStage={updateCheckStage}
          state={state}
          onDiagnosticClick={handleDiagnosticClick}
          panelActions={panelActions}
          onCheckUpdates={checkUpdatesFromDialog}
          onOpenExternalUrl={(url) => void openUpdateUrl(url, dispatch)}
          onClose={() => {
            if (menuDialog.kind === 'target-options' && targetOptionsSnapshotRef.current) {
              const snapshot = targetOptionsSnapshotRef.current;
              dispatch({
                type: 'target-options-updated',
                patch: {
                  target: snapshot.target,
                  build: snapshot.build,
                  debug: snapshot.debug,
                  flash: snapshot.flash,
                  includePaths: snapshot.includePaths,
                  defines: snapshot.defines
                }
              });
            }
            targetOptionsSnapshotRef.current = null;
            setUpdateCheckBusy(false);
            setUpdateCheckProgress(0);
            setUpdateCheckStage('');
            setMenuDialog(null);
          }}
          onAccept={() => {
            targetOptionsSnapshotRef.current = null;
            setMenuDialog(null);
          }}
        />
      ) : null}

      {state.flashProgress?.dialogOpen ? (
        <FlashProgressDialog
          progress={state.flashProgress}
          language={state.interfaceSettings.language}
          message={
            state.flashProgress.phase === 'completed' || state.flashProgress.phase === 'failed' || state.flashProgress.phase === 'cancelled'
              ? state.flashLogLines[0]?.replace(/^\[flash\]\s*/, '') ?? null
              : null
          }
          onCancel={() => void window.hkIde?.cancelFlash()}
          onClose={() => dispatch({ type: 'flash-progress-dismissed' })}
        />
      ) : null}

      <div
        className="keil-toolbar"
        aria-label="uVision toolbars"
        style={{ gridTemplateRows: `repeat(${toolbarRows.length}, 34px)` }}
      >
        {toolbarRows.map((row) => (
          <div className="keil-toolbar-row" key={row.id}>
            {row.groups.map((group) => (
              <div className="keil-toolbar-group" key={group.id}>
                {group.items.map((item) => (
                  <KeilToolbarButton
                    key={item.id}
                    item={item}
                    state={state}
                    editorSymbols={editorSymbols}
                    onAction={handleKeilToolAction}
                    onSelectSymbol={(symbol) => {
                      dispatch({
                        type: 'editor-symbol-selected',
                        tabId: state.activeEditorTab,
                        line: symbol.line
                      });
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>

      <section
        className={[
          'workbench',
          state.dockWindows.project.open ? '' : 'project-closed',
          state.dockWindows.registers.open ? 'registers-open' : ''
        ].filter(Boolean).join(' ')}
        style={{
          gridTemplateColumns: [
            state.dockWindows.project.open ? `${state.dockWindows.project.width}px` : null,
            'minmax(0, 1fr)',
            state.dockWindows.registers.open ? `${state.dockWindows.registers.width}px` : null
          ].filter(Boolean).join(' ')
        }}
      >
        {state.dockWindows.project.open ? (
          <DockWindowFrame
            className="project-pane"
            title={isChinese ? '\u9879\u76ee' : 'Project'}
            windowId="project"
            state={state}
            dispatch={dispatch}
            titleActions={(
              <button
                type="button"
                className="dock-title-menu-button"
                title={isChinese ? '\u9879\u76ee\u83dc\u5355' : 'Project menu'}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  setActiveMenu(null);
                  setProjectContextMenu({
                    left: rect.left,
                    top: rect.bottom,
                    items: getFolderContextItems({
                      id: 'root',
                      label: isChinese ? '\u9879\u76ee' : 'Project',
                      files: []
                    })
                  });
                }}
              >
                {'\u22ef'}
              </button>
            )}
          >
            <ProjectWorkspaceContent
              activeWorkspaceTab={state.activeProjectWorkspaceTab}
              activeTab={state.activeEditorTab}
              bookEntries={bookEntries}
              functionEntries={functionEntries}
              groups={treeGroups}
              isChinese={isChinese}
              projectName={state.projectName}
              expandedNodes={state.projectTreeExpanded}
              templateEntries={templateEntries}
              onToggleNode={(nodeId) => dispatch({ type: 'project-tree-node-toggled', nodeId })}
              onProjectContextMenu={(event) =>
                openProjectContextMenu(event, getFolderContextItems({
                  id: 'root',
                  label: isChinese ? '\u9879\u76ee' : 'Project',
                  files: []
                }))}
              onSelectBook={(entry) => {
                const tabId = entry.path ? findEditorTabIdByPath(state.editorFiles, entry.path) : null;
                if (tabId) dispatch({ type: 'select-editor-tab', tabId });
              }}
              onSelectFile={(file) => void openProjectTreeFile(state, file, dispatch)}
              onFolderContextMenu={(event, group) => openProjectContextMenu(event, getFolderContextItems(group))}
              onCFileContextMenu={(event, file) => openProjectContextMenu(event, getCFileContextItems(file))}
              onSelectFunction={(entry) =>
                dispatch({
                  type: 'editor-symbol-selected',
                  tabId: entry.tabId,
                  line: entry.line
                })
              }
              onSelectTemplate={(entry) =>
                dispatch({ type: 'append-log', line: `[template] ${entry.label} selected` })
              }
            />
            <div className="workspace-tabs">
              {workspaceTabs.map((tab) => (
                <button
                  key={tab.id}
                  className={tab.id === state.activeProjectWorkspaceTab ? 'active' : ''}
                  onClick={() =>
                    dispatch({
                      type: 'select-project-workspace-tab',
                      tabId: tab.id as ProjectWorkspaceTabId
                    })
                  }
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </DockWindowFrame>
        ) : null}

        <section className="editor-area">
          <div className="tab-bar">
            {Object.values(state.editorFiles).map((file) => (
              <button
                key={file.tabId}
                className={`tab ${state.activeEditorTab === file.tabId ? 'active' : ''}`}
                onClick={() => dispatch({ type: 'select-editor-tab', tabId: file.tabId })}
                onContextMenu={(event) => openProjectContextMenu(event, getEditorTabContextItems(file.tabId))}
              >
                {file.path.endsWith('.h') ? <FileText size={13} /> : <FileCode2 size={13} />}
                <span title={file.path}>
                  {file.dirty ? `${getEditorTabLabel(file.path)} *` : getEditorTabLabel(file.path)}
                </span>
                {file.tabId === state.activeEditorTab ? (
                  <X
                    size={12}
                    onClick={(event) => {
                      event.stopPropagation();
                      dispatch({ type: 'close-editor-tab', tabId: file.tabId });
                    }}
                  />
                ) : null}
              </button>
            ))}
          </div>

          <div className="editor-frame">
            <Editor
              key={state.activeEditorTab}
              height="100%"
              width="100%"
              language={activeEditor.language}
              value={activeEditor.value}
              theme={getMonacoThemeName(state.interfaceSettings.theme)}
              onChange={(value) => {
                dispatch({
                  type: 'editor-content-changed',
                  tabId: state.activeEditorTab,
                  value: value ?? ''
                });
              }}
              onMount={(editor) => {
                editorRef.current = editor;
                applyEditorMarkers(editor, editorMarkers);
                sourceMapDecorationIdsRef.current = applySourceMapDecorations(
                  editor,
                  sourceMapDecorationIdsRef.current,
                  sourceMapDecorations
                );
                const position = editor.getPosition();
                if (position) {
                  dispatch({
                    type: 'editor-cursor-changed',
                    line: position.lineNumber,
                    column: position.column
                  });
                }
                editor.onDidChangeCursorPosition((event) => {
                  dispatch({
                    type: 'editor-cursor-changed',
                    line: event.position.lineNumber,
                    column: event.position.column
                  });
                });
                editor.onMouseDown((event) => {
                  if (
                    event.target.type !== monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN &&
                    event.target.type !== monaco.editor.MouseTargetType.GUTTER_LINE_NUMBERS
                  ) {
                    return;
                  }
                  const line = event.target.position?.lineNumber;
                  if (!line) return;
                  void toggleHardwareBreakpointAtLine(stateRef, line, dispatch);
                });
              }}
              options={{
                minimap: { enabled: false },
                fontFamily: '"Cascadia Mono", Consolas, monospace',
                fontSize: state.interfaceSettings.fontSize,
                lineHeight: state.interfaceSettings.fontSize + 10,
                tabSize: state.interfaceSettings.tabSize,
                lineNumbers: 'on',
                glyphMargin: true,
                // Breakpoints use Monaco's glyph margin; reserve the next lane for the PC arrow.
                lineDecorationsWidth: 24,
                folding: false,
                renderLineHighlight: 'none',
                guides: {
                  indentation: false,
                  bracketPairs: false
                },
                scrollBeyondLastLine: false,
                overviewRulerBorder: false,
                hideCursorInOverviewRuler: true
              }}
            />
          </div>
        </section>

        {state.debugSessionActive && state.dockWindows.registers.open ? (
          <DockWindowFrame
            className="registers-dock"
            title={isChinese ? '\u5bc4\u5b58\u5668' : 'Registers'}
            windowId="registers"
            state={state}
            dispatch={dispatch}
          >
            <RegistersWindow state={state} registers={debugSfrRegisters} />
          </DockWindowFrame>
        ) : null}
      </section>

      {state.dockWindows.output.open ? (
        <DockWindowFrame
          className="bottom-panel"
          title={getBottomDockTitle(visibleBottomPanel, isChinese)}
            windowId="output"
            state={state}
            dispatch={dispatch}
            onClose={() => {
              if (isDebugBottomPanelId(visibleBottomPanel)) {
                dispatch({ type: 'dock-window-closed', windowId: visibleBottomPanel });
                dispatch({ type: 'select-bottom-panel', panelId: 'output' });
                return;
              }
              dispatch({ type: 'dock-window-closed', windowId: 'output' });
            }}
        >
          <div
            ref={outputPanelRef}
            className={`panel-body${useKeilPanelBody ? ' keil-panel-body' : ''}`}
            tabIndex={0}
            onContextMenu={openOutputContextMenu}
            onKeyDown={handleOutputPanelKeyDown}
          >
            {visibleBottomPanel === 'output' && state.buildStatus === 'SUCCESS' ? (
              <span className="success-badge">{isChinese ? '\u6210\u529f' : 'SUCCESS'}</span>
            ) : null}
            {visibleBottomPanel === 'output' && state.buildStatus === 'FAILED' ? (
              <span className="failure-badge">{isChinese ? '\u5931\u8d25' : 'FAILED'}</span>
            ) : null}
            {renderBottomPanel({ ...state, activeBottomPanel: visibleBottomPanel }, handleDiagnosticClick, panelActions)}
          </div>
          <div className="panel-tabs">
            {bottomTabs.map((tab) => (
              <button
                key={tab.id}
                className={visibleBottomPanel === tab.id ? 'active' : ''}
                onClick={() => dispatch({ type: 'select-bottom-panel', panelId: tab.id })}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </DockWindowFrame>
      ) : null}

      {state.kunWorkspace.open ? (
        <KunWorkspace
          state={state}
          onClose={() => dispatch({ type: 'kun-workspace-closed' })}
          onModeChange={(mode) => dispatch({ type: 'kun-workspace-mode-changed', mode })}
          onPromptChange={(prompt) => dispatch({ type: 'kun-workspace-prompt-changed', prompt })}
          onAutomationChange={(patch) => dispatch({ type: 'kun-workspace-automation-updated', patch })}
          onRunWorkflow={() => {
            void startKunWorkflow(state, dispatch);
          }}
          onOpenResultProject={(projectPath) => {
            void openProjectPath(projectPath, dispatch);
          }}
          onOpenResultProjectLocation={(projectPath) => {
            void openProjectLocationPath(projectPath, dispatch);
          }}
          onApprovalDecision={(decision) => {
            void decideKunWorkflowApproval(state, decision, dispatch);
          }}
        />
      ) : null}

      {state.uiChrome.statusBar ? (
      <footer className="status-bar">
        <span>{isChinese ? '\u8c03\u8bd5\u5668' : (state.debugStatus === 'Running' ? 'HK Debugger' : 'HK64S8x Debugger')}</span>
        <span>{state.projectName}</span>
        <span>{state.project.target.mcu}</span>
        <span>
          {state.flashDeviceInfo
            ? `Chip: ${state.flashDeviceInfo.chipLabel}  Ver: ${state.flashDeviceInfo.firmwareVersion}`
            : (isChinese ? '\u672a\u63e1\u624b' : 'No handshake')}
        </span>
        <span className={isSelectedFlashPortMissing(state) ? 'status-error' : undefined}>
          {statusValue('serial')}
        </span>
        <span>{statusValue('kun')}</span>
        <span>{statusValue('cursor')}</span>
        <span className="status-fill" />
        <span>R/W</span>
        <span>CAP</span>
        <span>NUM</span>
        <span>SCRL</span>
        <span>OVR</span>
      </footer>
      ) : null}

      {state.kunStatus === 'Opening native Kun AI window' ? (
        <div className="kun-launch-toast" role="status" aria-live="polite">
          <span className="kun-launch-spinner" />
          <span>{isChinese ? '\u6b63\u5728\u6253\u5f00 AI \u7f16\u7a0b\u7a97\u53e3...' : 'Opening AI programming window...'}</span>
        </div>
      ) : null}
    </main>
  );
}

function AppBrandIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" focusable="false" aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="3" />
      <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
      <path d="M14.8 9.2a4 4 0 1 0 0 5.6" />
    </svg>
  );
}

function KunWorkspace({
  state,
  onClose,
  onModeChange,
  onPromptChange,
  onAutomationChange,
  onRunWorkflow,
  onOpenResultProject,
  onOpenResultProjectLocation,
  onApprovalDecision
}: {
  state: WorkbenchState;
  onClose: () => void;
  onModeChange: (mode: KunWorkspaceMode) => void;
  onPromptChange: (prompt: string) => void;
  onAutomationChange: (
    patch: Partial<Pick<WorkbenchState['kunWorkspace'], 'autoOpenProject' | 'autoBuild' | 'autoFlash'>>
  ) => void;
  onRunWorkflow: () => void;
  onOpenResultProject: (projectPath: string) => void;
  onOpenResultProjectLocation: (projectPath: string) => void;
  onApprovalDecision: (decision: 'allow' | 'deny') => void;
}): JSX.Element {
  const workspace = state.kunWorkspace;
  const lastProjectPath = workspace.lastResult?.projectPath ?? '';

  return (
    <section className="kun-workspace" aria-label="Kun AI Workspace">
      <header className="kun-workspace-header">
        <div className="kun-workspace-title">
          <Bot size={18} />
          <div>
            <strong>Kun AI Workspace</strong>
            <span>{workspace.serviceStatus}</span>
          </div>
        </div>
        <div className="kun-workspace-header-actions">
          <span>{state.projectName}</span>
          <button className="panel-inline-button" onClick={onClose} title="Back to IDE">
            <X size={13} />
            <span>Back to IDE</span>
          </button>
        </div>
      </header>

      <div className="kun-workspace-body">
        <aside className="kun-workspace-sidebar">
          <div className="kun-workspace-mode" role="group" aria-label="Kun AI mode">
            <button
              className={workspace.mode === 'new-project' ? 'active' : ''}
              onClick={() => onModeChange('new-project')}
            >
              New Project
            </button>
            <button
              className={workspace.mode === 'modify-project' ? 'active' : ''}
              onClick={() => onModeChange('modify-project')}
            >
              Modify Project
            </button>
          </div>

          <div className="kun-workspace-field">
            <span>Target Project</span>
            <code>{workspace.targetProjectPath || state.projectName}</code>
          </div>

          <div className="kun-workspace-field">
            <span>Local Service</span>
            <code>{workspace.serviceBaseUrl || workspace.serviceStatus}</code>
            {workspace.serviceEntry ? <code>{workspace.serviceEntry}</code> : null}
          </div>

          <div className="kun-workspace-automation">
            <label>
              <input
                type="checkbox"
                checked={workspace.autoOpenProject}
                onChange={(event) => onAutomationChange({ autoOpenProject: event.currentTarget.checked })}
              />
              <span>Open project in IDE</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={workspace.autoBuild}
                onChange={(event) => onAutomationChange({ autoBuild: event.currentTarget.checked })}
              />
              <span>Auto build</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={workspace.autoFlash}
                onChange={(event) => onAutomationChange({ autoFlash: event.currentTarget.checked })}
              />
              <span>Auto flash</span>
            </label>
          </div>

          {workspace.approval ? (
            <div className="kun-workspace-approval">
              <span>Approval Required</span>
              <code>{workspace.approval.toolName}</code>
              {workspace.approval.summary ? <p>{workspace.approval.summary}</p> : null}
              {workspace.approval.changedFiles && workspace.approval.changedFiles.length > 0 ? (
                <div className="kun-workspace-approval-review">
                  <strong>Pending Changes</strong>
                  <div className="kun-workspace-approval-files">
                    {workspace.approval.changedFiles.map((file) => (
                      <span key={`${file.toolName}:${file.path}`}>{file.path}</span>
                    ))}
                  </div>
                  {workspace.approval.reviewDiff ? <pre>{workspace.approval.reviewDiff}</pre> : null}
                </div>
              ) : null}
              <div className="kun-workspace-approval-actions">
                <button className="panel-inline-button" onClick={() => onApprovalDecision('allow')}>
                  <span>Allow</span>
                </button>
                <button className="panel-inline-button" onClick={() => onApprovalDecision('deny')}>
                  <span>Deny</span>
                </button>
              </div>
            </div>
          ) : null}
        </aside>

        <main className="kun-workspace-main">
          <div className="kun-workspace-prompt">
            <textarea
              value={workspace.prompt}
              placeholder="Describe the project or modification Kun AI should implement."
              onChange={(event) => onPromptChange(event.currentTarget.value)}
            />
            <div className="kun-workspace-runbar">
              <span>{workspace.serviceBaseUrl || 'Local service linked after Kun-0.2.23 runtime startup.'}</span>
              <button className="panel-inline-button" title="Run Kun AI workflow" onClick={onRunWorkflow}>
                <Play size={13} />
                <span>Run Workflow</span>
              </button>
            </div>
          </div>

          <div className="kun-workspace-review" aria-label="Kun AI workflow changes">
            <div className="kun-workspace-review-head">
              <strong>Changed Files</strong>
              <div className="kun-workspace-review-actions">
                {lastProjectPath ? (
                  <>
                    <button
                      className="panel-inline-button"
                      title="Open generated project"
                      onClick={() => onOpenResultProject(lastProjectPath)}
                    >
                      <FolderOpen size={13} />
                      <span>{'\u6253\u5f00\u5de5\u7a0b'}</span>
                    </button>
                    <button
                      className="panel-inline-button"
                      title="Open generated project location"
                      onClick={() => onOpenResultProjectLocation(lastProjectPath)}
                    >
                      <Folder size={13} />
                      <span>{'\u6253\u5f00\u5de5\u7a0b\u4f4d\u7f6e'}</span>
                    </button>
                  </>
                ) : null}
                <span>{workspace.lastResult?.threadId ?? 'No completed workflow'}</span>
              </div>
            </div>
            {workspace.lastResult && workspace.lastResult.changedFiles.length > 0 ? (
              <div className="kun-workspace-review-body">
                <div className="kun-workspace-file-list">
                  {workspace.lastResult.changedFiles.map((file) => (
                    <div className="kun-workspace-file-row" key={`${file.toolName}:${file.path}`}>
                      <span>{file.path}</span>
                      <code>{file.toolName}</code>
                    </div>
                  ))}
                </div>
                <pre>{workspace.lastResult.reviewDiff || 'No inline diff was returned by Kun runtime.'}</pre>
              </div>
            ) : (
              <div className="kun-workspace-empty-review">
                <span>Run Workflow will collect Kun file-change results here after completion.</span>
              </div>
            )}
          </div>

          <div className="kun-workspace-tasks">
            {workspace.tasks.map((task) => (
              <div className={`kun-workspace-task ${task.status}`} key={task.id}>
                <span>{task.label}</span>
                <code>{task.status}</code>
              </div>
            ))}
          </div>
        </main>
      </div>
    </section>
  );
}

function MenuPopup({
  popup,
  anchor,
  examples,
  checkedItems,
  onSelect,
  onClose
}: {
  popup: ReturnType<typeof getMainMenuPopup>;
  anchor: { left: number; top: number };
  examples: ReturnType<typeof getProjectExampleEntries>;
  checkedItems: Record<string, boolean>;
  onSelect: (item: MainMenuPopupItem) => void;
  onClose: () => void;
}): JSX.Element {
  const items: MainMenuPopupItem[] = popup.id === 'Project'
    ? popup.items.flatMap((item) =>
        item.id === 'project-open-example'
          ? [
              item,
              ...examples.map((example) => ({
                id: `example:${example.id}`,
                label: example.label,
                icon: 'example',
                sectionId: 'explorer',
                panelId: 'output'
              }))
            ]
          : [item]
      )
    : popup.items;

  return (
    <div className="menu-overlay" style={{ top: anchor.top }} onClick={onClose}>
      <div
        className={`menu-popup ${popup.id === 'View' ? 'view-menu' : 'compact-menu'}`}
        role="menu"
        aria-label={`${popup.title} menu`}
        style={{ left: anchor.left, top: 0 }}
        onClick={(event) => event.stopPropagation()}
      >
        {items.map((item) => (
          <button key={item.id} role="menuitem" disabled={item.disabled} onClick={() => onSelect(item)}>
            <span
              className={item.checkable && checkedItems[item.id] ? 'menu-popup-state checked' : 'menu-popup-state'}
              aria-hidden="true"
            >
              {item.checkable && checkedItems[item.id] ? '\u2713' : ''}
            </span>
            <span className="menu-popup-icon" aria-hidden="true">
              <SolidIdeIcon iconId={item.icon} size={16} />
            </span>
            <span className="menu-popup-label">{item.label}</span>
            <span className="menu-popup-shortcut">{item.shortcut ?? ''}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ProjectContextMenu({
  menu,
  onSelect,
  onClose
}: {
  menu: ProjectContextMenuState;
  onSelect: (item: ProjectContextMenuItem) => void;
  onClose: () => void;
}): JSX.Element {
  return (
    <div className="project-context-overlay" onClick={onClose}>
      <div
        className="menu-popup compact-menu project-context-menu"
        role="menu"
        aria-label="Project context menu"
        style={{ left: menu.left, top: menu.top }}
        onClick={(event) => event.stopPropagation()}
      >
        {menu.items.map((item) => {
          const Icon = item.icon;
          return (
            <button key={item.id} role="menuitem" disabled={item.disabled} onClick={() => onSelect(item)}>
              <span className="menu-popup-state" aria-hidden="true" />
              <span className="menu-popup-icon" aria-hidden="true">
                <Icon size={13} />
              </span>
              <span className="menu-popup-label">{item.label}</span>
              <span className="menu-popup-shortcut" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function OutputContextMenu({
  menu,
  isChinese,
  onClear,
  onSelectAll,
  onCopy,
  onClose
}: {
  menu: OutputContextMenuState;
  isChinese: boolean;
  onClear: () => void;
  onSelectAll: () => void;
  onCopy: () => void;
  onClose: () => void;
}): JSX.Element {
  const items = [
    {
      id: 'clear',
      label: isChinese ? '\u6e05\u9664\u7a97\u53e3' : 'Clear Window',
      shortcut: 'Ctrl+L',
      icon: Trash2,
      onSelect: onClear
    },
    {
      id: 'select-all',
      label: isChinese ? '\u9009\u4e2d\u6240\u6709' : 'Select All',
      shortcut: 'Ctrl+A',
      icon: CheckCircle2,
      onSelect: onSelectAll
    },
    {
      id: 'copy',
      label: isChinese ? '\u590d\u5236\u5185\u5bb9' : 'Copy Content',
      shortcut: 'Ctrl+C',
      icon: Copy,
      onSelect: onCopy
    }
  ];

  return (
    <div className="project-context-overlay" onClick={onClose}>
      <div
        className="menu-popup compact-menu output-context-menu"
        role="menu"
        aria-label={isChinese ? '\u8f93\u51fa\u7a97\u53e3\u83dc\u5355' : 'Output window menu'}
        style={{ left: menu.left, top: menu.top }}
        onClick={(event) => event.stopPropagation()}
      >
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button key={item.id} role="menuitem" onClick={item.onSelect}>
              <span className="menu-popup-state" aria-hidden="true" />
              <span className="menu-popup-icon" aria-hidden="true">
                <Icon size={13} />
              </span>
              <span className="menu-popup-label">{item.label}</span>
              <span className="menu-popup-shortcut">{item.shortcut}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function normalizeFlashProgressStatusKey(
  phase: string
): NonNullable<FlashProgressState['statusKey']> {
  switch (phase) {
    case 'connecting':
    case 'programming':
    case 'verifying':
    case 'option':
    case 'resetting':
    case 'completed':
    case 'failed':
    case 'cancelled':
    case 'offline-erase':
    case 'offline-write':
    case 'offline-verify':
      return phase;
    default:
      return 'programming';
  }
}

function localizeFlashProgressStatus(
  statusKey: NonNullable<FlashProgressState['statusKey']> | undefined,
  phase: FlashProgressState['phase'],
  language: InterfaceLanguage
): string {
  const key = statusKey ?? (phase === 'verifying' ? 'verifying' : phase === 'completed' ? 'completed' : phase === 'failed' ? 'failed' : 'programming');
  if (language !== 'zh-CN') {
    const en: Record<string, string> = {
      connecting: 'Connecting...',
      programming: 'Programming...',
      verifying: 'Verifying...',
      option: 'Writing OPTION...',
      resetting: 'Resetting target...',
      completed: 'Programming complete!',
      failed: 'Programming failed!',
      cancelled: 'Programming cancelled.',
      'offline-erase': 'Offline erase...',
      'offline-write': 'Offline download...',
      'offline-verify': 'Offline verify...'
    };
    return en[key] ?? 'Programming...';
  }
  const zh: Record<string, string> = {
    connecting: '\u6b63\u5728\u8fde\u63a5\u8bbe\u5907...',
    programming: '\u6b63\u5728\u70e7\u5f55...',
    verifying: '\u6b63\u5728\u6821\u9a8c...',
    option: '\u6b63\u5728\u70e7\u5f55 OPTION...',
    resetting: '\u6b63\u5728\u590d\u4f4d\u8bbe\u5907...',
    completed: '\u70e7\u5f55\u5b8c\u6210!',
    failed: '\u70e7\u5f55\u5931\u8d25!',
    cancelled: '\u5df2\u53d6\u6d88\u70e7\u5f55\u3002',
    'offline-erase': '\u6b63\u5728\u79bb\u7ebf\u64e6\u9664...',
    'offline-write': '\u6b63\u5728\u79bb\u7ebf\u4e0b\u8f7d\u4ee3\u7801...',
    'offline-verify': '\u6b63\u5728\u79bb\u7ebf\u6821\u9a8c...'
  };
  return zh[key] ?? '\u6b63\u5728\u70e7\u5f55...';
}

function formatFlashTransferSummary(progress: FlashProgressState, language: InterfaceLanguage): string | null {
  if (progress.elapsedMs === undefined && progress.throughputBytesPerSecond === undefined) return null;
  const parts: string[] = [];
  if (progress.elapsedMs !== undefined) {
    parts.push(
      language === 'zh-CN'
        ? `\u8017\u65f6 ${formatElapsedTime(progress.elapsedMs)}`
        : `Elapsed ${formatElapsedTime(progress.elapsedMs)}`
    );
  }
  if (progress.throughputBytesPerSecond !== undefined) {
    parts.push(
      language === 'zh-CN'
        ? `\u901f\u5ea6 ${formatThroughput(progress.throughputBytesPerSecond)}`
        : `Speed ${formatThroughput(progress.throughputBytesPerSecond)}`
    );
  }
  return parts.join('  ');
}

function formatElapsedTime(elapsedMs: number): string {
  if (elapsedMs < 1000) return `${Math.max(0, Math.round(elapsedMs))} ms`;
  return `${(elapsedMs / 1000).toFixed(2)} s`;
}

function formatThroughput(bytesPerSecond: number): string {
  const safeRate = Math.max(0, bytesPerSecond);
  if (safeRate >= 1024 * 1024) return `${(safeRate / (1024 * 1024)).toFixed(2)} MB/s`;
  if (safeRate >= 1024) return `${(safeRate / 1024).toFixed(2)} KB/s`;
  return `${safeRate.toFixed(2)} B/s`;
}

function FlashProgressDialog({
  progress,
  language,
  message,
  onCancel,
  onClose
}: {
  progress: FlashProgressState;
  language: InterfaceLanguage;
  message: string | null;
  onCancel: () => void;
  onClose: () => void;
}): JSX.Element {
  const [cancelRequested, setCancelRequested] = useState(false);
  useEffect(() => {
    if (progress.statusKey === 'connecting') setCancelRequested(false);
  }, [progress.statusKey]);
  const isChinese = language === 'zh-CN';
  const status = localizeFlashProgressStatus(progress.statusKey, progress.phase, language);
  const title = isChinese ? '\u70e7\u5f55\u8fdb\u5ea6' : 'Flash Progress';
  const percentLabel = `${Math.max(0, Math.min(100, progress.percent))}%`;
  const detail =
    progress.total > 0
      ? `${progress.written}/${progress.total} (${percentLabel})`
      : percentLabel;
  const transferSummary = formatFlashTransferSummary(progress, language);
  const canClose =
    progress.phase === 'completed' ||
    progress.phase === 'failed' ||
    progress.phase === 'cancelled' ||
    progress.statusKey === 'completed' ||
    progress.statusKey === 'failed' ||
    progress.statusKey === 'cancelled';
  const canCancel = !canClose && !cancelRequested;

  return (
    <div
      className="dialog-overlay flash-progress-overlay"
      role="presentation"
      onClick={canClose ? onClose : undefined}
    >
      <div
        className={`workbench-dialog flash-progress-dialog flash-progress-dialog-${progress.phase}`}
        role="dialog"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="dialog-header">
          <strong>{title}</strong>
          {canClose ? (
            <button className="panel-inline-button" onClick={onClose} title={isChinese ? '\u5173\u95ed' : 'Close'}>
              <span>{isChinese ? '\u5173\u95ed' : 'Close'}</span>
            </button>
          ) : (
            <button
              className="panel-inline-button"
              disabled={!canCancel}
              onClick={() => {
                setCancelRequested(true);
                onCancel();
              }}
              title={isChinese ? '\u53d6\u6d88\u70e7\u5f55' : 'Cancel flash'}
            >
              <span>{cancelRequested ? (isChinese ? '\u6b63\u5728\u53d6\u6d88...' : 'Cancelling...') : (isChinese ? '\u53d6\u6d88\u70e7\u5f55' : 'Cancel')}</span>
            </button>
          )}
        </header>
        <div className="dialog-content flash-progress-dialog-body">
          <p className={`flash-progress-status flash-progress-status-${progress.phase}`}>{status}</p>
          <div className="flash-progress-track flash-progress-track-dialog">
            <div
              className="flash-progress-fill"
              style={{ width: `${Math.max(0, Math.min(100, progress.percent))}%` }}
            />
          </div>
          <div className="flash-progress-dialog-meta">
            <span>{detail}</span>
            <span>{percentLabel}</span>
          </div>
          {transferSummary ? <p className="flash-progress-message">{transferSummary}</p> : null}
          {message ? <p className="flash-progress-message">{message}</p> : null}
        </div>
      </div>
    </div>
  );
}

function ProjectActionDialog({
  dialog,
  isChinese,
  onValueChange,
  onSelectValueChange,
  onConfirm,
  onClose
}: {
  dialog: ProjectActionDialogState;
  isChinese: boolean;
  onValueChange: (value: string) => void;
  onSelectValueChange: (value: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}): JSX.Element {
  return (
    <div className="dialog-overlay" role="presentation" onClick={onClose}>
      <section
        className="workbench-dialog project-action-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={dialog.title}
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <strong>{dialog.title}</strong>
          <button title={isChinese ? '\u5173\u95ed' : 'Close'} onClick={onClose}>
            <X size={15} />
          </button>
        </header>
        <div className="dialog-content">
          <p>{dialog.message}</p>
          {dialog.inputLabel ? (
            <label className="project-action-field">
              <span>{dialog.inputLabel}</span>
              <input
                autoFocus
                value={dialog.value}
                onChange={(event) => onValueChange(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') onConfirm();
                  if (event.key === 'Escape') onClose();
                }}
              />
            </label>
          ) : null}
          {dialog.selectLabel && dialog.selectOptions ? (
            <label className="project-action-field">
              <span>{dialog.selectLabel}</span>
              <select value={dialog.selectValue} onChange={(event) => onSelectValueChange(event.currentTarget.value)}>
                {dialog.selectOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
          ) : null}
        </div>
        <footer>
          <button className="panel-inline-button" onClick={onClose}>
            <span>{isChinese ? '\u53d6\u6d88' : 'Cancel'}</span>
          </button>
          <button
            className={`panel-inline-button ${dialog.danger ? 'danger' : 'primary'}`}
            disabled={Boolean(dialog.inputLabel) && !dialog.value.trim()}
            onClick={onConfirm}
          >
            <span>{dialog.confirmLabel}</span>
          </button>
        </footer>
      </section>
    </div>
  );
}

function DockWindowFrame({
  className,
  title,
  windowId,
  state,
  dispatch,
  titleActions,
  onClose,
  children
}: {
  className: string;
  title: string;
  windowId: DockWindowId;
  state: WorkbenchState;
  dispatch: Dispatch<WorkbenchAction>;
  titleActions?: ReactNode;
  onClose?: () => void;
  children: ReactNode;
}): JSX.Element {
  const dockWindow = state.dockWindows[windowId];

  return (
    <section
      className={`dock-window docked-dock-window ${className}`}
      style={windowId === 'output' ? { height: dockWindow.height } : undefined}
    >
      <DockTitlebar
        title={title}
        windowId={windowId}
        state={state}
        dispatch={dispatch}
        titleActions={titleActions}
        onClose={onClose}
      />
      {children}
      {windowId === 'project' ? (
        <DockResizeHandle edge="right" windowId={windowId} state={state} dispatch={dispatch} />
      ) : null}
      {windowId === 'registers' ? (
        <DockResizeHandle edge="left" windowId={windowId} state={state} dispatch={dispatch} />
      ) : null}
      {windowId === 'output' ? (
        <DockResizeHandle edge="top" windowId={windowId} state={state} dispatch={dispatch} />
      ) : null}
    </section>
  );
}

function FloatingDockWindow({
  title,
  windowId,
  state,
  dispatch,
  children
}: {
  title: string;
  windowId: DockWindowId;
  state: WorkbenchState;
  dispatch: Dispatch<WorkbenchAction>;
  children: ReactNode;
}): JSX.Element {
  const dockWindow = state.dockWindows[windowId];
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; x: number; y: number } | null>(null);

  return (
    <section
      className={`dock-window floating-dock-window${
        windowId === 'registers' || windowId === 'memory' || windowId === 'variables'
          ? ' asm-debug-dock'
          : ''
      }`}
      style={{
        left: dockWindow.x,
        top: dockWindow.y,
        width: dockWindow.width,
        height: dockWindow.height
      }}
    >
      <DockTitlebar
        title={title}
        windowId={windowId}
        state={state}
        dispatch={dispatch}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            x: dockWindow.x,
            y: dockWindow.y
          };
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          dispatch({
            type: 'dock-window-moved',
            windowId,
            x: drag.x + event.clientX - drag.startX,
            y: drag.y + event.clientY - drag.startY
          });
        }}
        onPointerUp={(event) => {
          if (dragRef.current?.pointerId === event.pointerId) {
            dragRef.current = null;
          }
        }}
      />
      <div className="floating-dock-content">{children}</div>
      {(['top', 'right', 'bottom', 'left', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] as const).map((edge) => (
        <DockResizeHandle key={edge} edge={edge} windowId={windowId} state={state} dispatch={dispatch} floating />
      ))}
    </section>
  );
}

type ResizeEdge = 'top' | 'right' | 'bottom' | 'left' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

function DockResizeHandle({
  edge,
  windowId,
  state,
  dispatch,
  floating = false
}: {
  edge: ResizeEdge;
  windowId: DockWindowId;
  state: WorkbenchState;
  dispatch: Dispatch<WorkbenchAction>;
  floating?: boolean;
}): JSX.Element {
  const resizeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    width: number;
    height: number;
    x: number;
    y: number;
  } | null>(null);
  const dockWindow = state.dockWindows[windowId];

  return (
    <div
      className={`dock-resize-handle ${edge}`}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        resizeRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          width: dockWindow.width,
          height: dockWindow.height,
          x: dockWindow.x,
          y: dockWindow.y
        };
      }}
      onPointerMove={(event) => {
        const resize = resizeRef.current;
        if (!resize || resize.pointerId !== event.pointerId) return;

        const dx = event.clientX - resize.startX;
        const dy = event.clientY - resize.startY;
        const next = {
          width: resize.width,
          height: resize.height,
          x: resize.x,
          y: resize.y
        };

        if (edge.includes('right')) next.width = resize.width + dx;
        if (edge.includes('left')) {
          next.width = resize.width - dx;
          next.x = resize.x + dx;
        }
        if (edge.includes('bottom')) next.height = resize.height + dy;
        if (edge.includes('top')) {
          next.height = resize.height - dy;
          next.y = resize.y + dy;
        }

        dispatch({
          type: 'dock-window-resized',
          windowId,
          width: Math.round(next.width),
          height: Math.round(next.height)
        });
        if (floating && (edge.includes('left') || edge.includes('top'))) {
          dispatch({
            type: 'dock-window-moved',
            windowId,
            x: Math.round(next.x),
            y: Math.round(next.y)
          });
        }
      }}
      onPointerUp={(event) => {
        if (resizeRef.current?.pointerId === event.pointerId) {
          resizeRef.current = null;
        }
      }}
    />
  );
}

function DockTitlebar({
  title,
  windowId,
  state,
  dispatch,
  titleActions,
  onClose,
  onPointerDown,
  onPointerMove,
  onPointerUp
}: {
  title: string;
  windowId: DockWindowId;
  state: WorkbenchState;
  dispatch: Dispatch<WorkbenchAction>;
  titleActions?: ReactNode;
  onClose?: () => void;
  onPointerDown?: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerMove?: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerUp?: (event: PointerEvent<HTMLDivElement>) => void;
}): JSX.Element {
  const dockWindow = state.dockWindows[windowId];

  return (
    <header
      className="dock-titlebar"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <span className="dock-title">{title}</span>
      <div className="dock-title-actions">
        {titleActions}
        <button
          type="button"
          className={dockWindow.pinned ? 'active' : ''}
          title={dockWindow.pinned ? 'Unpin window' : 'Pin window'}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => dispatch({ type: 'dock-window-pin-toggled', windowId })}
        >
          <Pin size={13} />
        </button>
        <button
          type="button"
          title="Close window"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => {
            if (onClose) {
              onClose();
              return;
            }
            dispatch({ type: 'dock-window-closed', windowId });
          }}
        >
          <X size={13} />
        </button>
      </div>
    </header>
  );
}

function WorkbenchDialog({
  title,
  message,
  kind,
  aboutInfo,
  updateInfo,
  updatesBusy,
  updateCheckProgress,
  updateCheckStage,
  state,
  onDiagnosticClick,
  panelActions,
  onCheckUpdates,
  onOpenExternalUrl,
  onClose,
  onAccept
}: {
  title: string;
  message: string;
  kind?: MenuDialogKind;
  aboutInfo?: AppInfoView;
  updateInfo?: UpdateCheckInfo;
  updatesBusy?: boolean;
  updateCheckProgress: number;
  updateCheckStage: string;
  state: WorkbenchState;
  onDiagnosticClick: (diagnostic: BuildDiagnosticInfo, index: number) => void;
  panelActions: Parameters<typeof renderBottomPanel>[2];
  onCheckUpdates: () => void;
  onOpenExternalUrl: (url: string) => void;
  onClose: () => void;
  onAccept: () => void;
}): JSX.Element {
  return (
    <div className="dialog-overlay" role="presentation" onClick={onClose}>
      <section
        className={`workbench-dialog ${kind === 'target-options' ? 'target-options-dialog ' : ''}${
          kind === 'target-options' ||
          kind === 'option-bytes' ||
          kind === 'shared-c-header' ||
          kind === 'interface-settings' ||
          kind === 'manual' ||
          kind === 'test-mode' ||
          kind === 'writer-config' ||
          kind === 'breakpoint-list'
            ? 'secondary-panel-dialog'
            : ''
        }${kind === 'manual' ? ' manual-dialog' : ''}${kind === 'about' ? ' about-dialog' : ''}${kind === 'updates' ? ' update-dialog' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <strong>{title}</strong>
          <button title={state.interfaceSettings.language === 'zh-CN' ? '\u5173\u95ed' : 'Close'} onClick={onClose}>
            <X size={15} />
          </button>
        </header>
        <div className="dialog-content">
          {message && kind !== 'manual' ? <p>{message}</p> : null}
          {kind ? (
            <DialogDetails
              kind={kind}
              message={message}
              aboutInfo={aboutInfo}
              updateInfo={updateInfo}
              updatesBusy={updatesBusy}
              updateCheckProgress={updateCheckProgress}
              updateCheckStage={updateCheckStage}
              state={state}
              onDiagnosticClick={onDiagnosticClick}
              panelActions={panelActions}
              onOpenExternalUrl={onOpenExternalUrl}
            />
          ) : null}
        </div>
        <footer>
          {kind === 'target-options' || kind === 'writer-config' ? (
            <>
              {kind === 'target-options' ? (
                <button
                  className="panel-inline-button"
                  onClick={() => {
                    const defaults = createDefaultProject(state.projectName);
                    panelActions.onTargetOptionsChange({
                      target: defaults.target,
                      build: defaults.build,
                      debug: defaults.debug,
                      flash: defaults.flash,
                      includePaths: defaults.includePaths,
                      defines: defaults.defines
                    });
                  }}
                >
                  <RefreshCw size={13} />
                  <span>{state.interfaceSettings.language === 'zh-CN' ? '\u6062\u590d\u9ed8\u8ba4' : 'Defaults'}</span>
                </button>
              ) : null}
              <button className="panel-inline-button" onClick={onClose}>
                <span>{state.interfaceSettings.language === 'zh-CN' ? '\u53d6\u6d88' : 'Cancel'}</span>
              </button>
              <button
                className="panel-inline-button primary"
                onClick={() => {
                  panelActions.onSaveTargetOptions();
                  onAccept();
                }}
              >
                <Save size={13} />
                <span>{state.interfaceSettings.language === 'zh-CN' ? '\u786e\u5b9a' : 'OK'}</span>
              </button>
            </>
          ) : kind === 'updates' ? (
            <>
              <button
                className="panel-inline-button primary"
                disabled={updatesBusy}
                onClick={onCheckUpdates}
              >
                <RefreshCw size={13} className={updatesBusy ? 'update-spinner' : ''} />
                <span>
                  {updatesBusy
                    ? (state.interfaceSettings.language === 'zh-CN' ? '\u6b63\u5728\u68c0\u67e5' : 'Checking')
                    : (state.interfaceSettings.language === 'zh-CN' ? '\u68c0\u67e5\u66f4\u65b0' : 'Check for Updates')}
                </span>
              </button>
              <button className="panel-inline-button" onClick={onClose}>
                <span>{state.interfaceSettings.language === 'zh-CN' ? '\u5173\u95ed' : 'Close'}</span>
              </button>
            </>
          ) : (
            <button className="panel-inline-button" onClick={onClose}>
              <span>{state.interfaceSettings.language === 'zh-CN' ? '\u786e\u5b9a' : 'OK'}</span>
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}

function DialogDetails({
  kind,
  message,
  aboutInfo,
  updateInfo,
  updatesBusy,
  updateCheckProgress,
  updateCheckStage,
  state,
  onDiagnosticClick,
  panelActions,
  onOpenExternalUrl
}: {
  kind: MenuDialogKind;
  message: string;
  aboutInfo?: AppInfoView;
  updateInfo?: UpdateCheckInfo;
  updatesBusy?: boolean;
  updateCheckProgress: number;
  updateCheckStage: string;
  state: WorkbenchState;
  onDiagnosticClick: (diagnostic: BuildDiagnosticInfo, index: number) => void;
  panelActions: Parameters<typeof renderBottomPanel>[2];
  onOpenExternalUrl: (url: string) => void;
}): JSX.Element {
  if (kind === 'target-options') {
    return (
      <div className="dialog-panel-host">
        {renderBottomPanel({ ...state, activeBottomPanel: 'target-options' }, onDiagnosticClick, panelActions)}
      </div>
    );
  }

  if (kind === 'option-bytes') {
    return (
      <div className="dialog-panel-host">
        {renderBottomPanel({ ...state, activeBottomPanel: 'option' }, onDiagnosticClick, panelActions)}
      </div>
    );
  }

  if (kind === 'interface-settings') {
    return (
      <InterfaceConfigurationPanel
        state={state}
        onChange={panelActions.onInterfaceSettingsChange}
        onSelectTab={panelActions.onSelectInterfaceSettingsTab}
        panelActions={panelActions}
      />
    );
  }

  if (kind === 'shared-c-header') {
    return <SharedCHeaderPanel state={state} panelActions={panelActions} />;
  }

  if (kind === 'test-mode') {
    return (
      <div className="dialog-panel-host">
        {renderBottomPanel({ ...state, activeBottomPanel: 'test' }, onDiagnosticClick, panelActions)}
      </div>
    );
  }

  if (kind === 'writer-config') {
    const flash = state.project.flash;
    const portMode = flash.portMode ?? (flash.comPort ? 'manual' : 'auto');
    const parity = flash.parity ?? 'none';
    const stopBits = flash.stopBits ?? 1;

    return (
      <div className="writer-config-panel" aria-label="Flash Tool Configuration">
        <section className="writer-config-section">
          <h3>{state.interfaceSettings.language === 'zh-CN' ? '\u4e32\u53e3\u8bbe\u7f6e' : 'Serial Settings'}</h3>
          <div className="writer-config-grid">
            <label>
              <span>{state.interfaceSettings.language === 'zh-CN' ? 'COM \u6a21\u5f0f' : 'COM Mode'}</span>
              <div className="segmented-inline">
                <button
                  type="button"
                  className={portMode === 'auto' ? 'active' : ''}
                  onClick={() => {
                    panelActions.onTargetOptionsChange({ flash: { portMode: 'auto', comPort: '' } });
                    panelActions.onRefreshFlashPorts();
                  }}
                >
                  {state.interfaceSettings.language === 'zh-CN' ? '\u81ea\u52a8\u5237\u65b0' : 'Auto'}
                </button>
                <button
                  type="button"
                  className={portMode === 'manual' ? 'active' : ''}
                  onClick={() => panelActions.onTargetOptionsChange({ flash: { portMode: 'manual' } })}
                >
                  {state.interfaceSettings.language === 'zh-CN' ? '\u624b\u52a8' : 'Manual'}
                </button>
              </div>
            </label>
            <label>
              <span>COM</span>
              <select
                value={flash.comPort}
                onChange={(event) => {
                  panelActions.onTargetOptionsChange({ flash: { portMode: 'manual' } });
                  panelActions.onSelectFlashPort(event.currentTarget.value);
                }}
              >
                <option value="">{state.interfaceSettings.language === 'zh-CN' ? '\u81ea\u52a8' : 'Auto'}</option>
                {state.flashPorts.map((port) => (
                  <option key={port.path} value={port.path}>
                    {port.path}{port.manufacturer ? ` - ${port.manufacturer}` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{state.interfaceSettings.language === 'zh-CN' ? '\u624b\u52a8 COM' : 'Manual COM'}</span>
              <input
                value={flash.comPort}
                placeholder="COM7"
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: { portMode: 'manual', comPort: event.currentTarget.value }
                  })
                }
              />
            </label>
            <label>
              <span>{state.interfaceSettings.language === 'zh-CN' ? '\u6ce2\u7279\u7387' : 'Baud Rate'}</span>
              <input
                type="number"
                min={1200}
                max={921600}
                step={1200}
                value={flash.baudRate}
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: { baudRate: parseBaudRate(event.currentTarget.value, flash.baudRate) }
                  })
                }
              />
            </label>
            <label>
              <span>{state.interfaceSettings.language === 'zh-CN' ? '\u505c\u6b62\u4f4d' : 'Stop Bits'}</span>
              <select
                value={stopBits}
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: { stopBits: Number(event.currentTarget.value) as 1 | 2 }
                  })
                }
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
              </select>
            </label>
            <label>
              <span>{state.interfaceSettings.language === 'zh-CN' ? '\u6821\u9a8c' : 'Parity'}</span>
              <select
                value={parity}
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: { parity: event.currentTarget.value as NonNullable<HkProjectV2['flash']['parity']> }
                  })
                }
              >
                <option value="none">{state.interfaceSettings.language === 'zh-CN' ? '\u65e0' : 'None'}</option>
                <option value="even">{state.interfaceSettings.language === 'zh-CN' ? '\u5076\u6821\u9a8c' : 'Even'}</option>
                <option value="odd">{state.interfaceSettings.language === 'zh-CN' ? '\u5947\u6821\u9a8c' : 'Odd'}</option>
              </select>
            </label>
            <label>
              <span>{state.interfaceSettings.language === 'zh-CN' ? '\u8d85\u65f6 (ms)' : 'Timeout (ms)'}</span>
              <input
                type="number"
                min={50}
                max={30000}
                step={50}
                value={flash.timeoutMs ?? 300}
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: { timeoutMs: parseBoundedInt(event.currentTarget.value, flash.timeoutMs ?? 300, 50, 30000) }
                  })
                }
              />
            </label>
            <label>
              <span>{state.interfaceSettings.language === 'zh-CN' ? '\u91cd\u8bd5\u6b21\u6570' : 'Retry Count'}</span>
              <input
                type="number"
                min={0}
                max={20}
                step={1}
                value={flash.retryCount ?? 3}
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: { retryCount: parseBoundedInt(event.currentTarget.value, flash.retryCount ?? 3, 0, 20) }
                  })
                }
              />
            </label>
            <label className="writer-config-check">
              <input
                type="checkbox"
                checked={flash.programOptionAfterMtp}
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: { programOptionAfterMtp: event.currentTarget.checked }
                  })
                }
              />
              <span>{state.interfaceSettings.language === 'zh-CN' ? 'MTP \u540e\u5199\u5165 OPTION' : 'Program OPTION after MTP'}</span>
            </label>
            <label className="writer-config-check">
              <input
                type="checkbox"
                checked={Boolean(flash.requireHandshake)}
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: { requireHandshake: event.currentTarget.checked }
                  })
                }
              />
              <span>
                {state.interfaceSettings.language === 'zh-CN'
                  ? '\u672a\u63e1\u624b\u7981\u6b62 MTP \u4e0b\u8f7d'
                  : 'Require Connection Test before MTP'}
              </span>
            </label>
            <label className="writer-config-check">
              <input
                type="checkbox"
                checked={Boolean(flash.resetBeforeMtp)}
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: { resetBeforeMtp: event.currentTarget.checked }
                  })
                }
              />
              <span>
                {state.interfaceSettings.language === 'zh-CN'
                  ? 'MTP \u524d\u7535\u6e90\u590d\u4f4d'
                  : 'Power reset before MTP'}
              </span>
            </label>
            <label className="writer-config-check">
              <input
                type="checkbox"
                checked={flash.verifyAfterMtp !== false}
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: { verifyAfterMtp: event.currentTarget.checked }
                  })
                }
              />
              <span>
                {state.interfaceSettings.language === 'zh-CN'
                  ? '\u004d\u0054\u0050 \u5199\u5165\u540e\u8bfb\u56de\u6821\u9a8c'
                  : 'Verify MTP by read-back after programming'}
              </span>
            </label>
            <label className="writer-config-field">
              <span>
                {state.interfaceSettings.language === 'zh-CN'
                  ? '\u6784\u5efa\u8fc7\u671f\u7b56\u7565'
                  : 'Stale build policy'}
              </span>
              <select
                value={flash.staleBuildPolicy ?? 'block'}
                onChange={(event) =>
                  panelActions.onTargetOptionsChange({
                    flash: {
                      staleBuildPolicy: event.currentTarget.value === 'warn' ? 'warn' : 'block'
                    }
                  })
                }
              >
                <option value="block">
                  {state.interfaceSettings.language === 'zh-CN' ? '\u963b\u6b62\u4e0b\u8f7d' : 'Block download'}
                </option>
                <option value="warn">
                  {state.interfaceSettings.language === 'zh-CN' ? '\u8b66\u544a\u540e\u7ee7\u7eed' : 'Warn and continue'}
                </option>
              </select>
            </label>
          </div>
        </section>
        <section className="writer-config-section">
          <h3>{state.interfaceSettings.language === 'zh-CN' ? '\u4e32\u53e3\u68c0\u6d4b' : 'Serial Test'}</h3>
          <div className="writer-config-actions">
            <button className="panel-inline-button" onClick={panelActions.onRefreshFlashPorts}>
              <RefreshCw size={13} />
              <span>{state.interfaceSettings.language === 'zh-CN' ? '\u81ea\u52a8\u5237\u65b0' : 'Refresh'}</span>
            </button>
            <button className="panel-inline-button" onClick={panelActions.onTestFlashConnection}>
              <Cpu size={13} />
              <span>{state.interfaceSettings.language === 'zh-CN' ? '\u4e32\u53e3\u8fde\u63a5\u6d4b\u8bd5' : 'Connection Test'}</span>
            </button>
            <span
              className={`writer-config-status${
                state.flashConnectionTest
                  ? state.flashConnectionTest.testing
                    ? ' writer-config-status-testing'
                    : state.flashConnectionTest.ok
                      ? ' writer-config-status-ok'
                      : ' writer-config-status-fail'
                  : ''
              }`}
              title={
                state.flashConnectionTest
                  ? state.flashConnectionTest.ok
                    ? state.flashConnectionTest.portPath
                      ? (state.interfaceSettings.language === 'zh-CN'
                        ? `\u5df2\u8fde\u63a5\uff1a${state.flashConnectionTest.portPath}`
                        : `Connected: ${state.flashConnectionTest.portPath}`)
                      : undefined
                    : state.flashConnectionTest.message
                  : undefined
              }
            >
              {state.flashConnectionTest
                ? state.flashConnectionTest.testing
                  ? (state.interfaceSettings.language === 'zh-CN' ? '\u6b63\u5728\u8fde\u63a5...' : 'Connecting...')
                  : state.flashConnectionTest.ok
                    ? state.flashConnectionTest.portPath
                      ? (state.interfaceSettings.language === 'zh-CN'
                        ? `\u5df2\u8fde\u63a5\uff1a${state.flashConnectionTest.portPath}`
                        : `Connected: ${state.flashConnectionTest.portPath}`)
                      : (state.interfaceSettings.language === 'zh-CN' ? '\u5df2\u8fde\u63a5' : 'Connected')
                    : (state.interfaceSettings.language === 'zh-CN' ? '\u8fde\u63a5\u5931\u8d25' : 'Connection failed')
                : state.flashPorts.length > 0
                  ? `${state.flashPorts.length} COM`
                  : (state.interfaceSettings.language === 'zh-CN' ? '\u6682\u672a\u679a\u4e3e\u4e32\u53e3' : 'No ports listed')}
            </span>
          </div>
          {state.flashConnectionTest && !state.flashConnectionTest.testing && !state.flashConnectionTest.ok ? (
            <p
              className={`writer-config-test-detail${
                state.flashConnectionTest.ok ? ' writer-config-status-ok' : ' writer-config-status-fail'
              }`}
            >
              {state.flashConnectionTest.message}
            </p>
          ) : null}
        </section>
      </div>
    );
  }

  if (kind === 'breakpoint-list') {
    const isChinese = state.interfaceSettings.language === 'zh-CN';
    const modeLabel = state.project.debug.simulator === 'software'
      ? (isChinese ? '\u8f6f\u4ef6\u4eff\u771f\uff08\u591a\u65ad\u70b9\uff09' : 'Software (multi-BP)')
      : (isChinese ? '\u786c\u4ef6 ICE\uff08\u5355\u65ad\u70b9\uff09' : 'Hardware ICE (single-BP)');
    const activeBreakpointAddresses = new Set(state.hardwareBreakpoints.map((address) => address & 0xffff));
    const sourceBreakpointAddresses = new Set(
      state.sourceBreakpoints.map((breakpoint) => breakpoint.address & 0xffff)
    );
    const breakpointRows = [
      ...state.sourceBreakpoints.map((breakpoint, index) => {
        const address = breakpoint.address & 0xffff;
        const mapped = state.buildSourceMap.find((entry) => (entry.address & 0xffff) === address);
        const enabled = breakpoint.enabled !== false && activeBreakpointAddresses.has(address);
        const hit =
          Boolean(breakpoint.hit) ||
          (state.debugStatus === 'Breakpoint stopped' && state.debugCursorAddress === address);
        return {
          id: `source:${address}:${index}`,
          index,
          address,
          enabled,
          hit,
          mapped,
          sourceLabel: `${breakpoint.sourceName}:${breakpoint.line}`,
          mappedLabel:
            breakpoint.exact || breakpoint.line === breakpoint.mappedLine
              ? ''
              : ` -> ${breakpoint.mappedLine}`
        };
      }),
      ...state.hardwareBreakpoints
        .filter((address) => !sourceBreakpointAddresses.has(address & 0xffff))
        .map((address, index) => {
          const normalizedAddress = address & 0xffff;
          const mapped = state.buildSourceMap.find((entry) => (entry.address & 0xffff) === normalizedAddress);
          return {
            id: `raw:${normalizedAddress}:${index}`,
            index: state.sourceBreakpoints.length + index,
            address: normalizedAddress,
            enabled: true,
            hit:
              state.debugStatus === 'Breakpoint stopped' &&
              state.debugCursorAddress === normalizedAddress,
            mapped,
            sourceLabel: mapped
              ? `${mapped.sourceName}:${mapped.line}`
              : (isChinese ? '\u65e0\u6e90\u7801\u6620\u5c04' : 'unmapped'),
            mappedLabel: ''
          };
        })
    ];

    return (
      <div className="breakpoint-list-panel" aria-label="Breakpoint List">
        <div className="flash-controls">
          <span className="flash-meta">{modeLabel}</span>
          <button
            className="panel-inline-button"
            disabled={breakpointRows.length === 0}
            onClick={panelActions.onDebugClearAllBreakpoints}
          >
            <span>{isChinese ? '\u5168\u90e8\u6e05\u9664' : 'Clear All'}</span>
          </button>
        </div>
        {breakpointRows.length === 0 ? (
          <pre>{isChinese ? '\u5f53\u524d\u6ca1\u6709\u65ad\u70b9\u3002' : 'No breakpoints set.'}</pre>
        ) : (
          <div className="breakpoint-list">
            {breakpointRows.map((row) => {
              return (
                <div
                  key={row.id}
                  className={[
                    'breakpoint-list-row',
                    row.enabled ? 'enabled' : 'disabled',
                    row.hit ? 'hit' : ''
                  ].filter(Boolean).join(' ')}
                >
                  <strong>#{row.index}</strong>
                  <span>{formatHexWord(row.address)}</span>
                  <span className={row.hit ? 'breakpoint-hit-badge' : row.enabled ? 'breakpoint-enabled-badge' : 'breakpoint-disabled-badge'}>
                    {row.hit
                      ? (isChinese ? '\u547d\u4e2d' : 'Hit')
                      : row.enabled
                        ? (isChinese ? '\u542f\u7528' : 'Enabled')
                        : (isChinese ? '\u7981\u7528' : 'Disabled')}
                  </span>
                  <span>
                    {row.sourceLabel}{row.mappedLabel}
                  </span>
                  <button
                    className="panel-inline-button"
                    onClick={() =>
                      row.enabled
                        ? panelActions.onDebugDisableBreakpointAt(row.address)
                        : panelActions.onDebugEnableBreakpointAt(row.address)
                    }
                  >
                    <span>
                      {row.enabled
                        ? (isChinese ? '\u7981\u7528' : 'Disable')
                        : (isChinese ? '\u542f\u7528' : 'Enable')}
                    </span>
                  </button>
                  <button
                    className="panel-inline-button"
                    disabled={!row.mapped}
                    onClick={() => panelActions.onRevealBreakpointAddress(row.address)}
                  >
                    <span>{isChinese ? '\u8df3\u8f6c' : 'Go'}</span>
                  </button>
                  <button
                    className="panel-inline-button"
                    onClick={() => panelActions.onDebugClearBreakpointAt(row.address)}
                  >
                    <span>{isChinese ? '\u6e05\u9664' : 'Clear'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (kind === 'ai-settings') {
    return (
      <div className="dialog-grid">
        <span>Service</span>
        <strong>{state.kunWorkspace.serviceBaseUrl || 'Local service pending'}</strong>
        <span>Auto Open</span>
        <strong>{state.kunWorkspace.autoOpenProject ? 'On' : 'Off'}</strong>
        <span>Auto Build</span>
        <strong>{state.kunWorkspace.autoBuild ? 'On' : 'Off'}</strong>
        <span>Auto Flash</span>
        <strong>{state.kunWorkspace.autoFlash ? 'On' : 'Off'}</strong>
      </div>
    );
  }

  if (kind === 'manual') {
    return <UserManualDocument content={message} />;
  }

  if (kind === 'about') {
    if (!aboutInfo) return <></>;
    const isChinese = state.interfaceSettings.language === 'zh-CN';
    return (
      <div className="about-system-panel">
        <section className="about-system-heading">
          <div className="about-system-icon"><Cpu size={24} /></div>
          <div>
            <h2>{aboutInfo.name}</h2>
            <p>{isChinese ? '\u822a\u987a HK64S8x \u7cfb\u5217 C / ASM \u96c6\u6210\u5f00\u53d1\u73af\u5883' : 'HK64S8x C / ASM integrated development environment'}</p>
          </div>
          <strong className="about-version">V{aboutInfo.version}</strong>
        </section>
        <section className="about-system-section">
          <h3>{isChinese ? '\u5f53\u524d\u5de5\u7a0b' : 'Current Project'}</h3>
          <div className="about-detail-grid">
            <span>{isChinese ? '\u76ee\u6807\u82af\u7247' : 'Target MCU'}</span>
            <strong>{state.project.target.mcu}</strong>
            <span>{isChinese ? '\u5de5\u7a0b\u540d\u79f0' : 'Project'}</span>
            <strong>{state.projectName}</strong>
            <span>{isChinese ? '\u8c03\u8bd5\u65b9\u5f0f' : 'Debug mode'}</span>
            <strong>{state.project.debug.simulator === 'hardware' ? 'Hardware ICE' : (isChinese ? '\u8f6f\u4ef6\u4eff\u771f' : 'Software simulation')}</strong>
            <span>SDK Header</span>
            <strong title={state.sdkHeaderConfig.effectiveHeaderPath || 'Built-in hk64s8x.h'}>
              {state.sdkHeaderConfig.effectiveHeaderPath || 'Built-in hk64s8x.h'}
            </strong>
          </div>
        </section>
        <section className="about-system-section">
          <h3>{isChinese ? '\u4ea7\u54c1\u4fe1\u606f' : 'Product'}</h3>
          <div className="about-detail-grid">
            <span>{isChinese ? 'IDE \u7248\u672c' : 'IDE version'}</span>
            <strong>{aboutInfo.version}</strong>
            <span>{isChinese ? '\u652f\u6301\u82af\u7247' : 'Supported targets'}</span>
            <strong>{aboutInfo.supportedTargets.join(' / ')}</strong>
          </div>
        </section>
        <details className="about-runtime-details">
          <summary>{isChinese ? '\u8fd0\u884c\u73af\u5883\u4e0e\u8def\u5f84' : 'Runtime and paths'}</summary>
          <div className="about-detail-grid">
            <span>Electron</span><strong>{aboutInfo.electron}</strong>
            <span>Chromium</span><strong>{aboutInfo.chrome}</strong>
            <span>Node.js</span><strong>{aboutInfo.node}</strong>
            <span>{isChinese ? '\u7a0b\u5e8f\u8def\u5f84' : 'Executable'}</span><code>{aboutInfo.executablePath}</code>
            <span>{isChinese ? '\u8d44\u6e90\u8def\u5f84' : 'Resources'}</span><code>{aboutInfo.appPath}</code>
          </div>
        </details>
      </div>
    );
  }

  if (kind === 'updates') {
    const isChinese = state.interfaceSettings.language === 'zh-CN';
    const progress = updatesBusy ? updateCheckProgress : (updateInfo ? 100 : 0);
    const progressMessage = updatesBusy
      ? updateCheckStage
      : updateInfo
        ? (isChinese ? '\u68c0\u67e5\u5b8c\u6210' : 'Check complete')
        : (isChinese ? '\u5c1a\u672a\u5f00\u59cb\u68c0\u67e5' : 'Ready to check');
    const checkedAt = updateInfo
      ? new Date(updateInfo.checkedAt).toLocaleString(isChinese ? 'zh-CN' : 'en-US')
      : '';
    return (
      <div className="update-panel" aria-live="polite">
        <section className={`update-progress ${updatesBusy ? 'checking' : (updateInfo ? 'complete' : 'idle')}`}>
          <div className="update-progress-heading">
            <span>{isChinese ? '\u66f4\u65b0\u68c0\u67e5\u8fdb\u5ea6' : 'Update check progress'}</span>
            <strong>{progress}%</strong>
          </div>
          <div
            className="update-progress-track"
            role="progressbar"
            aria-label={isChinese ? '\u66f4\u65b0\u68c0\u67e5\u8fdb\u5ea6' : 'Update check progress'}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
          >
            <span className="update-progress-bar" style={{ width: `${progress}%` }} />
          </div>
          <span className="update-progress-stage">{progressMessage}</span>
        </section>
        {updateInfo ? (
          <>
            <section className={`update-status ${updateInfo.isLatest ? 'latest' : 'available'}`}>
              {updateInfo.currentIsNewer || updateInfo.isLatest ? <CheckCircle2 size={22} /> : <Download size={22} />}
              <div>
                <strong>
                  {updateInfo.currentIsNewer
                    ? (isChinese ? '\u5f53\u524d\u4e3a\u672c\u5730\u65b0\u7248\u672c' : 'Current build is newer than GitHub')
                    : updateInfo.isLatest
                    ? (isChinese ? '\u5df2\u662f\u6700\u65b0\u7248\u672c' : 'You are up to date')
                    : (isChinese ? '\u53d1\u73b0\u65b0\u7248\u672c' : 'New version available')}
                </strong>
                <span>
                  {updateInfo.currentIsNewer
                    ? (isChinese ? `GitHub \u5df2\u53d1\u5e03 V${updateInfo.latestVersion}` : `GitHub release: V${updateInfo.latestVersion}`)
                    : updateInfo.isLatest
                    ? (isChinese ? `\u5f53\u524d\u7248\u672c V${updateInfo.currentVersion}` : `Current version V${updateInfo.currentVersion}`)
                    : (isChinese ? `V${updateInfo.latestVersion} \u53ef\u7528` : `V${updateInfo.latestVersion} is available`)}
                </span>
              </div>
            </section>
            <div className="about-detail-grid update-detail-grid">
              <span>{isChinese ? '\u5f53\u524d\u7248\u672c' : 'Current version'}</span><strong>V{updateInfo.currentVersion}</strong>
              <span>{isChinese ? '\u6700\u65b0\u7248\u672c' : 'Latest version'}</span><strong>V{updateInfo.latestVersion}</strong>
              <span>{isChinese ? '\u66f4\u65b0\u6765\u6e90' : 'Update source'}</span><strong>{updateInfo.source === 'github' ? 'GitHub' : (isChinese ? '\u672c\u5730\u53d1\u5e03\u76ee\u5f55' : 'Local releases')}</strong>
              <span>{isChinese ? '\u68c0\u67e5\u65f6\u95f4' : 'Checked'}</span><strong>{checkedAt}</strong>
              {updateInfo.releaseUrl ? <><span>{isChinese ? '\u53d1\u5e03\u9875' : 'Release page'}</span><code>{updateInfo.releaseUrl}</code></> : null}
              {updateInfo.downloadUrl && updateInfo.source === 'github' ? (
                <>
                  <span>{isChinese ? '\u4e0b\u8f7d\u5730\u5740' : 'Download'}</span>
                  <code className="update-download-url">{updateInfo.downloadUrl}</code>
                </>
              ) : null}
              {updateInfo.publishedAt ? (
                <>
                  <span>{isChinese ? '\u53d1\u5e03\u65f6\u95f4' : 'Published'}</span>
                  <strong>{new Date(updateInfo.publishedAt).toLocaleString(isChinese ? 'zh-CN' : 'en-US')}</strong>
                </>
              ) : null}
              {!updateInfo.isLatest && updateInfo.latestPath ? <><span>{isChinese ? '\u65b0\u7248\u672c\u76ee\u5f55' : 'Release folder'}</span><code>{updateInfo.latestPath}</code></> : null}
              {updateInfo.fallbackWarning ? <><span>{isChinese ? '\u7f51\u7edc\u68c0\u67e5' : 'Online check'}</span><code>{updateInfo.fallbackWarning}</code></> : null}
              {updateInfo.releaseNotes ? <><span>{isChinese ? '\u53d1\u5e03\u8bf4\u660e' : 'Release notes'}</span><code className="update-release-notes">{updateInfo.releaseNotes}</code></> : null}
            </div>
            {updateInfo.source === 'github' && (updateInfo.releaseUrl || updateInfo.downloadUrl) ? (
              <div className="update-actions">
                {updateInfo.downloadUrl ? (
                  <button className="panel-inline-button primary" onClick={() => onOpenExternalUrl(updateInfo.downloadUrl)}>
                    <Download size={13} />
                    <span>{isChinese ? '\u4e0b\u8f7d Windows \u5b89\u88c5\u5305' : 'Download Windows installer'}</span>
                  </button>
                ) : null}
                {updateInfo.releaseUrl ? (
                  <button className="panel-inline-button" onClick={() => onOpenExternalUrl(updateInfo.releaseUrl)}>
                    <ExternalLink size={13} />
                    <span>{isChinese ? '\u6253\u5f00 GitHub \u53d1\u5e03\u9875' : 'Open GitHub release page'}</span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        ) : (
          <div className="update-empty">
            <Info size={20} />
            <span>{isChinese ? '\u70b9\u51fb\u201c\u68c0\u67e5\u66f4\u65b0\u201d\u4ee5\u5bf9\u6bd4\u5f53\u524d IDE \u4e0e GitHub \u6700\u65b0\u53d1\u5e03\u7248\u672c\u3002' : 'Select Check for Updates to compare this IDE with the latest GitHub release.'}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="dialog-grid">
      <span>Manuals</span>
      <strong>Project Workspace / Books</strong>
      <span>Headers</span>
      <strong>{state.projectFiles.filter((file) => file.type === 'header').length}</strong>
    </div>
  );
}

function UserManualDocument({ content }: { content: string }): JSX.Element {
  const blocks: JSX.Element[] = [];
  const chapters: Array<{ id: string; number: string; title: string }> = [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let codeLines: string[] | null = null;
  let tableRows: string[][] = [];
  let hasTitle = false;

  const flushCode = (): void => {
    if (codeLines === null) return;
    blocks.push(<pre className="manual-code" key={`code:${blocks.length}`}>{codeLines.join('\n')}</pre>);
    codeLines = null;
  };

  const flushTable = (): void => {
    if (tableRows.length === 0) return;
    const [header, ...body] = tableRows;
    blocks.push(
      <table className="manual-table" key={`table:${blocks.length}`}>
        <thead>
          <tr>{header?.map((cell, index) => <th key={index}>{renderManualInline(cell)}</th>)}</tr>
        </thead>
        <tbody>
          {body.map((row, rowIndex) => (
            <tr key={rowIndex}>{row.map((cell, index) => <td key={index}>{renderManualInline(cell)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    );
    tableRows = [];
  };

  for (const line of lines) {
    if (line.startsWith('```')) {
      flushTable();
      if (codeLines !== null) flushCode();
      else codeLines = [];
      continue;
    }
    if (codeLines !== null) {
      codeLines.push(line);
      continue;
    }
    if (/^\|/.test(line)) {
      if (/^\|\s*-+/.test(line) || /^\|[\s|:-]+$/.test(line)) continue;
      tableRows.push(line.split('|').slice(1, -1).map((cell) => cell.trim()));
      continue;
    }
    flushTable();
    if (!line.trim() || line.startsWith('---')) continue;
    if (line.startsWith('# ')) {
      hasTitle = true;
      blocks.push(
        <header className="manual-cover-title" key={`h1:${blocks.length}`}>
          <span className="manual-cover-kicker">HK64S8x C / ASM IDE</span>
          <h1>{renderManualInline(line.slice(2))}</h1>
          <span className="manual-cover-rule" aria-hidden="true" />
        </header>
      );
      continue;
    }
    if (line.startsWith('## ')) {
      const rawTitle = line.slice(3).trim();
      const match = /^(\d+)\.\s*(.*)$/.exec(rawTitle);
      const number = match?.[1] ?? String(chapters.length + 1);
      const title = match?.[2] ?? rawTitle;
      const id = `manual-chapter-${chapters.length + 1}`;
      chapters.push({ id, number, title });
      blocks.push(
        <section className="manual-chapter-heading" id={id} key={`h2:${blocks.length}`}>
          <span className="manual-chapter-number">{`\u7b2c ${number} \u7ae0`}</span>
          <h2>{renderManualInline(title)}</h2>
        </section>
      );
      continue;
    }
    if (line.startsWith('### ')) {
      blocks.push(<h3 key={`h3:${blocks.length}`}>{renderManualInline(line.slice(4))}</h3>);
      continue;
    }
    if (line.startsWith('> ')) {
      blocks.push(<aside className="manual-note" key={`note:${blocks.length}`}>{renderManualInline(line.slice(2))}</aside>);
      continue;
    }
    if (/^\d+\.\s/.test(line)) {
      blocks.push(<p className="manual-step" key={`step:${blocks.length}`}>{renderManualInline(line)}</p>);
      continue;
    }
    if (line.startsWith('- ')) {
      blocks.push(<p className="manual-bullet" key={`bullet:${blocks.length}`}>{renderManualInline(line.slice(2))}</p>);
      continue;
    }
    blocks.push(
      <p className={hasTitle && chapters.length === 0 ? 'manual-cover-subtitle' : undefined} key={`p:${blocks.length}`}>
        {renderManualInline(line)}
      </p>
    );
  }

  flushCode();
  flushTable();

  return (
    <article className="manual-document">
      <nav className="manual-book-index" aria-label={'\u624b\u518c\u76ee\u5f55'}>
        <div className="manual-book-index-heading">
          <span>{'\u9605\u8bfb\u76ee\u5f55'}</span>
          <small>HK64S8x C IDE</small>
        </div>
        <ol>
          {chapters.map((chapter) => (
            <li key={chapter.id}>
              <a href={`#${chapter.id}`}>
                <span>{chapter.number}</span>
                <strong>{chapter.title}</strong>
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <div className="manual-book-content">{blocks}</div>
    </article>
  );
}

function renderManualInline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    .filter((part) => part.length > 0)
    .map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={index}>{part.slice(2, -2)}</strong>;
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return <code key={index}>{part.slice(1, -1)}</code>;
      }
      return <span key={index}>{part}</span>;
    });
}

const interfaceSettingsTabs: Array<{ id: InterfaceSettingsTabId; label: string }> = [
  { id: 'editor', label: '\u7f16\u8f91\u5185\u5bb9' },
  { id: 'colors-fonts', label: '\u989c\u8272\u5b57\u4f53' },
  { id: 'shortcut-keys', label: '\u5feb\u6377\u952e' },
  { id: 'other', label: '\u5176\u5b83\u8bbe\u7f6e' }
];

const interfaceThemeOptions: Array<{ id: InterfaceSettingsState['theme']; label: string; tone: string }> = [
  { id: 'gray-white', label: '\u7070\u767d', tone: '#eef3f8' },
  { id: 'blue-white', label: '\u84dd\u767d', tone: '#1e9be8' },
  { id: 'purple-white', label: '\u7d2b\u767d', tone: '#7b61d8' },
  { id: 'black', label: '\u9ed1\u8272', tone: '#111418' },
  { id: 'dark-blue', label: '\u6df1\u84dd', tone: '#101927' }
];

const outputFileOptions: Array<{ key: OutputFileKey; label: string }> = [
  { key: 'bin', label: '.bin' },
  { key: 'hex', label: '.hex' },
  { key: 'lst', label: '.lst' },
  { key: 'map', label: '.map' },
  { key: 'lib', label: '.lib' },
  { key: 'asm', label: '.asm' }
];

function InterfaceConfigurationPanel({
  state,
  onChange,
  onSelectTab,
  panelActions
}: {
  state: WorkbenchState;
  onChange: (patch: Partial<InterfaceSettingsState>) => void;
  onSelectTab: (tabId: InterfaceSettingsTabId) => void;
  panelActions: Parameters<typeof renderBottomPanel>[2];
}): JSX.Element {
  const settings = state.interfaceSettings;
  const menuRows = getMainMenuItems(settings.language).flatMap((menu) =>
    getMainMenuPopup(menu, settings.menuShortcuts, settings.language).items.map((item) => ({
      menu,
      item,
      value: settings.menuShortcuts[item.id] ?? item.shortcut ?? ''
    }))
  );
  const shortcutConflicts = getMainMenuShortcutConflicts(settings.menuShortcuts, settings.language);
  const conflictByItemId = new Map(
    shortcutConflicts.flatMap((conflict) => conflict.items.map((item) => [item.id, conflict] as const))
  );

  return (
    <div className="interface-settings-panel" aria-label="Interface Configuration">
      <aside className="interface-settings-tabs" role="tablist" aria-label="Interface Configuration Pages">
        {interfaceSettingsTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={state.activeInterfaceSettingsTab === tab.id ? 'active' : ''}
            role="tab"
            aria-selected={state.activeInterfaceSettingsTab === tab.id}
            onClick={() => onSelectTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </aside>
      <section className="interface-settings-content">
        {state.activeInterfaceSettingsTab === 'editor' ? (
          <div className="settings-page">
            <h3>{'\u7f16\u8f91\u5185\u5bb9'}</h3>
            <div className="settings-grid-form">
              <label>
                <span>{'\u56fd\u9645\u5316'}</span>
                <select
                  value={settings.language}
                  onChange={(event) =>
                    onChange({ language: event.currentTarget.value as InterfaceSettingsState['language'] })
                  }
                >
                  <option value="zh-CN">{'\u7b80\u4f53\u4e2d\u6587'}</option>
                  <option value="en-US">English</option>
                </select>
              </label>
              <label>
                <span>{'\u7f16\u7801'}</span>
                <select
                  value={settings.encoding}
                  onChange={(event) =>
                    onChange({ encoding: event.currentTarget.value as InterfaceSettingsState['encoding'] })
                  }
                >
                  <option value="utf-8">UTF-8</option>
                  <option value="gbk">{'GBK / ANSI \u4e2d\u6587'}</option>
                </select>
              </label>
              <label>
                <span>{'Tab \u5b57\u7b26\u6570'}</span>
                <input
                  type="number"
                  min={2}
                  max={8}
                  value={settings.tabSize}
                  onChange={(event) =>
                    onChange({ tabSize: clampNumber(event.currentTarget.valueAsNumber, 2, 8, settings.tabSize) })
                  }
                />
              </label>
            </div>
            <p className="settings-note">
              {'\u7f16\u7801\u8bbe\u7f6e\u7528\u4e8e\u540e\u7eed\u5de5\u7a0b\u6587\u4ef6\u8bfb\u5199\u7b56\u7565\uff1b\u5f53\u524d\u7f16\u8f91\u5668\u663e\u793a\u4f1a\u7acb\u5373\u540c\u6b65 Tab \u5b57\u7b26\u6570\u3002'}
            </p>
          </div>
        ) : null}

        {state.activeInterfaceSettingsTab === 'colors-fonts' ? (
          <div className="settings-page">
            <h3>{'\u989c\u8272\u5b57\u4f53'}</h3>
            <div className="theme-swatch-grid" role="radiogroup" aria-label="Theme Colors">
              {interfaceThemeOptions.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  className={settings.theme === theme.id ? 'active' : ''}
                  onClick={() => onChange({ theme: theme.id })}
                >
                  <span className="theme-swatch" style={{ background: theme.tone }} />
                  <span>{theme.label}</span>
                </button>
              ))}
            </div>
            <div className="settings-grid-form">
              <label>
                <span>{'\u7a97\u53e3\u6587\u5b57\u5b57\u4f53'}</span>
                <select
                  value={settings.fontFamily}
                  onChange={(event) => onChange({ fontFamily: event.currentTarget.value })}
                >
                  <option value="Microsoft YaHei UI">Microsoft YaHei UI</option>
                  <option value="Segoe UI">Segoe UI</option>
                  <option value="SimSun">SimSun</option>
                  <option value="Arial">Arial</option>
                </select>
              </label>
              <label>
                <span>{'\u5b57\u53f7'}</span>
                <input
                  type="number"
                  min={12}
                  max={20}
                  value={settings.fontSize}
                  onChange={(event) =>
                    onChange({ fontSize: clampNumber(event.currentTarget.valueAsNumber, 12, 20, settings.fontSize) })
                  }
                />
              </label>
              <label>
                <span>{'\u6587\u5b57\u989c\u8272'}</span>
                <input
                  type="color"
                  value={settings.fontColor}
                  onChange={(event) => onChange({ fontColor: event.currentTarget.value })}
                />
              </label>
            </div>
            <div className="settings-preview" style={{ color: settings.fontColor, fontFamily: settings.fontFamily }}>
              HK64S8x_C_IDE / unsigned char led_state = 1;
            </div>
          </div>
        ) : null}

        {state.activeInterfaceSettingsTab === 'shortcut-keys' ? (
          <div className="settings-page settings-page-fill">
            <h3>{'\u5feb\u6377\u952e'}</h3>
            {shortcutConflicts.length > 0 ? (
              <p className="settings-note settings-note-warning">
                {'\u5feb\u6377\u952e\u51b2\u7a81\uff1a'}
                {shortcutConflicts.map((conflict) => conflict.shortcut).join(', ')}
                {'\u3002\u8bf7\u4fee\u6539\u91cd\u590d\u9879\uff0c\u8fd0\u884c\u65f6\u4e0d\u4f1a\u9759\u9ed8\u9009\u62e9\u3002'}
              </p>
            ) : null}
            <div className="shortcut-table" role="table" aria-label="Menu Shortcut Keys">
              <div className="shortcut-table-head" role="row">
                <span>{'\u83dc\u5355'}</span>
                <span>{'\u547d\u4ee4'}</span>
                <span>{'\u5feb\u6377\u952e'}</span>
              </div>
              <div className="shortcut-table-body">
                {menuRows.map(({ menu, item, value }) => {
                  const conflict = conflictByItemId.get(item.id);
                  return (
                  <label className={`shortcut-row${conflict ? ' has-conflict' : ''}`} key={`${menu}:${item.id}`}>
                    <span>{menu}</span>
                    <span>
                      <SolidIdeIcon iconId={item.icon} size={15} />
                      {item.label}
                    </span>
                    <input
                      value={value}
                      placeholder={'\u672a\u8bbe\u7f6e'}
                      aria-invalid={conflict ? true : undefined}
                      title={conflict ? `\u4e0e ${conflict.items.filter((entry) => entry.id !== item.id).map((entry) => entry.label).join(', ')} \u51b2\u7a81` : undefined}
                      onChange={(event) =>
                        onChange({
                          menuShortcuts: {
                            [item.id]: event.currentTarget.value
                          }
                        })
                      }
                    />
                  </label>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {state.activeInterfaceSettingsTab === 'other' ? (
          <div className="settings-page">
            <h3>{'\u5176\u5b83\u8bbe\u7f6e'}</h3>
            <p className="settings-note">
              {'C \u516c\u5171 .h \u8def\u5f84\u8bf7\u5728\u5de5\u5177 -> C \u516c\u5171\u5934\u6587\u4ef6\u4e2d\u914d\u7f6e\u3002\u6bcf\u4e2a .c \u4ecd\u9700\u8981\u5728\u4ee3\u7801\u533a\u5199\u5165\u5bf9\u5e94\u7684 #include \u8bed\u53e5\u3002'}
            </p>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function SharedCHeaderPanel({
  state,
  panelActions
}: {
  state: WorkbenchState;
  panelActions: Parameters<typeof renderBottomPanel>[2];
}): JSX.Element {
  const isChinese = state.interfaceSettings.language === 'zh-CN';
  const sourceLabel = state.sdkHeaderConfig.source === 'configured'
    ? (isChinese ? '\u81ea\u5b9a\u4e49' : 'Configured')
    : state.sdkHeaderConfig.source === 'invalid'
      ? (isChinese ? '\u914d\u7f6e\u65e0\u6548' : 'Invalid configuration')
    : state.sdkHeaderConfig.source === 'default'
      ? (isChinese ? '\u9ed8\u8ba4' : 'IDE default')
      : (isChinese ? '\u5185\u7f6e' : 'Built-in');

  return (
    <div className="sdk-header-settings shared-c-header-settings" aria-label="Shared C header configuration">
      <div className="settings-page">
        <h3>{isChinese ? 'C \u516c\u5171\u5934\u6587\u4ef6' : 'C Shared Header'}</h3>
        <p className="settings-note">
          {isChinese
              ? '\u8fd9\u91cc\u914d\u7f6e\u6240\u6709 C \u6587\u4ef6\u5171\u7528\u7684 hk64s8x.h \u8def\u5f84\u3002\u5de5\u7a0b\u65e0\u9700\u4fdd\u5b58 .h \u526f\u672c\uff0c\u4f46\u6bcf\u4e2a .c \u4ecd\u9700\u5199 #include "hk64s8x.h"\u3002'
              : 'Configure the shared hk64s8x.h path. Projects need no header copy, but every .c file still writes #include "hk64s8x.h".'}
        </p>
        <div className="sdk-header-settings">
          <label>
            <span>{isChinese ? '\u5934\u6587\u4ef6\u8def\u5f84' : 'Header path'}</span>
            <input value={state.sdkHeaderConfig.effectiveHeaderPath || state.sdkHeaderConfig.configuredHeaderPath || (isChinese ? '\u672a\u8bbe\u7f6e' : 'Not configured')} readOnly />
          </label>
          <label>
            <span>{isChinese ? '\u6765\u6e90' : 'Source'}</span>
            <input value={sourceLabel} readOnly />
          </label>
          <div className="sdk-header-actions">
            <button className="panel-inline-button" onClick={panelActions.onBrowseSdkHeaderPath}>
              <FolderOpen size={13} />
              <span>{isChinese ? '\u9009\u62e9 hk64s8x.h' : 'Choose hk64s8x.h'}</span>
            </button>
            <button className="panel-inline-button" onClick={panelActions.onResetSdkHeaderPath}>
              <RefreshCw size={13} />
              <span>{isChinese ? '\u6062\u590d\u9ed8\u8ba4' : 'Reset default'}</span>
            </button>
            <button
              className="panel-inline-button"
              disabled={!state.sdkHeaderConfig.effectiveHeaderPath}
              onClick={panelActions.onShowSdkHeaderInFolder}
            >
              <Folder size={13} />
              <span>{isChinese ? '\u6253\u5f00\u4f4d\u7f6e' : 'Open location'}</span>
            </button>
          </div>
          {state.sdkHeaderConfig.error ? (
            <p className="settings-note settings-error" role="alert">{state.sdkHeaderConfig.error}</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SourceMapTable({
  sourceMap,
  activeSourceMapIndex,
  onSelectSourceMapEntry
}: {
  sourceMap: BuildSourceMapInfo[];
  activeSourceMapIndex: number | null;
  onSelectSourceMapEntry: (sourceMapIndex: number) => void;
}): JSX.Element {
  if (sourceMap.length === 0) {
    return <pre>No source mappings. Build the project to generate C/ASM/MTP mappings.</pre>;
  }

  const listingRows = getSourceMapListingRows(sourceMap);
  const sourceMapSummary = getSourceMapSummary(sourceMap);

  return (
    <div className="mapping-list">
      <div className="mapping-summary">
        <span>{sourceMapSummary.totalRows} mapping row(s)</span>
        <span>{sourceMapSummary.cMappedRows} C mapped</span>
        <span>{sourceMapSummary.asmOnlyRows} ASM only</span>
        <span>{sourceMapSummary.machineBytes} byte(s)</span>
      </div>
      <div className="mapping-header">
        <span>MTP</span>
        <span>Bytes</span>
        <span>C Source</span>
        <span>ASM Source</span>
        <span>ASM</span>
        <span>Generated</span>
        <span>Diagnostics</span>
        <span>Symbols</span>
      </div>
      {listingRows.map((row, index) => (
        <button
          key={row.id}
          className={`mapping-row ${row.kind} ${activeSourceMapIndex === index ? 'active' : ''}`}
          onClick={() => onSelectSourceMapEntry(index)}
        >
          <span>{row.address}</span>
          <code>{row.machineCode}</code>
          <span>{row.cLocation}</span>
          <span>{row.asmLocation}</span>
          <code>{row.asmText}</code>
          <code>{row.sourceText}</code>
          <span>{row.diagnosticRefs}</span>
          <span>{row.symbolRefs}</span>
        </button>
      ))}
    </div>
  );
}

function KeilToolbarButton({
  item,
  state,
  editorSymbols,
  onAction,
  onSelectSymbol
}: {
  item: KeilToolbarItem;
  state: WorkbenchState;
  editorSymbols: EditorSymbol[];
  onAction: (item: KeilToolbarItem) => void;
  onSelectSymbol: (symbol: EditorSymbol) => void;
}): JSX.Element {
  if (item.kind === 'select') {
    const selectedSymbol = editorSymbols[0]?.id ?? '';
    return (
      <label className="keil-select" title="Select editor symbol">
        <select
          aria-label="Editor symbol"
          value={selectedSymbol}
          onChange={(event) => {
            const symbol = editorSymbols.find((candidate) => candidate.id === event.currentTarget.value);
            if (symbol) onSelectSymbol(symbol);
          }}
        >
          {editorSymbols.length === 0 ? (
            <option value="">No symbols</option>
          ) : (
            editorSymbols.map((symbol) => (
              <option key={symbol.id} value={symbol.id}>
                {symbol.label}
              </option>
            ))
          )}
        </select>
        <ChevronDown size={12} />
      </label>
    );
  }

  const commandState = getKeilToolbarButtonState(item, state);
  const iconId = item.commandId ?? item.id;
  const disabledReason = localizeCommandReason(commandState.reason, state.interfaceSettings.language === 'zh-CN');
  const actionLabel = item.shortcut ? `${item.label} (${item.shortcut})` : item.label;
  const title = commandState.enabled ? actionLabel : `${actionLabel} - ${disabledReason}`;

  return (
    <button
      className={`tool-button keil-tool-button${commandState.busy ? ' is-busy' : ''}`}
      title={title}
      disabled={!commandState.enabled}
      aria-busy={commandState.busy || undefined}
      onClick={() => onAction(item)}
    >
      <SolidIdeIcon iconId={iconId} size={19} />
    </button>
  );
}

function applyEditorMarkers(
  editor: monaco.editor.IStandaloneCodeEditor | null,
  markers: ReturnType<typeof createEditorMarkers>
): void {
  const model = editor?.getModel();
  if (!model) return;

  monaco.editor.setModelMarkers(
    model,
    'hk64s8x-build',
    markers.map((marker) => ({
      ...marker,
      severity: toMonacoSeverity(marker.severity)
    }))
  );
}

function applySourceMapDecorations(
  editor: monaco.editor.IStandaloneCodeEditor | null,
  decorationIds: string[],
  decorations: ReturnType<typeof createSourceMapDecorations>
): string[] {
  if (!editor) return decorationIds;

  return editor.deltaDecorations(
    decorationIds,
    decorations.map((decoration) => ({
      range: new monaco.Range(decoration.line, 1, decoration.line, 1),
      options: {
        isWholeLine: Boolean(decoration.lineClassName),
        className: decoration.lineClassName,
        linesDecorationsClassName: [
          decoration.lineMarkerClassName,
          decoration.lineDecorationClassName
        ].filter(Boolean).join(' '),
        glyphMarginClassName: decoration.glyphClassName,
        hoverMessage: { value: decoration.hoverMessage }
      }
    }))
  );
}

function toMonacoSeverity(severity: EditorMarkerSeverity): monaco.MarkerSeverity {
  if (severity === 'error') return monaco.MarkerSeverity.Error;
  if (severity === 'warning') return monaco.MarkerSeverity.Warning;
  return monaco.MarkerSeverity.Info;
}

function collectProjectIncludeCompletionFiles(state: WorkbenchState): string[] {
  const includeFiles = new Set<string>();
  const includePaths = state.project.includePaths.map((path) => path.replace(/\\/g, '/').replace(/\/+$/, ''));
  const targetHeader = `${state.project.target.mcu}.h`;
  const sdkHeaderName = getPathLeaf(state.sdkHeaderConfig.effectiveHeaderPath) || 'hk64s8x.h';

  includeFiles.add(targetHeader);
  includeFiles.add(sdkHeaderName);
  for (const includePath of includePaths) {
    if (includePath) includeFiles.add(`${includePath}/${targetHeader}`);
    if (includePath) includeFiles.add(`${includePath}/${sdkHeaderName}`);
  }

  for (const file of state.project.files) {
    const normalizedPath = file.path.replace(/\\/g, '/');
    if (file.type === 'header') {
      includeFiles.add(normalizedPath);
      includeFiles.add(normalizedPath.split('/').at(-1) ?? normalizedPath);
    }
  }

  for (const file of Object.values(state.editorFiles)) {
    if (file.language !== 'c') continue;
    for (const includeName of parseCIncludeNames(file.value)) {
      includeFiles.add(includeName);
      if (!includeName.includes('/')) {
        for (const includePath of includePaths) {
          if (includePath) includeFiles.add(`${includePath}/${includeName}`);
        }
      }
    }
  }

  return [...includeFiles];
}

function getPathLeaf(filePath: string): string {
  return filePath.replace(/\\/g, '/').split('/').at(-1) ?? '';
}

function parseCIncludeNames(source: string): string[] {
  const includes: string[] = [];
  const includePattern = /^\s*#\s*include\s+["<]([^">]+)[">]/gm;
  let match: RegExpExecArray | null;

  while ((match = includePattern.exec(source)) !== null) {
    includes.push(match[1].replace(/\\/g, '/'));
  }

  return includes;
}

function registerHkMonacoLanguages(): void {
  if (hkLanguagesRegistered) return;
  hkLanguagesRegistered = true;

  monaco.languages.register({ id: 'asm' });
  monaco.languages.setMonarchTokensProvider('asm', getHkAsmMonarchLanguage());
  monaco.languages.setMonarchTokensProvider('c', getHkCMonarchLanguage());

  monaco.languages.registerCompletionItemProvider('asm', {
    provideCompletionItems(model, position) {
      const range = getCompletionRange(model, position);
      return {
        suggestions: getAsmCompletionItems().map((item) => ({
          label: item.label,
          kind: toMonacoCompletionKind(item.kind),
          insertText: item.insertText,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          documentation: item.documentation,
          range
        }))
      };
    }
  });

  monaco.languages.registerCompletionItemProvider('c', {
    provideCompletionItems(model, position) {
      const range = getCompletionRange(model, position);
      return {
        suggestions: getHkCCompletionItems({
          defines: hkCCompletionDefines,
          includeFiles: hkCCompletionIncludeFiles,
          projectSymbols: hkCCompletionProjectSymbols,
          structMembers: hkCCompletionStructMembers,
          structVariables: hkCCompletionStructVariables,
          memberAccess: getCMemberAccess(model, position)
        }).map((item) => ({
          label: item.label,
          kind: toMonacoCompletionKind(item.kind),
          insertText: item.insertText,
          insertTextRules: toMonacoInsertTextRules(item.kind),
          documentation: item.documentation,
          range
        }))
      };
    }
  });

  for (const language of ['asm', 'c']) {
    monaco.languages.registerHoverProvider(language, {
      provideHover(model, position) {
        const word = model.getWordAtPosition(position);
        const markdown = word
          ? getHoverMarkdown(
            word.word,
            language === 'c'
              ? { defines: hkCCompletionDefines, projectSymbols: hkCCompletionProjectSymbols }
              : {}
          )
          : null;
        if (!word || !markdown) return null;

        return {
          range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
          contents: [{ value: markdown }]
        };
      }
    });
  }

  monaco.languages.registerSignatureHelpProvider('c', {
    signatureHelpTriggerCharacters: ['(', ','],
    signatureHelpRetriggerCharacters: [','],
    provideSignatureHelp(model, position) {
      const linePrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
      const match = findHkCSignatureMatch(linePrefix);
      if (!match) return null;

      return {
        value: {
          signatures: [
            {
              label: match.item.label,
              documentation: match.item.documentation,
              parameters: match.item.parameters.map((parameter) => ({ label: parameter }))
            }
          ],
          activeSignature: 0,
          activeParameter: match.activeParameter
        },
        dispose() {
          // Monaco disposes signature help results after the parameter hint closes.
        }
      };
    }
  });
}

function getCompletionRange(
  model: monaco.editor.ITextModel,
  position: monaco.Position
): monaco.IRange {
  const word = model.getWordUntilPosition(position);
  return {
    startLineNumber: position.lineNumber,
    endLineNumber: position.lineNumber,
    startColumn: word.startColumn,
    endColumn: word.endColumn
  };
}

function findHkCSignatureMatch(
  linePrefix: string
): { item: ReturnType<typeof getHkCSignatureHelpItems>[number]; activeParameter: number } | null {
  const openParenIndex = linePrefix.lastIndexOf('(');
  if (openParenIndex < 0) return null;

  const beforeParen = linePrefix.slice(0, openParenIndex).trimEnd();
  const calleeMatch = /([A-Za-z_]\w*)$/.exec(beforeParen);
  if (!calleeMatch) return null;

  const calleeName = calleeMatch[1];
  const item = getHkCSignatureHelpItems().find((signature) => signature.label.split('(')[0] === calleeName);
  if (!item) return null;

  const commaCount = (linePrefix.slice(openParenIndex + 1).match(/,/g) ?? []).length;
  const maxParameter = Math.max(item.parameters.length - 1, 0);

  return {
    item,
    activeParameter: Math.min(commaCount, maxParameter)
  };
}

function toMonacoCompletionKind(kind: 'Keyword' | 'Function' | 'Variable' | 'Snippet'): monaco.languages.CompletionItemKind {
  if (kind === 'Keyword') return monaco.languages.CompletionItemKind.Keyword;
  if (kind === 'Function') return monaco.languages.CompletionItemKind.Function;
  if (kind === 'Snippet') return monaco.languages.CompletionItemKind.Snippet;
  return monaco.languages.CompletionItemKind.Variable;
}

function toMonacoInsertTextRules(
  kind: 'Keyword' | 'Function' | 'Variable' | 'Snippet'
): monaco.languages.CompletionItemInsertTextRule | undefined {
  if (kind !== 'Snippet') return undefined;
  return monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet;
}

async function saveActiveFileOrProject(
  state: WorkbenchState,
  currentProject: HkProjectV2,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const activeFile = state.editorFiles[state.activeEditorTab];
  if (state.projectPath && activeFile) {
    const result = await window.hkIde?.writeProjectFile(state.projectPath, activeFile.path, activeFile.value);
    if (!result) return;
    if (result.ok) {
      dispatch({ type: 'editor-file-saved', tabId: state.activeEditorTab });
    } else {
      dispatch({ type: 'append-log', line: `[file] ${result.error.code}: ${result.error.message}` });
    }
    return;
  }

  const result = await window.hkIde?.saveProjectAs(currentProject);
  if (!result) return;
  if (result.ok) {
    dispatch({
      type: 'project-loaded',
      projectPath: result.value.projectPath,
      projectName: result.value.project.name,
      projectFiles: result.value.project.files,
      project: result.value.project
    });
    await loadProjectEditorFiles(result.value.projectPath, result.value.project.files, dispatch);
    dispatch({ type: 'append-log', line: `[project] Saved ${result.value.projectPath}` });
  } else {
    dispatch({ type: 'append-log', line: `[project] ${result.error.code}: ${result.error.message}` });
  }
}

async function saveAllProjectFiles(
  state: WorkbenchState,
  currentProject: HkProjectV2,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  if (!state.projectPath) {
    await saveActiveFileOrProject(state, currentProject, dispatch);
    return;
  }

  let savedCount = 0;
  for (const file of Object.values(state.editorFiles)) {
    const result = await window.hkIde?.writeProjectFile(state.projectPath, file.path, file.value);
    if (!result) continue;
    if (result.ok) {
      savedCount += 1;
      dispatch({ type: 'editor-file-saved', tabId: file.tabId });
    } else {
      dispatch({ type: 'append-log', line: `[file] ${result.error.code}: ${result.error.message}` });
    }
  }

  await saveProjectConfig(state.projectPath, state.project, dispatch);
  dispatch({ type: 'append-log', line: `[file] Save All completed (${savedCount} file(s)).` });
}

function handleEditorMenuAction(
  itemId: string,
  editor: monaco.editor.IStandaloneCodeEditor | null,
  dispatch: Dispatch<WorkbenchAction>
): void {
  if (itemId === 'editor-interface-settings') return;

  const commandByItem: Record<string, string> = {
    'editor-undo': 'undo',
    'editor-redo': 'redo',
    'editor-cut': 'editor.action.clipboardCutAction',
    'editor-copy': 'editor.action.clipboardCopyAction',
    'editor-paste': 'editor.action.clipboardPasteAction'
  };
  const command = commandByItem[itemId];
  if (!command) return;

  editor?.focus();
  const action = editor?.getAction(command);
  if (action) {
    void action.run();
    return;
  }
  void editor?.trigger('hk-menu', command, undefined);
}

async function saveProjectAs(state: WorkbenchState, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  const result = await window.hkIde?.saveProjectAs(state.project);
  if (!result) return;

  if (result.ok) {
    dispatch({
      type: 'project-loaded',
      projectPath: result.value.projectPath,
      projectName: result.value.project.name,
      projectFiles: result.value.project.files,
      project: result.value.project
    });
    await loadProjectEditorFiles(result.value.projectPath, result.value.project.files, dispatch);
    dispatch({ type: 'append-log', line: `[project] Saved ${result.value.projectPath}` });
  } else {
    dispatch({ type: 'append-log', line: `[project] ${result.error.code}: ${result.error.message}` });
  }
}

async function loadSdkHeaderConfig(dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  const result = await window.hkIde?.getSdkHeaderConfig();
  applySdkHeaderConfigResult(result, dispatch);
}

async function browseSdkHeaderPath(dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  const result = await window.hkIde?.selectSdkHeaderPath();
  applySdkHeaderConfigResult(result, dispatch, 'Selected SDK header path.');
}

async function browseIncludeDirectory(
  state: WorkbenchState,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const result = await window.hkIde?.selectIncludeDirectory();
  if (!result) return;
  if (!result.ok) {
    if (result.error.code !== 'PROJECT_INCLUDE_DIRECTORY_CANCELED') {
      dispatch({ type: 'append-log', line: `[settings] ${result.error.code}: ${result.error.message}` });
    }
    return;
  }

  const includePaths = [...state.project.includePaths, result.value.directoryPath]
    .map((path) => path.trim())
    .filter((path, index, paths) => path.length > 0 && paths.indexOf(path) === index);
  dispatch({ type: 'target-options-updated', patch: { includePaths } });
  dispatch({ type: 'append-log', line: `[settings] Added include directory: ${result.value.directoryPath}` });
}

async function resetSdkHeaderPath(dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  const result = await window.hkIde?.resetSdkHeaderPath();
  applySdkHeaderConfigResult(result, dispatch, 'Reset SDK header path to IDE default.');
}

async function showSdkHeaderInFolder(dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  const result = await window.hkIde?.showSdkHeaderInFolder();
  applySdkHeaderConfigResult(result, dispatch, 'Opened SDK header location.');
}

function applySdkHeaderConfigResult(
  result:
    | { ok: true; value: SdkHeaderConfigState }
    | { ok: false; error: { code: string; message: string } }
    | undefined,
  dispatch: Dispatch<WorkbenchAction>,
  successMessage?: string
): void {
  if (!result) return;
  if (result.ok) {
    dispatch({ type: 'sdk-header-config-loaded', config: result.value });
    if (successMessage) {
      dispatch({
        type: 'append-log',
        line: `[settings] ${successMessage} ${result.value.effectiveHeaderPath || '(virtual built-in header)'}`
      });
    }
    return;
  }

  dispatch({ type: 'append-log', line: `[settings] ${result.error.code}: ${result.error.message}` });
}

async function refreshFlashPorts(
  state: WorkbenchState,
  dispatch: Dispatch<WorkbenchAction>,
  source: 'manual' | 'poll' = 'manual',
  autoConnectionTestInFlightRef?: MutableRefObject<boolean>
): Promise<void> {
  const result = await window.hkIde?.listFlashPorts();
  if (!result) return;

  if (result.ok) {
    dispatch({ type: 'flash-ports-loaded', ports: result.value, source });

    const previousPaths = state.flashPorts.map((port) => port.path);
    const nextPaths = result.value.map((port) => port.path);
    const pathsChanged =
      previousPaths.length !== nextPaths.length
      || previousPaths.some((path, index) => path !== nextPaths[index]);
    const shouldAutoConnect =
      source === 'poll'
      && Boolean(autoConnectionTestInFlightRef)
      && state.project.flash.portMode !== 'manual'
      && !state.flashConnectionTest?.testing
      && (state.flashConnectionTest === null || pathsChanged);

    if (shouldAutoConnect && autoConnectionTestInFlightRef && !autoConnectionTestInFlightRef.current) {
      autoConnectionTestInFlightRef.current = true;
      void testCurrentFlashConnection(state, dispatch).finally(() => {
        autoConnectionTestInFlightRef.current = false;
      });
    }
  } else if (source === 'manual') {
    dispatch({
      type: 'flash-config-save-failed',
      code: result.error.code,
      message: result.error.message
    });
  }
}

async function testCurrentFlashConnection(
  state: WorkbenchState,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  if (!state.projectPath) {
    dispatch({
      type: 'flash-connection-tested',
      ok: false,
      message: '\u8fde\u63a5\u6d4b\u8bd5\u9700\u8981\u5148\u6253\u5f00\u5de5\u7a0b\u3002',
      logLines: []
    });
    return;
  }

  dispatch({
    type: 'flash-connection-tested',
    ok: false,
    message: '\u6b63\u5728\u6d4b\u8bd5\u4e32\u53e3\u8fde\u63a5...',
    logLines: [],
    testing: true
  });

  const result = await window.hkIde?.testFlashConnection(state.projectPath);
  if (!result) {
    dispatch({
      type: 'flash-connection-tested',
      ok: false,
      message: '\u8fde\u63a5\u6d4b\u8bd5\u4e0d\u53ef\u7528\u3002',
      logLines: []
    });
    return;
  }

  if (!result.ok) {
    dispatch({
      type: 'flash-connection-tested',
      ok: false,
      message: `${result.error.code}: ${result.error.message}`,
      logLines: [],
      deviceInfo: null
    });
    return;
  }

  dispatch({
      type: 'flash-connection-tested',
      ok: result.value.ok,
      message: result.value.message,
      logLines: result.value.logLines,
      portPath: result.value.portPath,
      deviceInfo:
        result.value.ok && result.value.chipLabel
        ? {
            chipLabel: result.value.chipLabel,
            firmwareVersion: result.value.firmwareVersion ?? '0.0',
            rawHex: result.value.deviceInfoHex ?? ''
          }
        : null
  });
}

async function selectFlashPort(
  state: WorkbenchState,
  portPath: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const project = {
    ...state.project,
    flash: {
      ...state.project.flash,
      comPort: portPath
    }
  };

  dispatch({ type: 'flash-port-selected', portPath });

  if (!state.projectPath) {
    dispatch({
      type: 'flash-config-save-failed',
      code: 'PROJECT_NOT_SAVED',
      message: 'Save or open a .hkproj before persisting flash settings.'
    });
    return;
  }

  const result = await window.hkIde?.saveProject(state.projectPath, project);
  if (!result) return;

  if (result.ok) {
    dispatch({ type: 'flash-config-saved', projectPath: result.value.projectPath });
  } else {
    dispatch({
      type: 'flash-config-save-failed',
      code: result.error.code,
      message: result.error.message
    });
  }
}

async function selectTargetMcu(
  state: WorkbenchState,
  mcu: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  if (mcu === state.project.target.mcu) return;

  const project = {
    ...state.project,
    target: {
      ...state.project.target,
      mcu
    }
  };

  dispatch({ type: 'target-mcu-selected', mcu });

  if (!state.projectPath) {
    dispatch({
      type: 'append-log',
      line: '[project] Save or open a .hkproj before persisting target settings.'
    });
    return;
  }

  const result = await window.hkIde?.saveProject(state.projectPath, project);
  if (!result) return;

  if (result.ok) {
    dispatch({ type: 'append-log', line: `[project] Saved target ${mcu} to ${result.value.projectPath}` });
  } else {
    dispatch({ type: 'append-log', line: `[project] ${result.error.code}: ${result.error.message}` });
  }
}

async function addProjectFile(
  state: WorkbenchState,
  filePath: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const normalizedPath = filePath.trim();
  if (!normalizedPath) return;

  const file = inferProjectSourceFile(normalizedPath);
  const content = createProjectFileStarter(file);
  const project = upsertProjectFile(state.project, file);

  dispatch({ type: 'project-file-added', file, content });

  if (!state.projectPath) {
    dispatch({ type: 'append-log', line: '[project] Save or open a .hkproj before persisting project files.' });
    return;
  }

  const writeResult = await window.hkIde?.writeProjectFile(state.projectPath, file.path, content);
  if (writeResult?.ok) {
    dispatch({
      type: 'editor-file-saved',
      tabId: createEditorTabId(file.path, project.files.map((candidate) => candidate.path))
    });
  } else if (writeResult && !writeResult.ok) {
    dispatch({ type: 'append-log', line: `[file] ${writeResult.error.code}: ${writeResult.error.message}` });
  }

  await saveProjectConfig(state.projectPath, project, dispatch);
}

async function removeActiveProjectFile(
  state: WorkbenchState,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const activeFile = state.editorFiles[state.activeEditorTab];
  if (!activeFile) return;

  const project = {
    ...state.project,
    files: state.project.files.filter((file) => file.path !== activeFile.path)
  };

  dispatch({ type: 'project-file-removed', path: activeFile.path });

  if (!state.projectPath) {
    dispatch({ type: 'append-log', line: '[project] Save or open a .hkproj before persisting project files.' });
    return;
  }

  await saveProjectConfig(state.projectPath, project, dispatch);
}

async function renameProjectFileByPath(
  state: WorkbenchState,
  fromPathValue: string,
  nextPathValue: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const fromPath = fromPathValue.replace(/\\/g, '/');
  const nextPath = nextPathValue.trim();
  if (!nextPath || nextPath === fromPath) return;

  const nextFile = inferProjectSourceFile(nextPath);
  const currentProjectFile = state.project.files.find((file) => file.path === fromPath);
  const currentEditorFile = Object.values(state.editorFiles).find((file) => file.path === fromPath);
  if (!currentProjectFile && !currentEditorFile) return;

  if (nextFile.type !== 'c' && nextFile.type !== 'asm' && nextFile.type !== 'header') {
    dispatch({ type: 'append-log', line: `[project] Unsupported project file type: ${nextFile.path}` });
    return;
  }

  let content = currentEditorFile?.value;
  if (content === undefined && state.projectPath) {
    const readResult = await window.hkIde?.readProjectFile(state.projectPath, fromPath);
    if (readResult?.ok) {
      content = readResult.value.content;
    } else if (readResult && !readResult.ok) {
      dispatch({ type: 'append-log', line: `[file] ${readResult.error.code}: ${readResult.error.message}` });
      return;
    }
  }

  if (content === undefined) {
    dispatch({ type: 'append-log', line: `[project] ${fromPath} is not available until a project is opened.` });
    return;
  }

  const project = {
    ...state.project,
    files: state.project.files.map((file) =>
      file.path === fromPath
        ? { ...file, path: nextFile.path, type: nextFile.type }
        : file
    )
  };

  if (!state.projectPath) {
    dispatch({ type: 'project-file-renamed', fromPath, toPath: nextFile.path });
    dispatch({ type: 'append-log', line: '[project] Save or open a .hkproj before persisting project files.' });
    return;
  }

  const writeResult = await window.hkIde?.writeProjectFile(state.projectPath, nextFile.path, content);
  if (writeResult && !writeResult.ok) {
    dispatch({ type: 'append-log', line: `[file] ${writeResult.error.code}: ${writeResult.error.message}` });
    return;
  }

  const deleteResult = await window.hkIde?.deleteProjectEntry(state.projectPath, fromPath);
  if (deleteResult && !deleteResult.ok) {
    dispatch({ type: 'append-log', line: `[file] ${deleteResult.error.code}: ${deleteResult.error.message}` });
    return;
  }

  await saveProjectConfig(state.projectPath, project, dispatch);
  dispatch({ type: 'project-file-renamed', fromPath, toPath: nextFile.path });
  dispatch({
    type: 'editor-file-saved',
    tabId: createEditorTabId(nextFile.path, project.files.map((candidate) => candidate.path))
  });
}

async function setProjectFileAsMainByPath(
  state: WorkbenchState,
  filePath: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const normalizedPath = filePath.replace(/\\/g, '/');
  const projectFile = state.project.files.find((file) => file.path === normalizedPath);
  if (!projectFile || projectFile.type !== 'c') return;

  const project = {
    ...state.project,
    files: state.project.files.map((file) => {
      if (file.path === normalizedPath && file.type === 'c') return { ...file, role: 'main' as const };
      if (file.role === 'main') return { ...file, role: 'source' as const };
      return file;
    })
  };

  dispatch({ type: 'project-file-set-main', path: normalizedPath });

  if (!state.projectPath) {
    dispatch({ type: 'append-log', line: '[project] Save or open a .hkproj before persisting project files.' });
    return;
  }

  await saveProjectConfig(state.projectPath, project, dispatch);
}

async function saveProjectConfig(
  projectPath: string,
  project: HkProjectV2,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const result = await window.hkIde?.saveProject(projectPath, project);
  if (!result) return;

  if (result.ok) {
    dispatch({ type: 'append-log', line: `[project] Saved ${result.value.projectPath}` });
  } else {
    dispatch({ type: 'append-log', line: `[project] ${result.error.code}: ${result.error.message}` });
  }
}

async function saveTargetOptions(state: WorkbenchState, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  if (!state.projectPath) {
    dispatch({ type: 'append-log', line: '[project] Save or open a .hkproj before persisting Target Options.' });
    return;
  }

  await saveProjectConfig(state.projectPath, state.project, dispatch);
}

async function openKunAiWindow(dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  if (!window.hkIde?.openKunAiWindow) {
    dispatch({ type: 'append-log', line: '[ai] Kun AI window IPC is not available.' });
    return;
  }

  const result = await window.hkIde.openKunAiWindow();
  if (!result.ok) {
    dispatch({
      type: 'kun-ai-window-open-completed',
      success: false,
      status: result.error.code,
      message: `${result.error.code}: ${result.error.message}`
    });
    return;
  }
  if (!result.value.ok) {
    dispatch({
      type: 'kun-ai-window-open-completed',
      success: false,
      status: result.value.code,
      message: `${result.value.code}: ${result.value.message}`
    });
    return;
  }

  dispatch({
    type: 'kun-ai-window-open-completed',
    success: true,
    status: 'Kun AI ready',
    message: result.value.message
  });
}

async function startKunWorkflow(
  state: WorkbenchState,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const target = await resolveKunWorkflowProjectTarget({
    mode: state.kunWorkspace.mode,
    currentProjectPath: state.projectPath,
    currentProjectName: state.projectName,
    prompt: state.kunWorkspace.prompt,
    api: {
      createProjectWithDialog: window.hkIde?.createProjectWithDialog
    }
  });

  if (!target.ok) {
    dispatch({
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: false,
        code: target.code,
        message: target.message,
        projectPath: state.projectPath,
        logLines: [`[ai] ${target.message}`]
      }
    });
    return;
  }

  if (target.created && target.project && target.projectFiles) {
    dispatch({
      type: 'project-loaded',
      projectPath: target.projectPath,
      projectName: target.projectName,
      projectFiles: target.projectFiles,
      project: target.project
    });
    await loadProjectEditorFiles(target.projectPath, target.projectFiles, dispatch);
  }

  dispatch({ type: 'kun-workspace-workflow-started' });

  if (!window.hkIde?.runKunWorkflow) {
    dispatch({
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: false,
        code: 'KUN_WORKFLOW_IPC_UNAVAILABLE',
        message: 'Kun workflow IPC is not available.',
        projectPath: target.projectPath,
        logLines: ['[ai] Kun workflow IPC is not available.']
      }
    });
    return;
  }

  const automation = {
    openProject: state.kunWorkspace.autoOpenProject,
    build: state.kunWorkspace.autoBuild,
    flash: state.kunWorkspace.autoFlash
  };
  const result = await window.hkIde.runKunWorkflow(
    target.projectPath,
    target.projectName,
    state.kunWorkspace.mode,
    state.kunWorkspace.prompt,
    automation
  );

  if (!result.ok) {
    dispatch({
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: false,
        code: result.error.code,
        message: result.error.message,
        projectPath: target.projectPath,
        logLines: [`[ai] ${result.error.code}: ${result.error.message}`]
      }
    });
    return;
  }

  dispatch({ type: 'kun-workspace-workflow-completed', result: result.value });
  if (!result.value.ok) return;

  await continueKunWorkflowAutomation(result.value.projectPath, automation, dispatch);
}

async function decideKunWorkflowApproval(
  state: WorkbenchState,
  decision: 'allow' | 'deny',
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const approval = state.kunWorkspace.approval;
  if (!approval) {
    dispatch({ type: 'append-log', line: '[ai] No Kun workflow approval is pending.' });
    return;
  }

  if (!window.hkIde?.decideKunWorkflowApproval) {
    dispatch({
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: false,
        code: 'KUN_WORKFLOW_APPROVAL_IPC_UNAVAILABLE',
        message: 'Kun workflow approval IPC is not available.',
        projectPath: approval.projectPath,
        threadId: approval.threadId,
        turnId: approval.turnId,
        logLines: ['[ai] Kun workflow approval IPC is not available.']
      }
    });
    return;
  }

  dispatch({
    type: 'append-log',
    line: `[ai] Kun workflow approval ${decision} requested for ${approval.toolName}.`
  });
  const result = await window.hkIde.decideKunWorkflowApproval(
    approval.projectPath,
    approval.threadId,
    approval.turnId,
    approval.approvalId,
    decision,
    decision === 'deny' ? 'Denied from HK64S8x IDE.' : undefined
  );

  if (!result.ok) {
    dispatch({
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: false,
        code: result.error.code,
        message: result.error.message,
        projectPath: approval.projectPath,
        threadId: approval.threadId,
        turnId: approval.turnId,
        logLines: [`[ai] ${result.error.code}: ${result.error.message}`]
      }
    });
    return;
  }

  dispatch({ type: 'kun-workspace-workflow-completed', result: result.value });
  if (!result.value.ok) return;

  await continueKunWorkflowAutomation(
    result.value.projectPath,
    {
      openProject: state.kunWorkspace.autoOpenProject,
      build: state.kunWorkspace.autoBuild,
      flash: state.kunWorkspace.autoFlash
    },
    dispatch
  );
}

async function continueKunWorkflowAutomation(
  projectPath: string,
  automation: { openProject: boolean; build: boolean; flash: boolean },
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  if (automation.openProject) {
    await openProjectPath(projectPath, dispatch);
  }
  if (!automation.build) return;

  const buildSucceeded = Boolean(await buildProjectPath(projectPath, dispatch));
  dispatch({
    type: 'kun-workspace-automation-task-completed',
    taskId: 'build',
    success: buildSucceeded,
    message: buildSucceeded ? 'Auto build completed.' : 'Auto build failed.'
  });
  if (automation.flash && buildSucceeded) {
    const flashSucceeded = await programProjectPath(projectPath, dispatch);
    dispatch({
      type: 'kun-workspace-automation-task-completed',
      taskId: 'flash',
      success: flashSucceeded,
      message: flashSucceeded ? 'Auto flash completed.' : 'Auto flash failed.'
    });
  }
}

function splitPathList(value: string): string[] {
  const paths = value
    .split(/[;\n\r]+/)
    .map((path) => path.trim())
    .filter(Boolean);
  return paths.length > 0 ? paths : ['include'];
}

function parseBaudRate(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.min(921600, Math.max(1200, parsed)) : fallback;
}

function parseBoundedInt(value: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function getInterfaceThemeStyle(settings: InterfaceSettingsState): CSSProperties {
  const palettes: Record<InterfaceSettingsState['theme'], Record<string, string>> = {
    'gray-white': {
      '--hk-bg': '#f5f7fa',
      '--hk-surface': '#ffffff',
      '--hk-surface-blue': '#eef3f8',
      '--hk-surface-blue-strong': '#e0e9f2',
      '--hk-primary': '#2f8fd3',
      '--hk-primary-strong': '#1f669e',
      '--hk-success': '#27a567',
      '--hk-danger': '#df4b4b',
      '--hk-text': '#263446',
      '--hk-text-muted': '#637487',
      '--hk-border': '#c7d3df',
      '--hk-border-strong': '#9eb5c8',
      '--hk-disabled': '#8f9dac',
      '--hk-shadow': '0 14px 32px rgba(36, 54, 72, 0.18)',
      '--hk-editor-bg': '#ffffff',
      '--hk-editor-line': '#eef3f8',
      '--hk-menu-bg': '#eef3f8',
      '--hk-selection': '#d9e8f4'
    },
    'blue-white': {
      '--hk-bg': '#f8fcff',
      '--hk-surface': '#ffffff',
      '--hk-surface-blue': '#e9f6ff',
      '--hk-surface-blue-strong': '#dff1ff',
      '--hk-primary': '#1e9be8',
      '--hk-primary-strong': '#0b6fb3',
      '--hk-success': '#25a866',
      '--hk-danger': '#e54b4b',
      '--hk-text': '#18324a',
      '--hk-text-muted': '#5d7488',
      '--hk-border': '#b8d9ef',
      '--hk-border-strong': '#7dbce8',
      '--hk-disabled': '#8ea8ba',
      '--hk-shadow': '0 14px 32px rgba(18, 78, 120, 0.18)',
      '--hk-editor-bg': '#f5fbff',
      '--hk-editor-line': '#e3f3ff',
      '--hk-menu-bg': '#e9f6ff',
      '--hk-selection': '#cceaff'
    },
    'purple-white': {
      '--hk-bg': '#fbf9ff',
      '--hk-surface': '#ffffff',
      '--hk-surface-blue': '#f0eaff',
      '--hk-surface-blue-strong': '#e4d8ff',
      '--hk-primary': '#7b61d8',
      '--hk-primary-strong': '#5941b6',
      '--hk-success': '#25a866',
      '--hk-danger': '#e54b61',
      '--hk-text': '#2e2748',
      '--hk-text-muted': '#6b6284',
      '--hk-border': '#d1c4ee',
      '--hk-border-strong': '#ad98df',
      '--hk-disabled': '#9a91ac',
      '--hk-shadow': '0 14px 32px rgba(82, 60, 145, 0.18)',
      '--hk-editor-bg': '#f8f4ff',
      '--hk-editor-line': '#eee7ff',
      '--hk-menu-bg': '#eee7ff',
      '--hk-selection': '#ddcffb'
    },
    black: {
      '--hk-bg': '#111418',
      '--hk-surface': '#191d23',
      '--hk-surface-blue': '#202b33',
      '--hk-surface-blue-strong': '#263847',
      '--hk-primary': '#38a8ef',
      '--hk-primary-strong': '#7fd0ff',
      '--hk-success': '#48c47d',
      '--hk-danger': '#f06262',
      '--hk-text': '#e7eef7',
      '--hk-text-muted': '#a2b3c4',
      '--hk-border': '#354352',
      '--hk-border-strong': '#4c6680',
      '--hk-disabled': '#6d7a87',
      '--hk-shadow': '0 14px 32px rgba(0, 0, 0, 0.34)',
      '--hk-editor-bg': '#15191f',
      '--hk-editor-line': '#202832',
      '--hk-menu-bg': '#20252d',
      '--hk-selection': '#34495e'
    },
    'dark-blue': {
      '--hk-bg': '#101927',
      '--hk-surface': '#162235',
      '--hk-surface-blue': '#1d3047',
      '--hk-surface-blue-strong': '#243e5b',
      '--hk-primary': '#35a9ff',
      '--hk-primary-strong': '#8bd3ff',
      '--hk-success': '#4cc884',
      '--hk-danger': '#ff6b6b',
      '--hk-text': '#eaf4ff',
      '--hk-text-muted': '#a7bad0',
      '--hk-border': '#314a65',
      '--hk-border-strong': '#4f769e',
      '--hk-disabled': '#75889d',
      '--hk-shadow': '0 14px 32px rgba(2, 10, 22, 0.36)',
      '--hk-editor-bg': '#121f30',
      '--hk-editor-line': '#1d3047',
      '--hk-menu-bg': '#1d3047',
      '--hk-selection': '#294b6d'
    }
  };

  return {
    ...palettes[settings.theme],
    color: settings.fontColor,
    fontFamily: settings.fontFamily,
    fontSize: settings.fontSize
  } as CSSProperties;
}

function isDarkInterfaceTheme(theme: InterfaceSettingsState['theme']): boolean {
  return theme === 'black' || theme === 'dark-blue';
}

function getWindowChromeColors(theme: InterfaceSettingsState['theme']): {
  backgroundColor: string;
  symbolColor: string;
} {
  const colors: Record<InterfaceSettingsState['theme'], { backgroundColor: string; symbolColor: string }> = {
    'gray-white': { backgroundColor: '#eef3f8', symbolColor: '#263446' },
    'blue-white': { backgroundColor: '#e9f6ff', symbolColor: '#18324a' },
    'purple-white': { backgroundColor: '#eee7ff', symbolColor: '#2e2748' },
    black: { backgroundColor: '#20252d', symbolColor: '#e7eef7' },
    'dark-blue': { backgroundColor: '#1d3047', symbolColor: '#eaf4ff' }
  };
  return colors[theme];
}

function getMonacoThemeName(theme: InterfaceSettingsState['theme']): string {
  return `hk-${theme}`;
}

function updateOptionBit(
  state: WorkbenchState,
  register: OptionRegister,
  bit: string,
  enabled: boolean,
  dispatch: Dispatch<WorkbenchAction>
): void {
  const value = setOptionBitValue(getOptionValue(state, register), bit, enabled);
  dispatch({ type: 'option-value-set', registerName: register.name, value });
}

async function readTargetOption(state: WorkbenchState, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  if (!state.projectPath) {
    dispatch({
      type: 'option-write-completed',
      success: false,
      message: 'Open or create a .hkproj before reading OPTION.',
      logLines: []
    });
    return;
  }

  const result = await window.hkIde?.readOption(state.projectPath);
  if (!result) return;

  if (result.ok) {
    const value = result.value;
    if (value.ok) {
      dispatch({
        type: 'option-values-loaded',
        values: mapOptionBytesToRegisterValues(value.startAddress, value.values),
        message: value.message,
        logLines: value.logLines
      });
    } else {
      dispatch({
        type: 'option-write-completed',
        success: false,
        message: value.message,
        logLines: value.logLines
      });
    }
  } else {
    dispatch({
      type: 'option-write-completed',
      success: false,
      message: `${result.error.code}: ${result.error.message}`,
      logLines: []
    });
  }
}

async function writeTargetOption(state: WorkbenchState, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  if (!state.projectPath) {
    dispatch({
      type: 'option-write-completed',
      success: false,
      message: 'Open or create a .hkproj before writing OPTION.',
      logLines: []
    });
    return;
  }

  const payload = getOptionWritePayload(state);
  const result = await window.hkIde?.writeOption(state.projectPath, payload.values, payload.startAddress);
  if (!result) return;

  if (result.ok) {
    dispatch({
      type: 'option-write-completed',
      success: result.value.ok,
      message: result.value.message,
      logLines: result.value.logLines,
      ...(result.value.verifyMismatch ? { verifyMismatch: result.value.verifyMismatch } : {}),
      ...(result.value.ok
        ? { baselineValues: mapOptionBytesToRegisterValues(result.value.startAddress, result.value.values) }
        : {})
    });
  } else {
    dispatch({
      type: 'option-write-completed',
      success: false,
      message: `${result.error.code}: ${result.error.message}`,
      logLines: []
    });
  }
}

async function buildCurrentProject(
  state: WorkbenchState,
  dispatch: Dispatch<WorkbenchAction>,
  options: { currentFileOnly?: boolean } = {}
): Promise<DebugBuildContext | null> {
  if (!state.projectPath) {
    const defaultProject = await window.hkIde?.openExampleProject('blink-c');
    if (!defaultProject) {
      dispatch({ type: 'append-log', line: '[build] IDE project services are unavailable.' });
      return null;
    }
    if (!defaultProject.ok) {
      dispatch({
        type: 'append-log',
        line: `[build] ${defaultProject.error.code}: ${defaultProject.error.message}`
      });
      return null;
    }
    dispatch({
      type: 'project-loaded',
      projectPath: defaultProject.value.projectPath,
      projectName: defaultProject.value.project.name,
      projectFiles: defaultProject.value.project.files,
      project: defaultProject.value.project
    });
    await loadProjectEditorFiles(defaultProject.value.projectPath, defaultProject.value.project.files, dispatch);
    dispatch({ type: 'append-log', line: `[build] Default example opened: ${defaultProject.value.projectPath}` });
    const built = await buildProjectPath(defaultProject.value.projectPath, dispatch);
    if (!built) return null;
    return {
      ...built,
      projectPath: defaultProject.value.projectPath,
      project: defaultProject.value.project
    };
  }

  const api = window.hkIde;
  if (!api) {
    dispatch({ type: 'append-log', line: '[build] IDE project services are unavailable.' });
    return null;
  }

  const activeFile = state.activeEditorTab ? state.editorFiles[state.activeEditorTab] : undefined;
  const onlySourcePaths =
    options.currentFileOnly && activeFile?.path
      ? [activeFile.path.replace(/\\/g, '/')]
      : undefined;

  if (options.currentFileOnly && !onlySourcePaths) {
    dispatch({
      type: 'append-log',
      line: '[build] Compile current file requires an active C/ASM editor tab.'
    });
    return null;
  }

  const result = await runProjectBuildWorkflow(
    {
      projectPath: state.projectPath,
      project: state.project,
      editorFiles: Object.values(state.editorFiles),
      onlySourcePaths
    },
    api
  );

  for (const tabId of result.savedTabIds) {
    dispatch({ type: 'editor-file-saved', tabId });
  }

  if (!result.ok) {
    dispatch({
      type: 'append-log',
      line: `[build] ${result.stage} failed: ${result.code}: ${result.message}`
    });
    return null;
  }

  dispatch({
    type: 'build-completed',
    success: result.build.success,
    transcript: result.build.transcript,
    artifacts: result.build.artifacts,
    sourceMap: result.build.sourceMap,
    diagnostics: result.build.diagnostics
  });
  return {
    projectPath: state.projectPath,
    project: state.project,
    buildSourceMap: result.build.sourceMap,
    buildSuccess: result.build.success
  };
}

async function buildProjectPath(projectPath: string, dispatch: Dispatch<WorkbenchAction>): Promise<DebugBuildContext | null> {
  const result = await window.hkIde?.buildProject(projectPath);
  if (!result) return null;
  if (result.ok) {
    dispatch({
      type: 'build-completed',
      success: result.value.success,
      transcript: result.value.transcript,
      artifacts: result.value.artifacts,
      sourceMap: result.value.sourceMap,
      diagnostics: result.value.diagnostics
    });
    return {
      projectPath,
      buildSourceMap: result.value.sourceMap,
      buildSuccess: result.value.success
    };
  } else {
    dispatch({ type: 'append-log', line: `[build] ${result.error.code}: ${result.error.message}` });
    return null;
  }
}

async function ensureDebugSourceMapReady(
  state: WorkbenchState,
  dispatch: Dispatch<WorkbenchAction>
): Promise<DebugBuildContext | null> {
  const existingBuildIssue = getExistingDebugBuildIssue(state);
  if (existingBuildIssue) {
    dispatchDebugFailure(state, dispatch, existingBuildIssue.code, existingBuildIssue.message);
    return null;
  }

  if (!hasBinaryArtifact(state.buildArtifacts)) {
    dispatchDebugFailure(
      state,
      dispatch,
      'DEBUG_BUILD_REQUIRED',
      'Build the project successfully before starting debug.'
    );
    return null;
  }

  if (state.buildSourceMap.length > 0) {
    return {
      projectPath: state.projectPath,
      project: state.project,
      buildSourceMap: state.buildSourceMap,
      buildSuccess: state.buildStatus === 'SUCCESS'
    };
  }

  dispatchDebugFailure(
    state,
    dispatch,
    'DEBUG_SOURCE_MAP_MISSING',
    'The last build produced no source map entries. Build the project successfully before debugging.'
  );
  return null;
}

function getExistingDebugBuildIssue(
  state: WorkbenchState
): { code: string; message: string } | null {
  if (state.buildStatus !== 'SUCCESS') {
    return {
      code: 'DEBUG_BUILD_REQUIRED',
      message: 'Build the project successfully before starting debug.'
    };
  }

  if (Object.values(state.editorFiles).some((file) => file.dirty)) {
    return {
      code: 'DEBUG_BUILD_STALE',
      message: 'Source files changed after the last successful build. Save and rebuild before debugging.'
    };
  }

  return null;
}

function hasBinaryArtifact(artifacts: Array<{ kind: string }>): boolean {
  return artifacts.some((artifact) => artifact.kind === 'bin');
}

function dispatchDebugFailure(
  state: WorkbenchState,
  dispatch: Dispatch<WorkbenchAction>,
  code: string,
  message: string
): void {
      dispatch({
        type: 'hardware-debug-result',
    success: false,
    code,
    status: state.debugStatus === 'Entering hardware debug...' ? 'Stopped' : state.debugStatus,
    message,
    logLines: []
  });
}

function resolveEditorFileFullPath(state: WorkbenchState, filePath: string): string {
  if (!state.projectPath) return filePath;
  const projectDirectory = state.projectPath.replace(/[\\/][^\\/]+$/, '');
  return `${projectDirectory}\\${filePath.replace(/\//g, '\\')}`;
}

async function copyTextToClipboard(text: string, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error('Clipboard is unavailable.');
    }
    await navigator.clipboard.writeText(text);
    dispatch({ type: 'append-log', line: `[editor] Copied ${text}` });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Clipboard is unavailable.';
    dispatch({ type: 'append-log', line: `[editor] Copy failed: ${message}` });
  }
}

async function showEditorFileInFolder(
  state: WorkbenchState,
  filePath: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  if (!state.projectPath) {
    dispatch({ type: 'append-log', line: '[editor] Open a disk project before locating files.' });
    return;
  }

  const result = await window.hkIde?.showProjectFileInFolder(state.projectPath, filePath);
  if (!result) {
    dispatch({ type: 'append-log', line: '[editor] File location service is unavailable.' });
    return;
  }
  dispatch({
    type: 'append-log',
    line: result.ok
      ? `[editor] Opened containing folder for ${filePath}`
      : `[editor] ${result.error.code}: ${result.error.message}`
  });
}

async function openProjectLocationPath(projectPath: string, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  const projectFileName = projectPath.split(/[\\/]/).pop();
  if (!projectFileName) {
    dispatch({ type: 'append-log', line: '[project] PROJECT_PATH_INVALID: Cannot locate generated project.' });
    return;
  }

  const result = await window.hkIde?.showProjectFileInFolder(projectPath, projectFileName);
  if (!result) {
    dispatch({ type: 'append-log', line: '[project] Project location service is unavailable.' });
    return;
  }

  dispatch({
    type: 'append-log',
    line: result.ok
      ? `[project] Opened project location for ${projectPath}`
      : `[project] ${result.error.code}: ${result.error.message}`
  });
}

async function generateKunPreview(state: WorkbenchState, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  if (!state.projectPath) {
    dispatch({
      type: 'kun-preview-completed',
      result: {
        ok: false,
        code: 'KUN_PROJECT_REQUIRED',
        message: 'Open or create a .hkproj project before running Kun AI.',
        attempts: [],
        logLines: ['[ai] Open or create a .hkproj project before running Kun AI.']
      }
    });
    return;
  }

  const activeFile = state.editorFiles[state.activeEditorTab];
  const result = await window.hkIde?.generateKunPreview(
    state.projectPath,
    `Review and improve ${activeFile?.path ?? state.activeEditorTab} for the HK64S8x target.`,
    activeFile?.path
  );
  if (!result) return;

  if (result.ok) {
    dispatch({ type: 'kun-preview-completed', result: result.value });
  } else {
    dispatch({
      type: 'kun-preview-completed',
      result: {
        ok: false,
        code: result.error.code,
        message: result.error.message,
        attempts: [],
        logLines: [`[ai] ${result.error.code}: ${result.error.message}`]
      }
    });
  }
}

async function applyKunPreview(state: WorkbenchState, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  const preview = state.kunPreview;
  if (!preview?.ok) {
    dispatch({ type: 'append-log', line: '[ai] No approved preview is available to apply.' });
    return;
  }

  if (!state.projectPath) {
    dispatch({
      type: 'kun-apply-completed',
      result: {
        ok: false,
        code: 'KUN_PROJECT_REQUIRED',
        message: 'Open or create a .hkproj project before applying Kun AI output.',
        targetFile: preview.targetFile,
        diff: preview.diff,
        logLines: ['[ai] Open or create a .hkproj project before applying Kun AI output.']
      }
    });
    return;
  }

  dispatch({ type: 'append-log', line: `[ai] Applying Kun AI preview to ${preview.targetFile}.` });
  const result = await window.hkIde?.applyKunPreview(
    state.projectPath,
    preview.targetFile,
    preview.language,
    preview.content,
    preview.diff,
    true
  );
  if (!result) return;

  if (result.ok) {
    dispatch({ type: 'kun-apply-completed', result: result.value });
  } else {
    dispatch({
      type: 'kun-apply-completed',
      result: {
        ok: false,
        code: result.error.code,
        message: result.error.message,
        targetFile: preview.targetFile,
        diff: preview.diff,
        logLines: [`[ai] ${result.error.code}: ${result.error.message}`]
      }
    });
  }
}

async function ensureLatestBuildForFlash(
  state: WorkbenchState,
  dispatch: Dispatch<WorkbenchAction>,
  purpose: string
): Promise<DebugBuildContext | null> {
  dispatch({
    type: 'flash-log-appended',
    lines: [`[flash] Auto-building project before ${purpose}...`]
  });
  const buildContext = await buildCurrentProject(state, dispatch);
  if (!buildContext || !buildContext.buildSuccess) {
    dispatch({
      type: 'flash-completed',
      success: false,
      message: `\u70e7\u5f55\u524d\u81ea\u52a8\u7f16\u8bd1\u5931\u8d25\uff0c\u5df2\u4e2d\u6b62${purpose}\u3002`,
      logLines: []
    });
    return null;
  }

  return buildContext;
}

async function programCurrentProject(state: WorkbenchState, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  if (!state.projectPath) {
    dispatch({
      type: 'flash-completed',
      success: false,
      message: 'Open or create a .hkproj before downloading.',
      logLines: []
    });
    return;
  }

  const buildContext = await ensureLatestBuildForFlash(state, dispatch, '\u70e7\u5f55');
  if (!buildContext) return;

  const request = createProgramMtpRequest(
    buildContext.projectPath,
    state.project.flash.programOptionAfterMtp,
    getOptionWritePayload(state)
  );
  await programProjectPath(request.projectPath, dispatch, request.optionPayload);
}

async function programProjectPath(
  projectPath: string,
  dispatch: Dispatch<WorkbenchAction>,
  optionPayload?: OptionWritePayload
): Promise<boolean> {
  dispatch({ type: 'flash-started', message: '\u6b63\u5728\u70e7\u5f55...' });
  const result = await window.hkIde?.programMtp(projectPath, optionPayload);
  if (!result) return false;
  if (result.ok) {
    dispatch({
      type: 'flash-completed',
      success: result.value.ok,
      cancelled: result.value.code === 'FLASH_PROGRAM_CANCELLED',
      message: result.value.message,
      logLines: result.value.logLines,
      portPath: result.value.portPath,
      deviceInfo:
        result.value.chipLabel
          ? {
              chipLabel: result.value.chipLabel,
              firmwareVersion: result.value.firmwareVersion ?? '0.0',
              rawHex: result.value.deviceInfoHex ?? ''
            }
          : undefined
    });
    return result.value.ok;
  } else {
    dispatch({
      type: 'flash-completed',
      success: false,
      cancelled: false,
      message: `${result.error.code}: ${result.error.message}`,
      logLines: []
    });
    return false;
  }
}

async function programCurrentProjectOffline(state: WorkbenchState, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  if (!state.projectPath) {
    dispatch({
      type: 'flash-completed',
      success: false,
      message: 'Open or create a .hkproj before offline download.',
      logLines: []
    });
    return;
  }

  const buildContext = await ensureLatestBuildForFlash(state, dispatch, '\u79bb\u7ebf\u4e0b\u8f7d');
  if (!buildContext) return;

  dispatch({ type: 'flash-started', message: '\u6b63\u5728\u79bb\u7ebf\u4e0b\u8f7d...' });
  const result = await window.hkIde?.programOffline(buildContext.projectPath);
  if (!result) return;
  if (result.ok) {
    dispatch({
      type: 'flash-completed',
      success: result.value.ok,
      cancelled: result.value.code === 'FLASH_OFFLINE_PROGRAM_CANCELLED',
      message: result.value.message,
      logLines: result.value.logLines
    });
  } else {
    dispatch({
      type: 'flash-completed',
      success: false,
      cancelled: false,
      message: `${result.error.code}: ${result.error.message}`,
      logLines: []
    });
  }
}

async function resetCurrentTarget(
  state: WorkbenchState,
  dispatch: Dispatch<WorkbenchAction>,
  mode: 'power' | 'software' = 'power'
): Promise<void> {
  if (!state.projectPath) {
    dispatch({
      type: 'flash-completed',
      success: false,
      message: 'Open or create a .hkproj before resetting the target.',
      logLines: []
    });
    return;
  }

  const result = await window.hkIde?.resetTarget(state.projectPath, mode);
  if (!result) return;
  if (result.ok) {
    dispatch({
      type: 'flash-completed',
      success: result.value.ok,
      message: result.value.message,
      logLines: result.value.logLines
    });
  } else {
    dispatch({
      type: 'flash-completed',
      success: false,
      message: `${result.error.code}: ${result.error.message}`,
      logLines: []
    });
  }
}

async function setHardwareBreakpointFromInput(
  stateRef: MutableRefObject<WorkbenchState>,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const state = stateRef.current;
  const address = parseDebugAddress(state.debugBreakpointAddressInput);
  if (address === null) {
    dispatch({
      type: 'hardware-debug-result',
      success: false,
      status: state.debugStatus,
      message: `Invalid breakpoint address: ${state.debugBreakpointAddressInput}`,
      logLines: []
    });
    return;
  }

  await runHardwareDebugCommand(stateRef, 'setBreakpoint', dispatch, address);
}

async function toggleHardwareBreakpointAtCursor(
  stateRef: MutableRefObject<WorkbenchState>,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  await toggleHardwareBreakpointAtLine(stateRef, stateRef.current.cursorPosition.line, dispatch);
}

async function toggleHardwareBreakpointAtLine(
  stateRef: MutableRefObject<WorkbenchState>,
  line: number,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const ready = await ensureDebugSourceMapReady(stateRef.current, dispatch);
  if (!ready) {
    return;
  }

  const state = stateRef.current;
  const resolved = resolveActiveSourceLineBreakpoint(ready.buildSourceMap, state, line);
  if (!resolved.ok) {
    dispatch({ type: 'append-log', line: `[debug] ${resolved.message}` });
    return;
  }

  if (!resolved.exact) {
    dispatch({
      type: 'append-log',
      line:
        `[debug] ${resolved.sourceName}:${line} has no exact mapping; using ${resolved.sourceName}:${resolved.line} (${formatDebugAddress(resolved.address)}).`
    });
  }

  const existingSourceBreakpoint = state.sourceBreakpoints.find(
    (breakpoint) =>
      normalizeDebugSourceName(breakpoint.sourceName) === normalizeDebugSourceName(resolved.sourceName)
      && breakpoint.line === line
  );
  if (existingSourceBreakpoint) {
    const cleared = await runHardwareDebugCommand(stateRef, 'clearBreakpoint', dispatch, existingSourceBreakpoint.address);
    if (cleared) {
      dispatch({
        type: 'source-breakpoint-cleared',
        sourceName: resolved.sourceName,
        line
      });
    }
    return;
  }

  const existing = state.hardwareBreakpoints[0];
  if (
    state.project.debug.simulator === 'hardware'
    && existing !== undefined
    && (existing & 0xffff) !== resolved.address
  ) {
    dispatch({
      type: 'append-log',
      line:
        `[debug] Hardware supports one breakpoint; replacing `
        + `${formatDebugAddress(existing)} with ${formatDebugAddress(resolved.address)}.`
    });
  }

  const set = await runHardwareDebugCommand(stateRef, 'setBreakpoint', dispatch, resolved.address);
  if (set) {
    dispatch({
      type: 'source-breakpoint-set',
      simulator: state.project.debug.simulator,
      breakpoint: {
        sourceName: resolved.sourceName,
        line,
        address: resolved.address,
        mappedLine: resolved.line,
        exact: resolved.exact
      }
    });
  }
}

async function runHardwareDebugToCursor(
  stateRef: MutableRefObject<WorkbenchState>,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const ready = await ensureDebugSourceMapReady(stateRef.current, dispatch);
  if (!ready) {
    return;
  }

  const state = stateRef.current;
  const resolved = resolveActiveSourceLineBreakpoint(ready.buildSourceMap, state, state.cursorPosition.line);
  if (!resolved.ok) {
    dispatch({ type: 'append-log', line: `[debug] ${resolved.message}` });
    return;
  }

  if (!resolved.exact) {
    dispatch({
      type: 'append-log',
      line:
        `[debug] ${resolved.sourceName}:${state.cursorPosition.line} has no exact mapping; using ${resolved.sourceName}:${resolved.line} (${formatDebugAddress(resolved.address)}).`
    });
  }

  dispatch({
    type: 'append-log',
    line: `[debug] Run to cursor requested at ${resolved.sourceName}:${resolved.line} (${formatDebugAddress(resolved.address)}).`
  });
  await runTemporaryBreakpointToCursor(resolved.address, (command, address) =>
    runHardwareDebugCommand(stateRef, command, dispatch, address)
  );
}

function resolveActiveSourceLineBreakpoint(
  sourceMap: BuildSourceMapInfo[],
  state: WorkbenchState,
  line: number
): { ok: true; address: number; sourceName: string; line: number; exact: boolean } | { ok: false; message: string } {
  const activeFile = state.editorFiles[state.activeEditorTab];
  if (!activeFile) {
    return { ok: false, message: 'No active editor file is available for breakpoint mapping.' };
  }

  const resolved = resolveSourceLineBreakpoint(sourceMap, activeFile.path, line);
  if (resolved === null) {
    return {
      ok: false,
      message: `${activeFile.path}:${line} has no generated MTP mapping. Build the project first or choose a generated line.`
    };
  }

  return {
    ok: true,
    address: resolved.address,
    sourceName: activeFile.path,
    line: resolved.line,
    exact: resolved.exact
  };
}

function normalizeDebugSourceName(sourceName: string): string {
  return sourceName.replace(/\\/g, '/').toLowerCase();
}

async function runHardwareDebugCommand(
  stateRef: MutableRefObject<WorkbenchState>,
  command: HardwareDebugCommand,
  dispatch: Dispatch<WorkbenchAction>,
  address?: number
): Promise<boolean> {
  let state = stateRef.current;
  let debugContext: DebugBuildContext | null = null;
  if (command === 'enter') {
    debugContext = await ensureDebugSourceMapReady(stateRef.current, dispatch);
    if (!debugContext) {
      return false;
    }
    state = stateRef.current;
  }

  const result = await window.hkIde?.hardwareDebug(
    command,
    command === 'enter' ? (debugContext?.projectPath ?? state.projectPath) : undefined,
    address,
    command === 'enter' ? (debugContext?.project?.debug.simulator ?? state.project.debug.simulator) : undefined
  );
  if (!result) return false;

  if (result.ok) {
    dispatch({
      type: 'hardware-debug-result',
      success: result.value.ok,
      code: result.value.code,
      status: result.value.status ?? state.debugStatus,
      message: formatDebugCommandMessage(result.value.code, result.value.message, command),
      address: result.value.address,
      breakpoints: result.value.breakpoints,
      sfr: result.value.sfr,
        sram: result.value.sram,
        warning: result.value.warning,
        silent: result.value.silent,
        logLines: result.value.logLines
    });
    return result.value.ok;
  } else {
    dispatch({
      type: 'hardware-debug-result',
      success: false,
      status: state.debugStatus,
      message: formatDebugCommandMessage(result.error.code, result.error.message, command),
      logLines: []
    });
    return false;
  }
}

function formatDebugCommandMessage(code: string | undefined, message: string, command: HardwareDebugCommand): string {
  if (code === 'DEBUG_SESSION_INACTIVE') {
    return `Debug session is inactive. Start Debug before using ${formatDebugCommandLabel(command)}.`;
  }

  if (code === 'DEBUG_SOURCE_MAP_MISSING') {
    return `DEBUG_SOURCE_MAP_MISSING: ${message}`;
  }

  if (code === 'DEBUG_BUILD_STALE' || code === 'DEBUG_BUILD_FAILED') {
    return `${code}: ${message}`;
  }

  if (code === 'DEBUG_TRANSPORT_UNAVAILABLE') {
    return `DEBUG_TRANSPORT_UNAVAILABLE: ${message}`;
  }

  if (code === 'DEBUG_PORT_UNAVAILABLE') {
    return `DEBUG_PORT_UNAVAILABLE: ${message}`;
  }

  return message;
}

function formatDebugCommandLabel(command: HardwareDebugCommand): string {
  switch (command) {
    case 'run':
      return 'Run';
    case 'step':
      return 'Step';
    case 'stepOver':
      return 'Step Over';
    case 'stop':
      return 'Stop';
    case 'refreshState':
      return 'Refresh';
    case 'setBreakpoint':
      return 'Set Breakpoint';
    case 'clearBreakpoint':
    case 'clearAllBreakpoints':
      return 'Clear Breakpoint';
    case 'pollBreakpointStop':
      return 'Breakpoint Poll';
    case 'enter':
      return 'Enter Debug';
    case 'exit':
      return 'Exit Debug';
  }
}

function formatDebugAddress(address: number): string {
  return `0x${(address & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

async function runActiveTestWindow(state: WorkbenchState, dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  if (!state.projectPath) {
    dispatch({
      type: 'test-window-result',
      success: false,
      windowId: state.activeTestWindow,
      message: 'Open or create a .hkproj before running device test mode.',
      bytes: [],
      logLines: []
    });
    return;
  }

  const result = await window.hkIde?.runTestWindow(
    state.projectPath,
    state.activeTestWindow,
    state.project.debug.simulator,
    {
      writerIteration: state.testWriterIteration,
      wordCount: state.testWriterWordCount
    }
  );
  if (!result) return;

  if (result.ok) {
    dispatch({
      type: 'test-window-result',
      success: result.value.ok,
      windowId: result.value.windowId,
      execution: result.value.execution,
      message: result.value.message,
      bytes: result.value.bytes,
      logLines: result.value.logLines
    });
  } else {
    dispatch({
      type: 'test-window-result',
      success: false,
      windowId: state.activeTestWindow,
      message: `${result.error.code}: ${result.error.message}`,
      bytes: [],
      logLines: []
    });
  }
}

async function openProject(dispatch: Dispatch<WorkbenchAction>): Promise<void> {
  const result = await window.hkIde?.openProjectWithDialog();
  if (!result) return;
  if (result.ok) {
    dispatch({
      type: 'project-loaded',
      projectPath: result.value.projectPath,
      projectName: result.value.project.name,
      projectFiles: result.value.project.files,
      project: result.value.project
    });
    await loadProjectEditorFiles(result.value.projectPath, result.value.project.files, dispatch);
  } else {
    dispatch({ type: 'append-log', line: `[project] ${result.error.code}: ${result.error.message}` });
  }
}

async function openProjectPath(projectPath: string, dispatch: Dispatch<WorkbenchAction>): Promise<boolean> {
  const result = await window.hkIde?.openProject(projectPath);
  if (!result) return false;
  if (result.ok) {
    dispatch({
      type: 'project-loaded',
      projectPath: result.value.projectPath,
      projectName: result.value.project.name,
      projectFiles: result.value.project.files,
      project: result.value.project
    });
    await loadProjectEditorFiles(result.value.projectPath, result.value.project.files, dispatch);
    return true;
  }

  dispatch({ type: 'append-log', line: `[project] ${result.error.code}: ${result.error.message}` });
  return false;
}

async function openExampleProject(dispatch: Dispatch<WorkbenchAction>, exampleId = 'blink-c'): Promise<void> {
  const result = await window.hkIde?.openExampleProject(exampleId);
  if (!result) return;

  if (result.ok) {
    dispatch({
      type: 'project-loaded',
      projectPath: result.value.projectPath,
      projectName: result.value.project.name,
      projectFiles: result.value.project.files,
      project: result.value.project
    });
    await loadProjectEditorFiles(result.value.projectPath, result.value.project.files, dispatch);
    dispatch({ type: 'append-log', line: `[project] Opened example ${result.value.projectPath}` });
  } else {
    dispatch({ type: 'append-log', line: `[project] ${result.error.code}: ${result.error.message}` });
  }
}

async function createProject(projectName: string, dispatch: Dispatch<WorkbenchAction>, targetMcu?: string): Promise<void> {
  const normalizedProjectName = projectName.trim();
  if (!normalizedProjectName) {
    dispatch({ type: 'append-log', line: '[project] PROJECT_NAME_MISSING: \u9879\u76ee\u540d\u79f0\u4e0d\u80fd\u4e3a\u7a7a\u3002' });
    return;
  }
  const result = await window.hkIde?.createProjectWithDialog(normalizedProjectName, targetMcu);
  if (!result) return;
  if (result.ok) {
    dispatch({
      type: 'project-loaded',
      projectPath: result.value.projectPath,
      projectName: result.value.project.name,
      projectFiles: result.value.project.files,
      project: result.value.project
    });
    await loadProjectEditorFiles(result.value.projectPath, result.value.project.files, dispatch, { mainOnly: true });
    dispatch({ type: 'append-log', line: `[project] Created ${result.value.projectPath}` });
  } else {
    dispatch({ type: 'append-log', line: `[project] ${result.error.code}: ${result.error.message}` });
  }
}

async function loadProjectEditorFiles(
  projectPath: string,
  projectFiles: ProjectSourceFile[],
  dispatch: Dispatch<WorkbenchAction>,
  options: { mainOnly?: boolean } = {}
): Promise<void> {
  const editableFiles = projectFiles.filter((file) =>
    (file.type === 'c' || file.type === 'header' || file.type === 'asm') && (!options.mainOnly || file.role === 'main')
  );
  const loaded = [];

  for (const file of editableFiles) {
    const result = await window.hkIde?.readProjectFile(projectPath, file.path);
    if (!result) continue;
    if (result.ok) {
      loaded.push({
        tabId: createEditorTabId(file.path, projectFiles.map((candidate) => candidate.path)),
        path: result.value.filePath,
        language: file.type === 'asm' ? 'asm' : 'c',
        value: result.value.content
      });
    } else {
      dispatch({ type: 'append-log', line: `[file] ${result.error.code}: ${result.error.message}` });
    }
  }

  if (loaded.length > 0) {
    dispatch({ type: 'editor-files-loaded', files: loaded });
  }
}

async function openProjectTreeFile(
  state: WorkbenchState,
  file: ProjectTreeFile,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const tabId = file.tabId;
  if (state.editorFiles[tabId]) {
    dispatch({ type: 'select-editor-tab', tabId });
    return;
  }

  const inMemoryFile = resolveProjectTreeEditorFile(state, file);
  if (inMemoryFile) {
    dispatch({ type: 'editor-file-opened', file: inMemoryFile });
    return;
  }

  if (!state.projectPath) {
    dispatch({ type: 'append-log', line: `[file] ${file.path} is not available until a project is opened.` });
    return;
  }

  const result = await window.hkIde?.readProjectFile(state.projectPath, file.path);
  if (!result) return;
  if (result.ok) {
    dispatch({
      type: 'editor-file-opened',
      file: {
        tabId,
        path: result.value.filePath,
        language: file.type === 'asm' ? 'asm' : 'c',
        value: result.value.content
      }
    });
  } else {
    dispatch({ type: 'append-log', line: `[file] ${result.error.code}: ${result.error.message}` });
  }
}

async function navigateToSourceMapEntry(
  state: WorkbenchState,
  sourceMapIndex: number,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const entry = state.buildSourceMap[sourceMapIndex];
  if (!entry) return;

  if (!state.projectPath) {
    dispatch({ type: 'go-to-source-map-entry', sourceMapIndex });
    return;
  }

  const target = await resolveSourceMapEditorTarget(
    {
      projectPath: state.projectPath,
      sourceName: entry.sourceName,
      editorFiles: state.editorFiles,
      projectPaths: state.projectFiles.map((file) => file.path)
    },
    async (projectPath, sourceName) => {
      const result = await window.hkIde?.readProjectFile(projectPath, sourceName);
      if (!result) {
        return {
          ok: false,
          code: 'PROJECT_FILE_SERVICE_UNAVAILABLE',
          message: 'Project file service is unavailable.'
        };
      }
      if (!result.ok) {
        return {
          ok: false,
          code: result.error.code,
          message: result.error.message
        };
      }
      return { ok: true, content: result.value.content };
    }
  );

  if (!target.ok) {
    dispatch({
      type: 'append-log',
      line: `[mapping] ${target.code}: ${target.message}`
    });
    dispatch({ type: 'go-to-source-map-entry', sourceMapIndex });
    return;
  }

  if (target.file) {
    dispatch({ type: 'editor-file-opened', file: target.file });
  }
  dispatch({ type: 'go-to-source-map-entry', sourceMapIndex });
}

async function createProjectSubFolder(
  state: WorkbenchState,
  folderPathValue: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  if (!state.projectPath) {
    dispatch({ type: 'append-log', line: '[project] Open or create a .hkproj before creating folders.' });
    return;
  }

  const folderPath = folderPathValue.trim();
  if (!folderPath) return;

  const result = await window.hkIde?.createProjectFolder(state.projectPath, folderPath);
  if (!result) return;
  dispatch({
    type: 'append-log',
    line: result.ok
      ? `[project] Created folder ${result.value.folderPath}`
      : `[project] ${result.error.code}: ${result.error.message}`
  });
  if (result.ok) {
    dispatch({ type: 'project-folder-created', path: result.value.folderPath });
  }
}

async function addProjectCFileInFolder(
  state: WorkbenchState,
  filePathValue: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const filePath = filePathValue.trim();
  if (!filePath) return;

  const normalizedPath = filePath.replace(/\\/g, '/');
  if (!normalizedPath.toLowerCase().endsWith('.c')) {
    dispatch({ type: 'append-log', line: `[project] Only .c files can be added to project folders: ${normalizedPath}` });
    return;
  }

  await addProjectSourceFile(state, normalizedPath, createProjectFileStarter({ path: normalizedPath, type: 'c', role: 'source' }), dispatch);
}

async function addExternalCFileToFolder(
  state: WorkbenchState,
  groupId: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  if (!state.projectPath) {
    dispatch({ type: 'append-log', line: '[project] Open or create a .hkproj before adding external files.' });
    return;
  }

  const selected = await window.hkIde?.selectExternalCFile();
  if (!selected) return;
  if (!selected.ok) {
    dispatch({ type: 'append-log', line: `[project] ${selected.error.code}: ${selected.error.message}` });
    return;
  }

  const folderPath = groupId === 'root' ? 'src' : groupId;
  await addProjectSourceFile(state, `${folderPath}/${selected.value.fileName}`, selected.value.content, dispatch);
}

async function addProjectSourceFile(
  state: WorkbenchState,
  filePath: string,
  content: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const file: ProjectSourceFile = { path: filePath.replace(/\\/g, '/'), type: 'c', role: 'source' };
  const project = upsertProjectFile(state.project, file);

  if (state.projectPath) {
    const writeResult = await window.hkIde?.writeProjectFile(state.projectPath, file.path, content);
    if (writeResult && !writeResult.ok) {
      dispatch({ type: 'append-log', line: `[file] ${writeResult.error.code}: ${writeResult.error.message}` });
      return;
    }
    await saveProjectConfig(state.projectPath, project, dispatch);
  } else {
    dispatch({ type: 'append-log', line: '[project] Save or open a .hkproj before persisting project files.' });
  }

  dispatch({ type: 'project-file-added', file, content });
  if (state.projectPath) {
    dispatch({
      type: 'editor-file-saved',
      tabId: createEditorTabId(file.path, project.files.map((candidate) => candidate.path))
    });
  }
}

async function removeProjectFileByPath(
  state: WorkbenchState,
  filePath: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const normalizedPath = filePath.replace(/\\/g, '/');

  const project = {
    ...state.project,
    files: state.project.files.filter((file) => file.path !== normalizedPath)
  };

  if (state.projectPath) {
    const deleteResult = await window.hkIde?.deleteProjectEntry(state.projectPath, normalizedPath);
    if (deleteResult && !deleteResult.ok) {
      dispatch({ type: 'append-log', line: `[file] ${deleteResult.error.code}: ${deleteResult.error.message}` });
      return;
    }
    await saveProjectConfig(state.projectPath, project, dispatch);
  }

  dispatch({ type: 'project-file-removed', path: normalizedPath });
}

async function deleteProjectFolder(
  state: WorkbenchState,
  groupId: string,
  dispatch: Dispatch<WorkbenchAction>
): Promise<void> {
  const folderPath = groupId.replace(/\\/g, '/');

  const prefix = `${folderPath}/`;
  const filesToRemove = state.project.files.filter((file) => file.path === folderPath || file.path.startsWith(prefix));
  const project = {
    ...state.project,
    files: state.project.files.filter((file) => !filesToRemove.includes(file))
  };

  if (state.projectPath) {
    const deleteResult = await window.hkIde?.deleteProjectEntry(state.projectPath, folderPath);
    if (deleteResult && !deleteResult.ok) {
      dispatch({ type: 'append-log', line: `[project] ${deleteResult.error.code}: ${deleteResult.error.message}` });
      return;
    }
    await saveProjectConfig(state.projectPath, project, dispatch);
  }

  for (const file of filesToRemove) {
    dispatch({ type: 'project-file-removed', path: file.path });
  }
  dispatch({ type: 'project-folder-deleted', path: folderPath });
  dispatch({ type: 'append-log', line: `[project] Deleted folder ${folderPath}` });
}

function inferProjectSourceFile(filePath: string): ProjectSourceFile {
  const normalizedPath = filePath.replace(/\\/g, '/');
  const lower = normalizedPath.toLowerCase();

  if (lower.endsWith('.asm') || lower.endsWith('.s')) {
    return { path: normalizedPath, type: 'asm', role: 'source' };
  }

  if (lower.endsWith('.h') || lower.endsWith('.inc')) {
    return { path: normalizedPath, type: 'header', role: 'include' };
  }

  if (lower.endsWith('.c')) {
    return { path: normalizedPath, type: 'c', role: 'source' };
  }

  return { path: normalizedPath, type: 'other', role: 'source' };
}

function upsertProjectFile(project: HkProjectV2, file: ProjectSourceFile): HkProjectV2 {
  const exists = project.files.some((candidate) => candidate.path === file.path);

  return {
    ...project,
    files: exists
      ? project.files.map((candidate) => (candidate.path === file.path ? file : candidate))
      : [...project.files, file]
  };
}

function createProjectFileStarter(file: ProjectSourceFile): string {
  if (file.type === 'asm') {
    return 'ORG 0\nNOP\nEND\n';
  }

  if (file.type === 'header') {
    const guard = file.path
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toUpperCase() || 'HK_PROJECT_HEADER';
    return `#ifndef ${guard}\n#define ${guard}\n\n#endif\n`;
  }

  if (file.type === 'c') {
    return '#include "hk64s8x.h"\n\nvoid module_init(void) {\n}\n';
  }

  return '';
}

function parseDebugAddress(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const parsed = Number.parseInt(trimmed.replace(/^0x/i, ''), 16);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 0xffff) return null;
  return parsed;
}

function ProjectWorkspaceContent({
  activeWorkspaceTab,
  activeTab,
  bookEntries,
  functionEntries,
  groups,
  isChinese,
  projectName,
  expandedNodes,
  templateEntries,
  onToggleNode,
  onProjectContextMenu,
  onFolderContextMenu,
  onCFileContextMenu,
  onSelectBook,
  onSelectFile,
  onSelectFunction,
  onSelectTemplate
}: {
  activeWorkspaceTab: ProjectWorkspaceTabId;
  activeTab: string;
  bookEntries: ProjectBookEntry[];
  functionEntries: ProjectFunctionEntry[];
  groups: ProjectTreeGroup[];
  isChinese: boolean;
  projectName: string;
  expandedNodes: Record<string, boolean>;
  templateEntries: ProjectTemplateEntry[];
  onToggleNode: (nodeId: string) => void;
  onProjectContextMenu: (event: MouseEvent<HTMLElement>) => void;
  onFolderContextMenu: (event: MouseEvent<HTMLElement>, group: ProjectTreeGroup) => void;
  onCFileContextMenu: (event: MouseEvent<HTMLElement>, file: ProjectTreeFile) => void;
  onSelectBook: (entry: ProjectBookEntry) => void;
  onSelectFile: (file: ProjectTreeFile) => void;
  onSelectFunction: (entry: ProjectFunctionEntry) => void;
  onSelectTemplate: (entry: ProjectTemplateEntry) => void;
}): JSX.Element {
  if (activeWorkspaceTab === 'books') {
    return (
      <div className="project-tree">
        {bookEntries.map((entry) => (
          <button
            key={entry.id}
            className={`tree-row workspace-entry ${entry.kind}`}
            onClick={() => onSelectBook(entry)}
          >
            {entry.kind === 'header' ? <FileText size={13} /> : <FolderOpen size={13} />}
            <span>{entry.label}</span>
          </button>
        ))}
      </div>
    );
  }

  if (activeWorkspaceTab === 'functions') {
    return (
      <div className="project-tree">
        {functionEntries.map((entry) => (
          <button
            key={entry.id}
            className={`tree-row workspace-entry ${activeTab === entry.tabId ? 'selected' : ''}`}
            onClick={() => onSelectFunction(entry)}
            title={`${entry.path}:${entry.line}`}
          >
            {entry.kind === 'label' ? <Hammer size={13} /> : <FileCode2 size={13} />}
            <span>{entry.label}</span>
            <small>{entry.path}</small>
          </button>
        ))}
      </div>
    );
  }

  if (activeWorkspaceTab === 'templates') {
    return (
      <div className="project-tree">
        {templateEntries.map((entry) => (
          <button
            key={entry.id}
            className="tree-row workspace-entry template"
            onClick={() => onSelectTemplate(entry)}
            title={entry.description}
          >
            {entry.language === 'asm' ? <Hammer size={13} /> : <FileCode2 size={13} />}
            <span>{entry.label}</span>
            <small>{entry.description}</small>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div
      className="project-tree"
      onContextMenu={(event) => {
        if (event.target === event.currentTarget) onProjectContextMenu(event);
      }}
    >
      <button
        className="tree-row root"
        onClick={() => onToggleNode('root')}
        onContextMenu={onProjectContextMenu}
      >
        <ChevronDown className={expandedNodes.root ? '' : 'collapsed'} size={13} />
        <Folder className="folder-icon" size={14} />
        <span>{isChinese ? '\u9879\u76ee' : 'Project'}: {projectName}</span>
      </button>
      {expandedNodes.root ? groups.map((group) => (
        <div className="tree-group" key={group.id}>
          <button
            className="tree-row target"
            onClick={() => onToggleNode(group.id)}
            onContextMenu={(event) => onFolderContextMenu(event, group)}
          >
            <ChevronDown className={expandedNodes[group.id] ? '' : 'collapsed'} size={13} />
            <Folder className="folder-icon" size={14} />
            <span>{group.label}</span>
          </button>
          {expandedNodes[group.id] ? group.files.map((file) => (
            <div className="tree-file-block" key={file.path}>
              {(() => {
                const hasIncludedHeaders = Boolean(file.includedHeaders?.length);
                const isFileExpanded = expandedNodes[file.path] !== false;

                return (
                  <>
              <button
                className={`tree-row file ${activeTab === file.tabId ? 'selected' : ''}`}
                onClick={() => onSelectFile(file)}
                onContextMenu={file.type === 'c' ? (event) => onCFileContextMenu(event, file) : undefined}
                title="Right-click for project actions"
              >
                {hasIncludedHeaders ? (
                  <ChevronDown
                    className={`tree-row-expander ${isFileExpanded ? '' : 'collapsed'}`}
                    size={13}
                    aria-label={`${isFileExpanded ? 'Collapse' : 'Expand'} included headers for ${file.label}`}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      onToggleNode(file.path);
                    }}
                  />
                ) : (
                  <span className="tree-row-expander-spacer" />
                )}
                {file.type === 'asm' ? <Hammer size={13} /> : <FileCode2 size={13} />}
                <span>{file.label}</span>
              </button>
                    {hasIncludedHeaders && isFileExpanded ? file.includedHeaders?.map((header) => (
                <button
                  key={`${file.path}:${header.path}`}
                  className={`tree-row file header-child ${activeTab === header.tabId ? 'selected' : ''}`}
                  onClick={() => onSelectFile(header)}
                  title={header.path}
                >
                  <FileText size={13} />
                  <span>{header.label}</span>
                </button>
                    )) : null}
                  </>
                );
              })()}
            </div>
          )) : null}
        </div>
      )) : null}
    </div>
  );
}

function getEditorContent(
  tabId: string,
  editorFiles: Record<string, { language: string; value: string }>
): { language: string; value: string } {
  return editorFiles[tabId] ?? { language: 'c', value: '' };
}

function getRegisterEntries(input: unknown, kind: string): RegisterEntryView[] {
  if (!input || typeof input !== 'object') return [];

  const registers = (input as { registers?: unknown }).registers;
  if (!registers || typeof registers !== 'object' || Array.isArray(registers)) return [];

  return Object.values(registers)
    .filter((register): register is RawRegisterEntry => isRegisterEntry(register, kind))
    .map((register) => ({
      name: readRegisterString(register.name),
      address: readRegisterString(register.address),
      addressInt: readRegisterNumber(register.address_int),
      kind: readRegisterString(register.kind),
      resetValue: readRegisterString(register.reset_value, '0x00'),
      description: readRegisterString(register.description),
      bitFields: normalizeRegisterBitFields(register.bit_fields),
      rawBitLines: readStringArray(register.raw_bit_lines)
    }))
    .sort((left, right) => left.addressInt - right.addressInt || left.name.localeCompare(right.name));
}

function isRegisterEntry(value: unknown, kind: string): value is RawRegisterEntry {
  return Boolean(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      readRegisterString((value as RawRegisterEntry).kind).toUpperCase() === kind.toUpperCase()
  );
}

function normalizeRegisterBitFields(value: unknown): RegisterBitFieldView[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];

  return Object.entries(value as Record<string, { field?: unknown; description?: unknown; details?: unknown }>)
    .map(([bit, field]) => {
      const fieldName = readRegisterString(field.field);
      return {
        bit,
        field: fieldName,
        description: readRegisterString(field.description),
        details: readStringArray(field.details),
        reserved: fieldName.toUpperCase() === 'RESERVED'
      };
    })
    .sort((left, right) => readRegisterBitNumber(right.bit) - readRegisterBitNumber(left.bit));
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function readRegisterString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function readRegisterNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
}

function readRegisterBitNumber(bit: string): number {
  const match = /bit(\d+)/i.exec(bit);
  return match ? Number(match[1]) : -1;
}

function getRegisterByteValue(bytes: number[], addressInt: number): number | null {
  const value = bytes[addressInt];
  return typeof value === 'number' && Number.isFinite(value) ? value & 0xff : null;
}

function formatRegisterBitSummary(register: RegisterEntryView): string {
  const significantBits = register.bitFields.filter((bitField) => !bitField.reserved);
  if (significantBits.length === 0) {
    return register.bitFields.length > 0 ? 'reserved' : '-';
  }

  return significantBits
    .slice(0, 3)
    .map((bitField) => bitField.field || bitField.bit)
    .join(', ');
}

function formatHexDword(value: number): string {
  return `0x${(value >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

function getOptionValue(state: WorkbenchState, register: OptionRegister): number {
  return state.optionValues[register.name] ?? parseOptionByteValue(register.resetValue);
}

function getOptionDefaultValue(register: OptionRegister): number {
  return parseOptionByteValue(register.resetValue);
}

function getOptionReadbackValue(state: WorkbenchState, register: OptionRegister): number | null {
  if (state.optionVerifyMismatch?.registerName === register.name) {
    return state.optionVerifyMismatch.actual & 0xff;
  }
  if (state.optionBaseline && Object.prototype.hasOwnProperty.call(state.optionBaseline, register.name)) {
    return state.optionBaseline[register.name] & 0xff;
  }
  return null;
}

function getOptionChangedBits(fromValue: number, toValue: number, register: OptionRegister): string[] {
  const changedMask = (fromValue ^ toValue) & 0xff;
  if (changedMask === 0) return [];
  const changedBits: string[] = [];
  for (const bitField of register.bitFields) {
    const match = /^bit(\d+)$/i.exec(bitField.bit);
    const bit = match ? Number(match[1]) : -1;
    if (bit < 0 || bit > 7) continue;
    if ((changedMask & (1 << bit)) === 0) continue;
    changedBits.push(`${bitField.bit}/${bitField.field}`);
  }
  if (changedBits.length === 0) {
    for (let bit = 0; bit < 8; bit += 1) {
      if ((changedMask & (1 << bit)) !== 0) changedBits.push(`bit${bit}`);
    }
  }
  return changedBits;
}

function optionBitListHasBit(bits: string[], bit: string): boolean {
  return bits.some((entry) => entry === bit || entry.startsWith(`${bit}/`));
}

function formatOptionRawHex(state: WorkbenchState): string {
  if (optionRegisters.length === 0) return '(none)';
  return optionRegisters
    .map((register) => {
      const value = getOptionValue(state, register);
      return `${register.address}=${value.toString(16).toUpperCase().padStart(2, '0')}`;
    })
    .join(' ');
}

function mapOptionBytesToRegisterValues(startAddress: number, values: number[]): Record<string, number> {
  const mapped: Record<string, number> = {};
  for (const register of optionRegisters) {
    const index = register.addressInt - startAddress;
    if (index >= 0 && index < values.length) {
      mapped[register.name] = values[index] & 0xff;
    }
  }
  return mapped;
}

function getOptionWritePayload(state: WorkbenchState): { startAddress: number; values: number[] } {
  const startAddress = Math.min(...optionRegisters.map((register) => register.addressInt));
  const endAddress = Math.max(...optionRegisters.map((register) => register.addressInt));
  return {
    startAddress,
    values: Array.from({ length: endAddress - startAddress + 1 }, (_value, index) => {
      const address = startAddress + index;
      const register = optionRegisters.find((candidate) => candidate.addressInt === address);
      return register ? getOptionValue(state, register) : 0;
    })
  };
}

function renderBottomPanel(
  state: WorkbenchState,
  onDiagnosticClick: (diagnostic: BuildDiagnosticInfo, index: number) => void,
  flashActions: {
    dispatch: Dispatch<WorkbenchAction>;
    onRefreshFlashPorts: () => void;
    onTestFlashConnection: () => void;
    onSelectFlashPort: (portPath: string) => void;
    onResetTarget: () => void;
    onProgramOffline: () => void;
    onProgramMtp: () => void;
    onReadOption: () => void;
    onWriteOption: () => void;
    onOptionBitToggle: (register: OptionRegister, bit: string, enabled: boolean) => void;
    onDebugEnter: () => void;
    onDebugRun: () => void;
    onDebugStep: () => void;
    onDebugRefreshState: () => void;
    onDebugStop: () => void;
    onDebugExit: () => void;
    onDebugSetBreakpoint: () => void;
    onDebugClearBreakpoint: () => void;
    onDebugEnableBreakpointAt: (address: number) => void;
    onDebugDisableBreakpointAt: (address: number) => void;
    onDebugClearAllBreakpoints: () => void;
    onDebugClearBreakpointAt: (address: number) => void;
    onRevealBreakpointAddress: (address: number) => void;
    onDebugPollBreakpointStop: () => void;
    onDebugBreakpointInputChange: (value: string) => void;
    onCopyDebugMemory: (title: string, baseAddress: number, bytes: number[]) => void;
    onClearFlashLog: () => void;
    onCopyFlashLog: () => void;
    onSaveFlashLog: () => void;
    onFlashLogFilterChange: (filter: FlashLogFilter) => void;
    onRunTestWindow: () => void;
    onSelectTestWindow: (windowId: TestWindowId) => void;
    onTestWriterSettingsChange: (patch: { writerIteration?: number; wordCount?: number }) => void;
    onSelectSourceMapEntry: (sourceMapIndex: number) => void;
    onApplyKunPreview: () => void;
    onRejectKunPreview: () => void;
    onTargetOptionsChange: (patch: TargetOptionsPatch) => void;
    onSelectTargetOptionsTab: (tabId: TargetOptionsTabId) => void;
    onSaveTargetOptions: () => void;
    onBrowseIncludeDirectory: () => void;
    onInterfaceSettingsChange: (patch: Partial<InterfaceSettingsState>) => void;
    onSelectInterfaceSettingsTab: (tabId: InterfaceSettingsTabId) => void;
    onBrowseSdkHeaderPath: () => void;
    onResetSdkHeaderPath: () => void;
    onShowSdkHeaderInFolder: () => void;
    onFindMatchSelect: (path: string, line: number, column: number) => void | Promise<void>;
    onOpenFindResult: (index: number) => void;
  }
): ReactNode {
  if (state.activeBottomPanel === 'find') {
    return (
      <FindResultsPanel
        state={state}
        onOpenMatch={(index) => flashActions.onOpenFindResult(index)}
      />
    );
  }

  if (state.activeBottomPanel === 'memory') {
    return <MemoryWindow state={state} dispatch={flashActions.dispatch} />;
  }

  if (state.activeBottomPanel === 'variables') {
    return <WatchWindow state={state} dispatch={flashActions.dispatch} registers={debugSfrRegisters} />;
  }

  if (state.activeBottomPanel === 'code') {
    return <CodeWindow state={state} dispatch={flashActions.dispatch} />;
  }

  if (state.activeBottomPanel === 'problems') {
    const isChinese = state.interfaceSettings.language === 'zh-CN';
    if (state.buildDiagnostics.length === 0) {
      return <pre>{isChinese ? '\u6682\u65e0\u95ee\u9898' : 'No problems'}</pre>;
    }

    return (
      <div className="problems-list">
        <div className="problem-header" aria-hidden="true">
          <span>{isChinese ? '\u7ea7\u522b' : 'Severity'}</span>
          <span>{isChinese ? '\u4f4d\u7f6e' : 'Location'}</span>
          <span>{isChinese ? '\u4ee3\u7801' : 'Code'}</span>
          <span>{isChinese ? '\u6d88\u606f' : 'Message'}</span>
        </div>
        {state.buildDiagnostics.map((diagnostic, index) => (
          <button
            key={`${diagnostic.sourceName}:${diagnostic.line}:${diagnostic.code}:${index}`}
            className="problem-row"
            onClick={() => onDiagnosticClick(diagnostic, index)}
          >
            <span>[{isChinese ? localizeDiagnosticSeverity(diagnostic.severity) : diagnostic.severity}]</span>
            <span>
              {diagnostic.sourceName}:{diagnostic.line}
              {diagnostic.column && diagnostic.column > 1 ? `,${diagnostic.column}` : ''}
            </span>
            <span>{diagnostic.code}</span>
            <span>{diagnostic.message}</span>
          </button>
        ))}
      </div>
    );
  }

  if (state.activeBottomPanel === 'mapping') {
    return (
      <SourceMapTable
        sourceMap={state.buildSourceMap}
        activeSourceMapIndex={state.activeSourceMapIndex}
        onSelectSourceMapEntry={flashActions.onSelectSourceMapEntry}
      />
    );
  }

  if (state.activeBottomPanel === 'command') {
    return (
      <pre>
        {[
          '> hkcc --target HK64S8101 --project HK64S8101_Project.hkproj',
          '> hkas build/main.asm -o build/main.bin',
          '> hkflash --port auto --baud 115200 build/main.bin'
        ].join('\n')}
      </pre>
    );
  }

  if (state.activeBottomPanel === 'ai') {
    const preview = state.kunPreview;

    return (
      <div className="kun-panel">
        <div className="kun-summary">
          <span>Status: {state.kunStatus}</span>
          <span>Target: {preview?.targetFile ?? state.editorFiles[state.activeEditorTab]?.path ?? state.activeEditorTab}</span>
          <span>Attempts: {preview?.attempts.length ?? 0}</span>
        </div>
        {preview ? (
          <div className="kun-content">
            <div className="kun-review">
              {preview.ok ? (
                <div className="kun-actions">
                  <button className="panel-inline-button" onClick={flashActions.onApplyKunPreview}>
                    <Save size={13} />
                    <span>Apply</span>
                  </button>
                  <button className="panel-inline-button" onClick={flashActions.onRejectKunPreview}>
                    <X size={13} />
                    <span>Reject</span>
                  </button>
                </div>
              ) : null}
              <pre>{preview.diff || preview.message}</pre>
            </div>
            <div className="kun-attempts">
              <strong>Repair Rounds</strong>
              {preview.attempts.length === 0 ? (
                <span>No repair attempts.</span>
              ) : (
                preview.attempts.map((attempt) => (
                  <div className="kun-attempt" key={`${attempt.repairRound}:${attempt.diagnostics.length}`}>
                    <span>Round {attempt.repairRound}</span>
                    <span>{attempt.diagnostics.length} diagnostic(s)</span>
                    {attempt.repairPrompt ? <code>{attempt.repairPrompt}</code> : null}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <pre>Kun AI preview has not run for this project.</pre>
        )}
      </div>
    );
  }

  if (state.activeBottomPanel === 'target-options') {
    return (
      <div className="target-options-panel" aria-label="Target Options">
        {renderProjectOptionsSettings(
          state,
          flashActions.onTargetOptionsChange,
          flashActions.onBrowseIncludeDirectory
        )}
        {false ? renderTargetOptionsPage(state, flashActions.onTargetOptionsChange) : null}
      </div>
    );
  }

  if (state.activeBottomPanel === 'flash') {
    const selectedMissing = isSelectedFlashPortMissing(state);
    const canUseSerial = Boolean(state.projectPath && !selectedMissing);
    const handshakeOk = !state.project.flash.requireHandshake || Boolean(state.flashDeviceInfo);
    const canProgram = canUseSerial && handshakeOk;
    const isChinese = state.interfaceSettings.language === 'zh-CN';
    const visibleFlashLogLines = filterFlashLogLines(state.flashLogLines, state.flashLogFilter);
    const flashProgressSummary = state.flashProgress
      ? formatFlashTransferSummary(state.flashProgress, state.interfaceSettings.language)
      : null;
    const flashLogFilters: Array<{ id: FlashLogFilter; label: string }> = [
      { id: 'all', label: isChinese ? '\u5168\u90e8' : 'All' },
      { id: 'tx', label: 'TX' },
      { id: 'rx', label: 'RX' },
      { id: 'status', label: isChinese ? '\u72b6\u6001' : 'Status' }
    ];

    return (
      <div className="flash-panel">
        <div className="flash-controls">
          <label className="flash-field">
            <span>{isChinese ? '\u4e32\u53e3' : 'COM Port'}</span>
            <select
              value={state.project.flash.comPort}
              onChange={(event) => flashActions.onSelectFlashPort(event.currentTarget.value)}
            >
              <option value="">{isChinese ? '\u81ea\u52a8\u9009\u62e9' : 'Auto'}</option>
              {state.flashPorts.map((port) => (
                <option key={port.path} value={port.path}>
                  {port.path}{port.manufacturer ? ` - ${port.manufacturer}` : ''}
                </option>
              ))}
            </select>
          </label>
          <span className="flash-meta">{state.project.flash.baudRate} {isChinese ? '\u6ce2\u7279' : 'baud'}</span>
          <span className="flash-meta">
            {state.flashDeviceInfo
              ? `${isChinese ? '\u82af\u7247' : 'Chip'}: ${state.flashDeviceInfo.chipLabel}  ${isChinese ? '\u7248\u672c' : 'Ver'}: ${state.flashDeviceInfo.firmwareVersion}`
              : `${isChinese ? '\u82af\u7247' : 'Chip'}: -`}
          </span>
          <button
            className="panel-inline-button"
            title="Refresh serial ports"
            onClick={flashActions.onRefreshFlashPorts}
          >
            <RefreshCw size={13} />
            <span>{isChinese ? '\u5237\u65b0\u4e32\u53e3' : 'Refresh'}</span>
          </button>
          <button
            className="panel-inline-button"
            title="Reset target power"
            disabled={!canUseSerial}
            onClick={flashActions.onResetTarget}
          >
            <Cpu size={13} />
            <span>{isChinese ? '\u76ee\u6807\u590d\u4f4d' : 'Reset Target'}</span>
          </button>
          <button
            className="panel-inline-button"
            title={
              !handshakeOk
                ? 'Run Connection Test before MTP download'
                : 'Download MTP image'
            }
            disabled={!canProgram}
            onClick={flashActions.onProgramMtp}
          >
            <Download size={13} />
            <span>{isChinese ? '\u70e7\u5f55' : 'Download'}</span>
          </button>
          <button
            className="panel-inline-button"
            title="Program offline download image"
            disabled={!canProgram}
            onClick={flashActions.onProgramOffline}
          >
            <Download size={13} />
            <span>{isChinese ? '\u79bb\u7ebf\u4e0b\u8f7d' : 'Offline'}</span>
          </button>
          <button
            className="panel-inline-button"
            title="Copy all flash log lines"
            onClick={flashActions.onCopyFlashLog}
          >
            <Copy size={13} />
            <span>{isChinese ? '\u590d\u5236\u5168\u90e8' : 'Copy All'}</span>
          </button>
          <button
            className="panel-inline-button"
            title="Save all flash log lines"
            onClick={flashActions.onSaveFlashLog}
          >
            <Save size={13} />
            <span>{isChinese ? '\u4fdd\u5b58\u65e5\u5fd7' : 'Save Log'}</span>
          </button>
          <button
            className="panel-inline-button"
            title="Clear flash log"
            onClick={flashActions.onClearFlashLog}
          >
            <Trash2 size={13} />
            <span>{isChinese ? '\u6e05\u7a7a\u65e5\u5fd7' : 'Clear'}</span>
          </button>
          <div className="segmented-inline" role="group" aria-label="Flash log filter">
            {flashLogFilters.map((filter) => (
              <button
                key={filter.id}
                type="button"
                className={state.flashLogFilter === filter.id ? 'active' : ''}
                onClick={() => flashActions.onFlashLogFilterChange(filter.id)}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>
        {state.flashProgress ? (
          <div
            className={`flash-progress flash-progress-${state.flashProgress.phase}`}
            aria-label="Flash progress"
          >
            <div className="flash-progress-track">
              <div
                className="flash-progress-fill"
                style={{ width: `${Math.max(0, Math.min(100, state.flashProgress.percent))}%` }}
              />
            </div>
            <span className="flash-progress-label">
              {localizeFlashProgressStatus(
                state.flashProgress.statusKey,
                state.flashProgress.phase,
                state.interfaceSettings.language
              )}
              {state.flashProgress.total > 0
                ? ` ${state.flashProgress.written}/${state.flashProgress.total} (${state.flashProgress.percent}%)`
                : state.flashProgress.percent > 0
                  ? ` ${state.flashProgress.percent}%`
                  : ''}
              {flashProgressSummary ? `  ${flashProgressSummary}` : ''}
            </span>
          </div>
        ) : null}
        <div className="flash-content">
          <pre>{visibleFlashLogLines.join('\n')}</pre>
        </div>
      </div>
    );
  }

  if (state.activeBottomPanel === 'option') {
    const isChinese = state.interfaceSettings.language === 'zh-CN';
    const selectedMissing = isSelectedFlashPortMissing(state);
    const hasSerialTarget = selectedMissing
      ? false
      : Boolean(state.project.flash.comPort || state.flashPorts.length > 0);
    const canUseSerial = Boolean(state.projectPath && hasSerialTarget);

    return (
      <div className="option-panel" aria-label="Option Bytes">
        <div className="flash-controls">
          <button
            className="panel-inline-button"
            title="Read OPTION from target"
            disabled={!canUseSerial}
            onClick={flashActions.onReadOption}
          >
            <Download size={13} />
            <span>{isChinese ? '\u8bfb\u53d6\u9009\u9879\u5b57' : 'Read OPTION'}</span>
          </button>
          <button
            className="panel-inline-button"
            title={state.optionDirty ? 'Write dirty OPTION bytes to target' : 'Write OPTION to target'}
            disabled={!canUseSerial}
            onClick={flashActions.onWriteOption}
          >
            <Upload size={13} />
            <span>{isChinese ? '\u5199\u5165\u9009\u9879\u5b57' : 'Write OPTION'}</span>
          </button>
          <span className="flash-meta">{state.project.flash.comPort || 'Auto'} @ {state.project.flash.baudRate}</span>
          <span className={`flash-meta${state.optionDirty ? ' status-error' : ''}`}>
            {state.optionDirty
              ? (isChinese ? '\u5df2\u4fee\u6539\uff08\u672a\u5199\u5165\uff09' : 'Dirty (not written)')
              : state.optionBaseline
                ? (isChinese ? '\u5df2\u540c\u6b65' : 'Clean')
                : (isChinese ? '\u672a\u8bfb\u53d6' : 'Not read')}
          </span>
        </div>
        <div className="option-content">
          <div className="option-registers" aria-label="OPTION registers">
            {optionRegisters.map((register) => {
              const value = getOptionValue(state, register);
              const defaultValue = getOptionDefaultValue(register);
              const readbackValue = getOptionReadbackValue(state, register);
              const compareValue = readbackValue ?? defaultValue;
              const changedBits = getOptionChangedBits(compareValue, value, register);
              const mismatch =
                state.optionVerifyMismatch?.registerName === register.name ||
                state.optionVerifyMismatch?.address === register.addressInt
                  ? state.optionVerifyMismatch
                  : null;
              const mismatchBits = mismatch?.changedBits ?? [];
              const changeText = changedBits.length > 0 ? changedBits.join(', ') : '-';

              return (
                <section
                  className={`option-register${mismatch ? ' option-register-mismatch' : ''}`}
                  key={register.name}
                >
                  <div className="option-register-head">
                    <strong>{register.name}</strong>
                    <span>{register.address}</span>
                    <code>0x{value.toString(16).toUpperCase().padStart(2, '0')}</code>
                  </div>
                  <div className="option-register-meta">
                    <span>
                      {isChinese ? '\u9ed8\u8ba4' : 'Default'}
                      <code>0x{defaultValue.toString(16).toUpperCase().padStart(2, '0')}</code>
                    </span>
                    <span>
                      {isChinese ? '\u5f53\u524d' : 'Current'}
                      <code>0x{value.toString(16).toUpperCase().padStart(2, '0')}</code>
                    </span>
                    <span className={mismatch ? 'option-mismatch-value' : ''}>
                      {isChinese ? '\u8bfb\u56de' : 'Readback'}
                      <code>
                        {readbackValue === null
                          ? '--'
                          : `0x${readbackValue.toString(16).toUpperCase().padStart(2, '0')}`}
                      </code>
                    </span>
                  </div>
                  <div className={`option-register-change${mismatch ? ' option-mismatch-value' : ''}`}>
                    <span>{isChinese ? '\u53d8\u5316\u4f4d' : 'Changed'}</span>
                    <code>{mismatch ? mismatchBits.join(', ') || '-' : changeText}</code>
                  </div>
                  <div className="option-bits">
                    {register.bitFields.map((bitField) => {
                      const bitChanged = optionBitListHasBit(changedBits, bitField.bit);
                      const bitMismatch = optionBitListHasBit(mismatchBits, bitField.bit);
                      return (
                        <label
                          className={[
                            'option-bit',
                            bitField.reserved ? 'reserved' : '',
                            bitChanged ? 'changed' : '',
                            bitMismatch ? 'mismatch' : ''
                          ].filter(Boolean).join(' ')}
                          key={`${register.name}:${bitField.bit}`}
                          title={bitField.description}
                        >
                          <input
                            type="checkbox"
                            checked={isOptionBitEnabled(value, bitField.bit)}
                            disabled={bitField.reserved}
                            onChange={(event) =>
                              flashActions.onOptionBitToggle(register, bitField.bit, event.currentTarget.checked)
                            }
                          />
                          <span>{bitField.bit.replace('bit', 'b')}</span>
                          <span>{bitField.field}</span>
                        </label>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
          <pre aria-label="OPTION raw hex">
            {`${isChinese ? '\u539f\u59cb\u6570\u636e' : 'Raw'}: ${formatOptionRawHex(state)}\n\n${state.flashLogLines.join('\n')}`}
          </pre>
        </div>
      </div>
    );
  }

  if (state.activeBottomPanel === 'debug') {
    const isRunning = state.debugStatus === 'Running';
    const isSoftwareDebug = state.project.debug.simulator === 'software';
    const breakpointLabel =
      state.hardwareBreakpoints.length === 0
        ? 'none'
        : state.hardwareBreakpoints.map((address) => formatHexWord(address)).join(', ');
    const debugCodeBytes = getDebugCodeBytes(state.buildSourceMap);

    return (
      <div className="debug-panel">
        <div className="debug-summary">
          <span>Status: {state.debugStatus}</span>
          <span title={isSoftwareDebug ? 'Software simulation allows multiple breakpoints' : 'Hardware ICE allows one breakpoint'}>
            {isSoftwareDebug ? 'Software multi-BP' : 'Hardware single-BP'}
          </span>
          <span>
            Breakpoint{state.hardwareBreakpoints.length === 1 ? '' : 's'}: {breakpointLabel}
          </span>
          <span>PC: {state.debugCursorAddress === null ? 'unknown' : formatHexWord(state.debugCursorAddress)}</span>
        </div>
        <div className="debug-controls">
          <button className="panel-inline-button" disabled={isRunning} onClick={flashActions.onDebugEnter}>
            <Bug size={13} />
            <span>Enter</span>
          </button>
          <label className="debug-breakpoint-field">
            <span>BP</span>
            <input
              value={state.debugBreakpointAddressInput}
              onChange={(event) => flashActions.onDebugBreakpointInputChange(event.currentTarget.value)}
              disabled={isRunning}
            />
          </label>
          <button className="panel-inline-button" disabled={isRunning} onClick={flashActions.onDebugSetBreakpoint}>
            <span>Set BP</span>
          </button>
          <button className="panel-inline-button" disabled={isRunning} onClick={flashActions.onDebugClearBreakpoint}>
            <span>Clear BP</span>
          </button>
          <button className="panel-inline-button" disabled={isRunning} onClick={flashActions.onDebugRun}>
            <Play size={13} />
            <span>Run</span>
          </button>
          <button className="panel-inline-button" disabled={isRunning} onClick={flashActions.onDebugStep}>
            <RefreshCw size={13} />
            <span>Step</span>
          </button>
          <button className="panel-inline-button" disabled={isRunning} onClick={flashActions.onDebugRefreshState}>
            <RefreshCw size={13} />
            <span>Refresh</span>
          </button>
          <button className="panel-inline-button" disabled={!isRunning} onClick={flashActions.onDebugStop}>
            <Square size={12} />
            <span>Stop</span>
          </button>
          <button className="panel-inline-button" disabled={!isRunning} onClick={flashActions.onDebugPollBreakpointStop}>
            <RefreshCw size={13} />
            <span>Poll 0x89</span>
          </button>
          <button className="panel-inline-button" disabled={isRunning} onClick={flashActions.onDebugExit}>
            <span>Exit</span>
          </button>
        </div>
        <div className="debug-content">
          <RegistersWindow state={state} registers={debugSfrRegisters} />
          <DebugMemoryGrid
            title="SRAM"
            baseAddress={0x80}
            bytes={state.debugSramBytes}
            previousBytes={state.debugPreviousSramBytes}
            onCopy={flashActions.onCopyDebugMemory}
            onRefresh={flashActions.onDebugRefreshState}
          />
          <DebugMemoryGrid
            title="CODE"
            baseAddress={0x0000}
            bytes={debugCodeBytes}
            onCopy={flashActions.onCopyDebugMemory}
          />
          <pre>{state.debugLogLines.join('\n')}</pre>
        </div>
      </div>
    );
  }

  if (state.activeBottomPanel === 'test') {
    const activeWindow = testWindows.find((windowInfo) => windowInfo.id === state.activeTestWindow) ?? testWindows[0];
    const snapshot = state.testWindowSnapshots[state.activeTestWindow] ?? [];
    const execution = state.testWindowExecutions[state.activeTestWindow];
    const isChinese = state.interfaceSettings.language === 'zh-CN';
    const executionLabel = execution === 'hardware'
      ? (isChinese ? '\u786c\u4ef6\u6267\u884c' : 'Hardware execution')
      : execution === 'simulation'
        ? (isChinese ? '\u4ec5\u6a21\u62df\uff0c\u672a\u5199\u5165\u8bbe\u5907' : 'Simulation only')
        : (isChinese ? '\u5c1a\u672a\u6267\u884c' : 'Not run');

    return (
      <div className="test-panel">
        <div className="test-window-tabs">
          {testWindows.map((windowInfo) => (
            <button
              key={windowInfo.id}
              className={state.activeTestWindow === windowInfo.id ? 'active' : ''}
              onClick={() => flashActions.onSelectTestWindow(windowInfo.id)}
            >
              {windowInfo.label}
            </button>
          ))}
          <span className="test-tab-spacer" />
          <button onClick={flashActions.onRunTestWindow}>
            <Play size={13} />
            <span>Run Active</span>
          </button>
        </div>
        <div className={`test-execution-status ${execution ?? 'unknown'}`} role="status">
          <span>{isChinese ? '\u6267\u884c\u6765\u6e90' : 'Execution source'}</span>
          <strong>{executionLabel}</strong>
        </div>
        {(activeWindow.id === 'writer1' || activeWindow.id === 'writer2') && (
          <div className="test-window-options">
            <label>
              <span>Iteration</span>
              <input
                type="number"
                min={1}
                max={65535}
                value={state.testWriterIteration}
                onChange={(event) =>
                  flashActions.onTestWriterSettingsChange({
                    writerIteration: event.currentTarget.valueAsNumber
                  })
                }
              />
            </label>
            <label>
              <span>Word Count</span>
              <input
                type="number"
                min={1}
                max={1024}
                value={state.testWriterWordCount}
                onChange={(event) =>
                  flashActions.onTestWriterSettingsChange({
                    wordCount: event.currentTarget.valueAsNumber
                  })
                }
              />
            </label>
          </div>
        )}
        <div className="test-content">
          <DebugMemoryGrid title={activeWindow.label} baseAddress={activeWindow.baseAddress} bytes={snapshot} />
          <pre>{state.testLogLines.join('\n')}</pre>
        </div>
      </div>
    );
  }

  return (
    <OutputLogView
      lines={state.logLines}
      diagnostics={state.buildDiagnostics}
      onDiagnosticClick={onDiagnosticClick}
    />
  );
}

function getCMemberAccess(model: monaco.editor.ITextModel, position: monaco.Position): string | undefined {
  const prefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
  const match = /\b([A-Za-z_]\w*)\s*\.\s*(?:[A-Za-z_]\w*)?$/.exec(prefix);
  return match?.[1];
}

function localizeDiagnosticSeverity(severity: string): string {
  const labels: Record<string, string> = {
    error: '\u9519\u8bef',
    warning: '\u8b66\u544a',
    info: '\u4fe1\u606f'
  };
  return labels[severity.toLowerCase()] ?? severity;
}

function OutputLogView({
  lines,
  diagnostics,
  onDiagnosticClick
}: {
  lines: string[];
  diagnostics: BuildDiagnosticInfo[];
  onDiagnosticClick: (diagnostic: BuildDiagnosticInfo, index: number) => void;
}): ReactNode {
  return (
    <div className="output-log-view" role="log" aria-label="Build output">
      {lines.map((line, lineIndex) => {
        const match = findDiagnosticForOutputLine(line, diagnostics);
        if (!match) {
          return (
            <div className="output-log-line" key={`${lineIndex}:${line}`}>
              {line || '\u00a0'}
            </div>
          );
        }

        return (
          <button
            type="button"
            className="output-log-line output-log-diagnostic"
            key={`${lineIndex}:${line}`}
            title="Open diagnostic location"
            onClick={() => onDiagnosticClick(match.diagnostic, match.index)}
          >
            {line}
          </button>
        );
      })}
    </div>
  );
}

function FindResultsPanel({
  state,
  onOpenMatch
}: {
  state: WorkbenchState;
  onOpenMatch: (index: number) => void;
}): ReactNode {
  const isChinese = state.interfaceSettings.language === 'zh-CN';
  if (!state.findQuery && state.findResults.length === 0) {
    return (
      <div className="keil-find-results">
        <div className="keil-find-empty">
          {isChinese
            ? '\u4f7f\u7528 Ctrl+Shift+F \u6253\u5f00\u300c\u4ece\u6587\u4ef6\u4e2d\u67e5\u627e\u300d\uff0c\u70b9\u51fb\u5168\u90e8\u67e5\u627e\u540e\u7ed3\u679c\u4f1a\u663e\u793a\u5728\u6b64\u5904\u3002'
            : 'Use Ctrl+Shift+F (Find in Files), then Find All to list matches here.'}
        </div>
      </div>
    );
  }

  const fileCount = new Set(state.findResults.map((match) => match.path.replace(/\\/g, '/'))).size;

  return (
    <div className="keil-find-results" role="list" aria-label={isChinese ? '\u67e5\u627e\u7ed3\u679c' : 'Find results'}>
      <div className="keil-find-header">
        {isChinese
          ? `\u6b63\u5728\u641c\u7d22 '${state.findQuery}'...`
          : `Searching for '${state.findQuery}'...`}
      </div>
      {state.findResults.length === 0 ? (
        <div className="keil-find-empty">
          {isChinese ? '\u672a\u627e\u5230\u5339\u914d\u9879' : 'No matches found'}
        </div>
      ) : (
        state.findResults.map((match, index) => {
          const path = match.path.replace(/\\/g, '/');
          return (
            <button
              type="button"
              key={`${path}:${match.line}:${match.column}:${index}`}
              className={`keil-find-hit${state.findActiveResultIndex === index ? ' active' : ''}`}
              role="listitem"
              title={`${path}(${match.line}) \u2014 ${isChinese ? '\u53cc\u51fb\u8df3\u8f6c' : 'Double-click to jump'}`}
              onDoubleClick={() => onOpenMatch(index)}
              onClick={() => onOpenMatch(index)}
            >
              <code>{path}({match.line})</code>
              <span> : {match.text}</span>
            </button>
          );
        })
      )}
      <div className="keil-find-footer">
        {isChinese
          ? `\u5339\u914d\u6587\u4ef6: ${fileCount}  \u641c\u7d22\u6587\u4ef6: ${state.findFilesSearched}`
          : `Files matched: ${fileCount}  Total files searched: ${state.findFilesSearched}`}
      </div>
    </div>
  );
}

function findDiagnosticForOutputLine(
  line: string,
  diagnostics: BuildDiagnosticInfo[]
): { diagnostic: BuildDiagnosticInfo; index: number } | null {
  for (const [index, diagnostic] of diagnostics.entries()) {
    if (!matchesDiagnosticOutputLine(line, diagnostic)) continue;
    return { diagnostic, index };
  }
  return null;
}

function renderProjectOptionsSettings(
  state: WorkbenchState,
  onTargetOptionsChange: (patch: TargetOptionsPatch) => void,
  onBrowseIncludeDirectory: () => void
): ReactNode {
  const { project } = state;
  const { target, build, debug } = project;
  const isChinese = state.interfaceSettings.language === 'zh-CN';
  const sfrEnd = Math.max(0, target.sfrBytes - 1);
  const sramStart = 0x80;
  const sramEnd = sramStart + Math.max(0, target.sramBytes - 1);
  const targetPackageLabel = target.package === 'Unconfirmed'
    ? (isChinese ? '\u5f85\u786e\u8ba4' : 'Pending confirmation')
    : target.package;
  const targetPinLabel = target.package === 'Unconfirmed'
    ? (isChinese ? '\u5f85\u786e\u8ba4' : 'Pending confirmation')
    : '20';

  return (
    <div className="project-options-settings">
      <fieldset>
        <legend>{isChinese ? '\u004d\u0043\u0055\u82af\u7247\u9009\u62e9' : 'MCU device'}</legend>
        <div className="project-options-fields">
          <label>
            <span>{isChinese ? '\u82af\u7247\u578b\u53f7' : 'MCU'}</span>
            <select
              value={target.mcu}
              onChange={(event) => onTargetOptionsChange({ target: { mcu: event.currentTarget.value } })}
            >
              {getTargetOptions().map((option) => (
                <option key={option.mcu} value={option.mcu}>{option.label}</option>
              ))}
            </select>
          </label>
          <div className="project-options-readonly">
            <span>{isChinese ? '\u82af\u7247\u89c4\u683c' : 'Package'}</span>
            <strong>{isChinese ? `\u5c01\u88c5: ${targetPackageLabel} | \u5f15\u811a: ${targetPinLabel}` : `${targetPackageLabel}, ${targetPinLabel} pins`}</strong>
          </div>
          <div className="project-options-readonly">
            <span>SFR</span>
            <strong>0x00H~0x{formatProjectOptionHex(sfrEnd)}H ({isChinese ? '\u53ea\u8bfb' : 'read-only'})</strong>
          </div>
          <div className="project-options-readonly">
            <span>SRAM</span>
            <strong>0x{formatProjectOptionHex(sramStart)}H~0x{formatProjectOptionHex(sramEnd)}H ({isChinese ? '\u53ea\u8bfb' : 'read-only'})</strong>
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend>{isChinese ? '\u4eff\u771f\u8c03\u8bd5\u9009\u9879' : 'Debug simulation'}</legend>
        <div className="project-options-fields">
          <label>
            <span>{isChinese ? '\u4eff\u771f\u6a21\u5f0f' : 'Mode'}</span>
            <select
              value={debug.simulator}
              onChange={(event) => {
                const simulator = event.currentTarget.value as HkProjectV2['debug']['simulator'];
                onTargetOptionsChange({
                  debug: simulator === 'software'
                    ? { simulator, command: 'software-sim', arguments: '--mode software' }
                    : { simulator, command: 'hk-writer-debug', arguments: '--probe auto' }
                });
              }}
            >
              <option value="software">{isChinese ? '\u8f6f\u4ef6\u6a21\u62df\u4eff\u771f\uff08\u65e0\u9700\u8fde\u63a5\u786c\u4ef6IC\uff09' : 'Software simulator'}</option>
              <option value="hardware">{isChinese ? '\u786c\u4ef6\u8c03\u8bd5' : 'Hardware debug'}</option>
            </select>
          </label>
        </div>
        <div className="project-options-checks">
          <label><input type="checkbox" checked={debug.enableBreakpoints} onChange={(event) => onTargetOptionsChange({ debug: { enableBreakpoints: event.currentTarget.checked } })} /><span>{isChinese ? '\u542f\u7528\u65ad\u70b9' : 'Enable breakpoints'}</span></label>
          <label><input type="checkbox" checked={debug.enableRegisterWatch} onChange={(event) => onTargetOptionsChange({ debug: { enableRegisterWatch: event.currentTarget.checked } })} /><span>{isChinese ? '\u8fdb\u5165\u4eff\u771f\u65f6\u663e\u793a\u5bc4\u5b58\u5668/SRAM/SFR/IO\u6ce2\u5f62' : 'Open register, SRAM, SFR and IO windows'}</span></label>
        </div>
      </fieldset>

      <fieldset>
        <legend>{isChinese ? '\u6c47\u7f16\u7f16\u8bd1\u9009\u9879' : 'Assembler options'}</legend>
        <div className="project-options-fields">
          <label className="project-options-path">
            <span>{isChinese ? 'INC\u8def\u5f84' : 'Include paths'}</span>
            <input
              value={project.includePaths.join(';')}
              placeholder="include"
              onChange={(event) => onTargetOptionsChange({ includePaths: splitPathList(event.currentTarget.value) })}
            />
            <button type="button" className="project-options-browse" title={isChinese ? '\u6d4f\u89c8\u5305\u542b\u76ee\u5f55' : 'Browse include directory'} onClick={onBrowseIncludeDirectory}>
              <FolderOpen size={15} />
            </button>
          </label>
          <label>
            <span>{isChinese ? '\u9884\u5b9a\u4e49\u5b8f' : 'Defines'}</span>
            <input value={formatDefines(project.defines)} placeholder="DEBUG=1" onChange={(event) => onTargetOptionsChange({ defines: parseDefinesText(event.currentTarget.value) })} />
          </label>
        </div>
        <div className="project-options-checks">
          <label><input type="checkbox" checked={build.labelsCaseSensitive} onChange={(event) => onTargetOptionsChange({ build: { labelsCaseSensitive: event.currentTarget.checked } })} /><span>{isChinese ? '\u6807\u7b7e\u5927\u5c0f\u5199\u654f\u611f' : 'Case-sensitive labels'}</span></label>
        </div>
      </fieldset>

      <fieldset>
        <legend>{isChinese ? '\u7f16\u8bd1\u8f93\u51fa\u9009\u9879' : 'Build output'}</legend>
        <div className="project-options-fields project-options-output-fields">
          <label>
            <span>{isChinese ? '\u8f93\u51fa\u683c\u5f0f' : 'Format'}</span>
            <select value={build.outputFormat} onChange={(event) => onTargetOptionsChange({ build: { outputFormat: event.currentTarget.value } })}>
              <option value="BIN + HEX + MAP">BIN + HEX + MAP</option>
              <option value="BIN + HEX">BIN + HEX</option>
              <option value="BIN">BIN</option>
            </select>
          </label>
          <label>
            <span>{isChinese ? '\u4f18\u5316\u7ea7\u522b' : 'Optimization'}</span>
            <select value={build.optimization} onChange={(event) => onTargetOptionsChange({ build: { optimization: event.currentTarget.value as HkProjectV2['build']['optimization'] } })}>
              <option value="none">{isChinese ? '\u65e0\u4f18\u5316' : 'None'}</option>
              <option value="size">{isChinese ? '\u4ee3\u7801\u5927\u5c0f' : 'Size'}</option>
              <option value="speed">{isChinese ? '\u8fd0\u884c\u901f\u5ea6' : 'Speed'}</option>
            </select>
          </label>
          <label>
            <span>{isChinese ? '\u8b66\u544a\u663e\u793a' : 'Warnings'}</span>
            <select value={build.warningLevel} onChange={(event) => onTargetOptionsChange({ build: { warningLevel: event.currentTarget.value as HkProjectV2['build']['warningLevel'] } })}>
              <option value="normal">{isChinese ? '\u663e\u793a\u8b66\u544a' : 'Normal'}</option>
              <option value="all">{isChinese ? '\u663e\u793a\u6240\u6709\u8b66\u544a' : 'All'}</option>
              <option value="none">{isChinese ? '\u4e0d\u663e\u793a\u8b66\u544a' : 'None'}</option>
            </select>
          </label>
        </div>
        <div className="project-options-checks">
          <label><input type="checkbox" checked={build.generateListFile} onChange={(event) => onTargetOptionsChange({ build: { generateListFile: event.currentTarget.checked } })} /><span>{isChinese ? '\u751f\u6210 LST \u5217\u8868\u6587\u4ef6' : 'Generate LST file'}</span></label>
          <label><input type="checkbox" checked={build.generateSymbolTable} onChange={(event) => onTargetOptionsChange({ build: { generateSymbolTable: event.currentTarget.checked } })} /><span>{isChinese ? '\u751f\u6210\u7b26\u53f7\u8868\u6587\u4ef6' : 'Generate symbol table'}</span></label>
        </div>
      </fieldset>
    </div>
  );
}

function formatProjectOptionHex(value: number): string {
  return value.toString(16).toUpperCase().padStart(2, '0');
}

function renderTargetOptionsPage(
  state: WorkbenchState,
  onTargetOptionsChange: (patch: TargetOptionsPatch) => void
): ReactNode {
  const project = state.project;
  const target = project.target;
  const build = project.build;
  const debug = project.debug;
  const targetPackageLabel = target.package === 'Unconfirmed'
    ? '\u5f85\u786e\u8ba4'
    : target.package;

  switch (state.activeTargetOptionsTab) {
    case 'device':
      return (
        <section className="target-options-section">
          <h3>{'\u82af\u7247\u9009\u9879'}</h3>
          <div className="target-options-two-column">
            <label>
              <span>{'\u7cfb\u5217'}</span>
              <select value={target.series} onChange={() => undefined}>
                <option value="HK64S8">HK64S8x</option>
              </select>
            </label>
            <label>
              <span>{'\u578b\u53f7'}</span>
              <select
                value={target.mcu}
                onChange={(event) =>
                  onTargetOptionsChange({
                    target: { mcu: event.currentTarget.value }
                  })
                }
              >
                {getTargetOptions().map((option) => (
                  <option key={option.mcu} value={option.mcu}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{'\u5c01\u88c5'}</span>
              <input value={targetPackageLabel} readOnly />
            </label>
            <label>
              <span>{'\u8bbe\u5907\u5e93'}</span>
              <input value="HK64S8x device database" readOnly />
            </label>
          </div>
          <div className="target-options-summary">
            {'\u5f53\u524d\u76ee\u6807\uff1a'}{target.mcu} / {targetPackageLabel} / MTP {target.mtpBytes} Bytes
          </div>
        </section>
      );
    case 'target':
      return (
        <section className="target-options-section">
          <h3>{'\u76ee\u6807'}</h3>
          <div className="target-options-two-column">
            <label>
              <span>{'\u82af\u7247\u4e3b\u9891 (Hz)'}</span>
              <input
                type="number"
                min={1}
                value={target.clockHz}
                onChange={(event) =>
                  onTargetOptionsChange({
                    target: {
                      clockHz: clampNumber(event.currentTarget.valueAsNumber, 1, 100000000, target.clockHz)
                    }
                  })
                }
              />
            </label>
            <label>
              <span>{'SFR \u5bb9\u91cf (Bytes)'}</span>
              <input
                type="number"
                min={1}
                value={target.sfrBytes}
                onChange={(event) =>
                  onTargetOptionsChange({
                    target: {
                      sfrBytes: clampNumber(event.currentTarget.valueAsNumber, 1, 65536, target.sfrBytes)
                    }
                  })
                }
              />
            </label>
            <label>
              <span>{'SRAM \u5bb9\u91cf (Bytes)'}</span>
              <input
                type="number"
                min={1}
                value={target.sramBytes}
                onChange={(event) =>
                  onTargetOptionsChange({
                    target: {
                      sramBytes: clampNumber(event.currentTarget.valueAsNumber, 1, 1048576, target.sramBytes)
                    }
                  })
                }
              />
            </label>
            <label>
              <span>{'MTP \u5bb9\u91cf (Bytes)'}</span>
              <input
                type="number"
                min={1}
                value={target.mtpBytes}
                onChange={(event) =>
                  onTargetOptionsChange({
                    target: {
                      mtpBytes: clampNumber(event.currentTarget.valueAsNumber, 1, 1048576, target.mtpBytes)
                    }
                  })
                }
              />
            </label>
            <label>
              <span>{'\u4e3b C \u6587\u4ef6'}</span>
              <input value={state.projectFiles.find((file) => file.role === 'main')?.path ?? ''} readOnly />
            </label>
          </div>
          <div className="target-memory-areas">
            <fieldset>
              <legend>{'\u53ea\u8bfb\u5b58\u50a8\u533a'}</legend>
              <div className="target-memory-header">
                <span>{'\u9ed8\u8ba4'}</span><span>{'\u533a\u57df'}</span><span>{'\u8d77\u59cb\u5730\u5740'}</span><span>{'\u5927\u5c0f'}</span>
              </div>
              <div className="target-memory-row">
                <input type="radio" checked readOnly />
                <strong>MTP</strong>
                <code>0x0000</code>
                <code>0x{target.mtpBytes.toString(16).toUpperCase().padStart(4, '0')}</code>
              </div>
            </fieldset>
            <fieldset>
              <legend>{'\u8bfb\u5199\u5b58\u50a8\u533a'}</legend>
              <div className="target-memory-header">
                <span>{'\u9ed8\u8ba4'}</span><span>{'\u533a\u57df'}</span><span>{'\u8d77\u59cb\u5730\u5740'}</span><span>{'\u5927\u5c0f'}</span>
              </div>
              <div className="target-memory-row">
                <input type="radio" checked readOnly />
                <strong>SRAM</strong>
                <code>0x0000</code>
                <code>0x{target.sramBytes.toString(16).toUpperCase().padStart(4, '0')}</code>
              </div>
              <div className="target-memory-row">
                <span />
                <strong>SFR</strong>
                <code>0x0000</code>
                <code>0x{target.sfrBytes.toString(16).toUpperCase().padStart(4, '0')}</code>
              </div>
            </fieldset>
          </div>
        </section>
      );
    case 'output':
      return (
        <section className="target-options-section">
          <h3>{'\u8f93\u51fa'}</h3>
          <div className="target-options-two-column">
            <label>
              <span>{'\u8f93\u51fa\u76ee\u5f55'}</span>
              <input
                value={build.buildPath}
                onChange={(event) =>
                  onTargetOptionsChange({
                    build: { buildPath: event.currentTarget.value }
                  })
                }
              />
            </label>
            <label>
              <span>{'\u8f93\u51fa\u683c\u5f0f'}</span>
              <select
                value={build.outputFormat}
                onChange={(event) =>
                  onTargetOptionsChange({
                    build: { outputFormat: event.currentTarget.value }
                  })
                }
              >
                <option value="BIN + HEX + MAP">BIN + HEX + MAP</option>
                <option value="BIN + HEX">BIN + HEX</option>
                <option value="BIN">BIN</option>
              </select>
            </label>
          </div>
          <div className="target-options-check-grid">
            {outputFileOptions.map((option) => (
              <label className="target-options-check" key={option.key}>
                <input
                  type="checkbox"
                  checked={build.outputFiles[option.key]}
                  onChange={(event) =>
                    onTargetOptionsChange({
                      build: {
                        outputFiles: {
                          ...build.outputFiles,
                          [option.key]: event.currentTarget.checked
                        }
                      }
                    })
                  }
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
        </section>
      );
    case 'listing':
      return (
        <section className="target-options-section">
          <h3>Listing</h3>
          <label className="target-options-check">
            <input
              type="checkbox"
              checked={build.generateListFile}
              onChange={(event) =>
                onTargetOptionsChange({
                  build: { generateListFile: event.currentTarget.checked }
                })
              }
            />
            <span>{'\u751f\u6210 LIST \u6587\u4ef6'}</span>
          </label>
          <label className="target-options-check">
            <input
              type="checkbox"
              checked={build.generateSymbolTable}
              onChange={(event) =>
                onTargetOptionsChange({
                  build: { generateSymbolTable: event.currentTarget.checked }
                })
              }
            />
            <span>{'\u751f\u6210\u7b26\u53f7\u8868'}</span>
          </label>
          <div className="target-options-summary">
            {'\u5f53\u524d\u5217\u8868\u4ea7\u7269\uff1a'}{build.outputFiles.lst ? '.lst ' : ''}{build.outputFiles.map ? '.map ' : ''}{build.outputFiles.asm ? '.asm' : ''}
          </div>
        </section>
      );
    case 'c-asm':
      return (
        <section className="target-options-section">
          <h3>C/C++</h3>
          <div className="target-options-casm-grid">
            <label className="target-options-wide-field">
              <span>{'Define \u5b8f'}</span>
              <textarea
                value={formatDefines(project.defines)}
                onChange={(event) =>
                  onTargetOptionsChange({
                    defines: parseDefinesText(event.currentTarget.value)
                  })
                }
              />
            </label>
            <label className="target-options-wide-field">
              <span>{'.h Include \u8def\u5f84'}</span>
              <textarea
                value={project.includePaths.join(';')}
                onChange={(event) =>
                  onTargetOptionsChange({
                    includePaths: splitPathList(event.currentTarget.value)
                  })
                }
              />
            </label>
          </div>
          <div className="target-options-two-column">
            <label>
              <span>{'\u7f16\u8bd1\u4f18\u5316\u7b49\u7ea7'}</span>
              <select
                value={build.optimization}
                onChange={(event) =>
                  onTargetOptionsChange({
                    build: {
                      optimization: event.currentTarget.value as HkProjectV2['build']['optimization']
                    }
                  })
                }
              >
                <option value="none">None</option>
                <option value="size">Size</option>
                <option value="speed">Speed</option>
              </select>
            </label>
            <label>
              <span>{'\u8b66\u544a\u7b49\u7ea7'}</span>
              <select
                value={build.warningLevel}
                onChange={(event) =>
                  onTargetOptionsChange({
                    build: {
                      warningLevel: event.currentTarget.value as HkProjectV2['build']['warningLevel']
                    }
                  })
                }
              >
                <option value="normal">Normal</option>
                <option value="all">All</option>
                <option value="none">None</option>
              </select>
            </label>
          </div>
        </section>
      );
    case 'linker':
      return (
        <section className="target-options-section">
          <h3>Linker</h3>
          <div className="target-options-two-column">
            <label>
              <span>Map File</span>
              <input value={build.outputFiles.map ? 'Enabled' : 'Disabled'} readOnly />
            </label>
            <label>
              <span>Image</span>
              <input value={`${build.buildPath}/${state.projectName}.bin`} readOnly />
            </label>
          </div>
        </section>
      );
    case 'debug':
      return (
        <section className="target-options-section">
          <h3>{'\u8c03\u8bd5'}</h3>
          <div className="target-options-debug-columns" role="radiogroup" aria-label="Debug Driver">
            <section className={`debug-driver-card ${debug.simulator === 'software' ? 'active' : ''}`}>
              <label>
                <input
                  type="radio"
                  name="debug-driver"
                  checked={debug.simulator === 'software'}
                  onChange={() =>
                    onTargetOptionsChange({
                      debug: {
                        simulator: 'software',
                        command: 'software-sim',
                        arguments: '--mode software'
                      }
                    })
                  }
                />
                <span>{'\u8f6f\u4ef6\u4eff\u771f'}</span>
              </label>
              <div className="debug-driver-options">
                <label>
                  <span>{'\u8c03\u8bd5\u547d\u4ee4'}</span>
                  <input
                    value={debug.simulator === 'software' ? debug.command : 'software-sim'}
                    onChange={(event) =>
                      onTargetOptionsChange({
                        debug: {
                          simulator: 'software',
                          command: event.currentTarget.value
                        }
                      })
                    }
                  />
                </label>
                <label>
                  <span>{'\u53c2\u6570'}</span>
                  <input
                    value={debug.simulator === 'software' ? debug.arguments : '--mode software'}
                    onChange={(event) =>
                      onTargetOptionsChange({
                        debug: {
                          simulator: 'software',
                          arguments: event.currentTarget.value
                        }
                      })
                    }
                  />
                </label>
              </div>
            </section>
            <section className={`debug-driver-card ${debug.simulator === 'hardware' ? 'active' : ''}`}>
              <label>
                <input
                  type="radio"
                  name="debug-driver"
                  checked={debug.simulator === 'hardware'}
                  onChange={() =>
                    onTargetOptionsChange({
                      debug: {
                        simulator: 'hardware',
                        command: 'hk-writer-debug',
                        arguments: '--probe auto'
                      }
                    })
                  }
                />
                <span>{'\u786c\u4ef6\u4eff\u771f'}</span>
              </label>
              <div className="debug-driver-options">
                <label>
                  <span>{'\u8c03\u8bd5\u547d\u4ee4'}</span>
                  <input
                    value={debug.simulator === 'hardware' ? debug.command : 'hk-writer-debug'}
                    onChange={(event) =>
                      onTargetOptionsChange({
                        debug: {
                          simulator: 'hardware',
                          command: event.currentTarget.value
                        }
                      })
                    }
                  />
                </label>
                <label>
                  <span>{'\u53c2\u6570'}</span>
                  <input
                    value={debug.simulator === 'hardware' ? debug.arguments : '--probe auto'}
                    onChange={(event) =>
                      onTargetOptionsChange({
                        debug: {
                          simulator: 'hardware',
                          arguments: event.currentTarget.value
                        }
                      })
                    }
                  />
                </label>
              </div>
            </section>
          </div>
          <div className="target-options-check-grid">
              <label className="target-options-check">
                <input
                  type="checkbox"
                  checked={debug.enableBreakpoints}
                  onChange={(event) =>
                    onTargetOptionsChange({
                      debug: { enableBreakpoints: event.currentTarget.checked }
                    })
                  }
                />
                <span>{'\u542f\u7528\u65ad\u70b9'}</span>
              </label>
              <label className="target-options-check">
                <input
                  type="checkbox"
                  checked={debug.enableRegisterWatch}
                  onChange={(event) =>
                    onTargetOptionsChange({
                      debug: { enableRegisterWatch: event.currentTarget.checked }
                    })
                  }
                />
                <span>{'\u542f\u7528\u5bc4\u5b58\u5668\u89c2\u5bdf'}</span>
              </label>
          </div>
        </section>
      );
    case 'flash':
      return (
        <section className="target-options-section">
          <h3>Flash</h3>
          <div className="target-options-two-column">
            <label>
              <span>COM Port</span>
              <input
                value={project.flash.comPort}
                placeholder="Auto"
                onChange={(event) =>
                  onTargetOptionsChange({
                    flash: { comPort: event.currentTarget.value }
                  })
                }
              />
            </label>
            <label>
              <span>Baud Rate</span>
              <input
                type="number"
                min={1200}
                step={1200}
                value={project.flash.baudRate}
                onChange={(event) =>
                  onTargetOptionsChange({
                    flash: { baudRate: parseBaudRate(event.currentTarget.value, project.flash.baudRate) }
                  })
                }
              />
            </label>
            <label className="target-options-check">
              <input
                type="checkbox"
                checked={project.flash.programOptionAfterMtp}
                onChange={(event) =>
                  onTargetOptionsChange({
                    flash: { programOptionAfterMtp: event.currentTarget.checked }
                  })
                }
              />
              <span>Program OPTION after MTP</span>
            </label>
            <label className="target-options-check">
              <input
                type="checkbox"
                checked={project.flash.verifyAfterMtp !== false}
                onChange={(event) =>
                  onTargetOptionsChange({
                    flash: { verifyAfterMtp: event.currentTarget.checked }
                  })
                }
              />
              <span>Verify MTP read-back</span>
            </label>
          </div>
        </section>
      );
  }
}

function formatDefines(defines: Record<string, string>): string {
  return Object.entries(defines)
    .map(([key, value]) => (value === '1' ? key : `${key}=${value}`))
    .join(';');
}

function parseDefinesText(value: string): Record<string, string> {
  return value
    .split(/[;\n\r]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .reduce<Record<string, string>>((defines, item) => {
      const [key, ...rest] = item.split('=');
      if (!key) return defines;
      defines[key.trim()] = rest.length > 0 ? rest.join('=').trim() || '1' : '1';
      return defines;
    }, {});
}

function DebugRegisterTable({
  registers,
  bytes,
  previousBytes = []
}: {
  registers: RegisterEntryView[];
  bytes: number[];
  previousBytes?: number[];
}): JSX.Element {
  const [selectedAddress, setSelectedAddress] = useState<number | null>(null);
  const rows = useMemo(
    () =>
      registers
        .filter((register) => register.kind.toUpperCase() === 'SFR')
        .slice()
        .sort((left, right) => left.addressInt - right.addressInt || left.name.localeCompare(right.name))
        .map((register) => {
          const value = getRegisterByteValue(bytes, register.addressInt);
          const previous = getRegisterByteValue(previousBytes, register.addressInt);
          return {
            addressInt: register.addressInt,
            property: `${formatHexByte(register.addressInt)} ${register.name}`,
            value:
              value === null
                ? '\u003ccannot evaluate\u003e'
                : `${formatHexByte(value)} ${value.toString(2).padStart(8, '0')}`,
            summary: formatRegisterBitSummary(register),
            changed: value !== null && previous !== null && value !== previous,
            title: register.description || register.name
          };
        }),
    [bytes, previousBytes, registers]
  );

  return (
    <div className="debug-register-grid">
      <div className="debug-register-title">
        <strong>SFR</strong>
        <span>{rows.length} item(s)</span>
      </div>
      <div className="debug-register-table">
        <div className="debug-register-head">
          <span>Property</span>
          <span>Value</span>
          <span>Bits</span>
        </div>
        <div className="debug-register-body">
          {rows.length === 0 ? (
            <div className="debug-register-empty">No snapshot</div>
          ) : (
            rows.map((row) => (
              <button
                type="button"
                key={`${row.addressInt}:${row.property}`}
                className={`debug-register-row${selectedAddress === row.addressInt ? ' selected' : ''}${row.changed ? ' changed' : ''}`}
                title={row.title}
                onClick={() => setSelectedAddress(row.addressInt)}
              >
                <code>{row.property}</code>
                <code>{row.value}</code>
                <span>{row.summary}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function DebugMemoryGrid({
  title,
  baseAddress,
  bytes,
  previousBytes = [],
  onCopy,
  onRefresh
}: {
  title: string;
  baseAddress: number;
  bytes: number[];
  previousBytes?: number[];
  onCopy?: (title: string, baseAddress: number, bytes: number[]) => void;
  onRefresh?: () => void;
}): JSX.Element {
  const visibleBytes = bytes.length > 0 ? bytes.slice(0, 256) : Array.from({ length: 256 }, () => 0);
  const bytesPerRow = 16;
  const isEmpty = bytes.length === 0;
  const rows = Array.from({ length: Math.ceil(visibleBytes.length / bytesPerRow) }, (_value, rowIndex) => {
    const offset = rowIndex * bytesPerRow;
    return {
      offset,
      bytes: visibleBytes.slice(offset, offset + bytesPerRow)
    };
  });

  return (
    <div className="debug-memory-grid">
      <div className="debug-memory-title">
        <strong>{title}</strong>
        <label className="debug-memory-address-field">
          <span>Address:</span>
          <input value={formatHexWord(baseAddress)} readOnly />
        </label>
        <div className="debug-memory-title-actions">
          <span>{isEmpty ? 'No snapshot' : `${bytes.length} bytes`}</span>
          {onRefresh ? (
            <button type="button" title={`Refresh ${title}`} onClick={onRefresh}>
              <RefreshCw size={11} />
            </button>
          ) : null}
          {onCopy ? (
            <button type="button" title={`Copy ${title}`} disabled={bytes.length === 0} onClick={() => onCopy(title, baseAddress, bytes)}>
              <Copy size={11} />
            </button>
          ) : null}
        </div>
      </div>
      <div className={`debug-memory-table${isEmpty ? ' is-empty' : ''}`}>
        {rows.map((row) => (
          <div className="debug-memory-row" key={`${title}:${row.offset}`}>
            <code className="debug-memory-address">{formatHexWord(baseAddress + row.offset)}</code>
            {row.bytes.map((value, index) => {
              const absoluteIndex = row.offset + index;
              const previous = previousBytes[absoluteIndex];
              const changed = !isEmpty && previous !== undefined && (previous & 0xff) !== (value & 0xff);
              return (
                <span
                  key={`${title}:${absoluteIndex}`}
                  className={changed ? 'changed' : isEmpty ? 'placeholder' : ''}
                  title={`${formatHexWord(baseAddress + absoluteIndex)} = ${formatHexByte(value)}`}
                >
                  {formatHexByte(value).slice(2)}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function getDebugCodeBytes(sourceMap: BuildSourceMapInfo[]): number[] {
  return [...sourceMap]
    .sort((left, right) => (left.address & 0xffff) - (right.address & 0xffff))
    .flatMap((entry) => entry.machineBytes.map((value) => value & 0xff));
}

function formatDebugMemoryDump(title: string, baseAddress: number, bytes: number[]): string {
  const bytesPerRow = 16;
  const lines = [`${title} ${bytes.length} byte(s)`];
  for (let offset = 0; offset < bytes.length; offset += bytesPerRow) {
    const row = bytes.slice(offset, offset + bytesPerRow);
    lines.push(
      `${formatHexWord(baseAddress + offset)}  ${row
        .map((value) => (value & 0xff).toString(16).toUpperCase().padStart(2, '0'))
        .join(' ')}`
    );
  }
  return lines.join('\n');
}

function formatHexByte(value: number): string {
  return `0x${(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

function formatHexWord(value: number): string {
  return `0x${(value & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

function formatMachineBytes(bytes: number[]): string {
  return bytes.map((value) => value.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

function formatAsmMapping(entry: BuildSourceMapInfo): string {
  if (!entry.asmSourceName || typeof entry.asmLine !== 'number') return '-';
  return `${entry.asmSourceName}:${entry.asmLine}`;
}
