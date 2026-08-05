import {
  createDefaultProject,
  getHkMcuProfile,
  type HkProjectV2,
  type ProjectSourceFile
} from '../../../shared/project-schema';
import { HK64S8X_HEADER_CODE } from '../../../shared/hk64s8x-definitions';
import { STARTUP_EXAMPLE_MAIN_CODE } from '../../../shared/starter-code';
import {
  createEditorTabId,
  findEditorTabIdByPath
} from './editor-file-identity';
import {
  DEFAULT_WATCH_EXPRESSIONS,
  MEMORY_REGION_BASE,
  normalizeWatchExpression,
  parseMemoryAddressInput,
  type MemoryRegionId
} from './debug-windows-model';
import { formatDiagnosticOutputLines } from './diagnostic-output';

export interface FindResultHit {
  path: string;
  line: number;
  column: number;
  length: number;
  text: string;
}

export type CommandId =
  | 'save'
  | 'compile-current-file'
  | 'build-project'
  | 'target-options'
  | 'flash-download'
  | 'start-debug'
  | 'open-ai'
  | 'validate-data';

export type TestWindowId = 'mtp-code' | 'sram' | 'sfr' | 'writer1' | 'writer2';
export type TestWindowExecution = 'hardware' | 'simulation';
export type ProjectWorkspaceTabId = 'project' | 'books' | 'functions' | 'templates';
export type DockWindowId = 'project' | 'output' | 'memory' | 'registers' | 'variables' | 'code';
export type UiChromeTarget = 'statusBar' | 'fileToolbar' | 'buildToolbar';
export type TargetOptionsTabId =
  | 'device'
  | 'target'
  | 'output'
  | 'listing'
  | 'c-asm'
  | 'linker'
  | 'debug'
  | 'flash';
export type InterfaceSettingsTabId = 'editor' | 'colors-fonts' | 'shortcut-keys' | 'other';
export type InterfaceLanguage = 'zh-CN' | 'en-US';
export type InterfaceEncoding = 'utf-8' | 'gbk';
export type InterfaceTheme = 'gray-white' | 'blue-white' | 'purple-white' | 'black' | 'dark-blue';
export type FlashLogFilter = 'all' | 'tx' | 'rx' | 'status';

export interface WorkbenchState {
  activeSection: string;
  activeEditorTab: string;
  activeProjectWorkspaceTab: ProjectWorkspaceTabId;
  activeTargetOptionsTab: TargetOptionsTabId;
  activeInterfaceSettingsTab: InterfaceSettingsTabId;
  activeBottomPanel: string;
  cursorPosition: CursorPosition;
  editorBackStack: string[];
  editorForwardStack: string[];
  windowTitle: string;
  project: HkProjectV2;
  projectPath: string;
  projectName: string;
  projectFiles: ProjectSourceFile[];
  projectFolders: string[];
  activeProjectFilePath: string | null;
  projectTreeExpanded: Record<string, boolean>;
  projectTreeIncludedHeaders: Record<string, boolean>;
  projectSourceContents: Record<string, string>;
  interfaceSettings: InterfaceSettingsState;
  uiChrome: UiChromeState;
  dockWindows: Record<DockWindowId, DockWindowState>;
  editorFiles: Record<string, EditorFileState>;
  buildStatus: string;
  serialStatus: string;
  debugStatus: string;
  debugSessionActive: boolean;
  debugCursorAddress: number | null;
  debugBreakpointAddressInput: string;
  hardwareBreakpoints: number[];
  sourceBreakpoints: SourceBreakpointInfo[];
  debugSfrBytes: number[];
  debugSramBytes: number[];
  debugPreviousSfrBytes: number[];
  debugPreviousSramBytes: number[];
  watchExpressions: string[];
  memoryRegion: MemoryRegionId;
  memoryAddressInput: string;
  memoryAddressLocked: boolean;
  codeAddressInput: string;
  codeAddressLocked: boolean;
  findQuery: string;
  findResults: FindResultHit[];
  findFilesSearched: number;
  findActiveResultIndex: number | null;
  kunStatus: string;
  kunWorkspace: KunWorkspaceState;
  kunPreview: KunPreviewState | null;
  buildArtifacts: BuildArtifactInfo[];
  buildDiagnostics: BuildDiagnosticInfo[];
  buildSourceMap: BuildSourceMapInfo[];
  activeSourceMapIndex: number | null;
  pendingEditorReveal: EditorRevealRequest | null;
  logLines: string[];
  optionValues: Record<string, number>;
  /** Snapshot from last successful OPTION read/write; used for dirty detection. */
  optionBaseline: Record<string, number> | null;
  optionVerifyMismatch: OptionVerifyMismatchInfo | null;
  optionDirty: boolean;
  sdkHeaderConfig: SdkHeaderConfigState;
  flashPorts: FlashPortInfo[];
  /** True after at least one successful flash:listPorts result was applied. */
  flashPortsReady: boolean;
  flashLogLines: string[];
  flashLogFilter: FlashLogFilter;
  flashProgress: FlashProgressState | null;
  /** Last successful Connection Test device identity (null until handshake). */
  flashDeviceInfo: FlashDeviceInfoState | null;
  /** Latest Connection Test result shown in Flash Tool config (not MTP progress). */
  flashConnectionTest: FlashConnectionTestState | null;
  debugLogLines: string[];
  activeTestWindow: TestWindowId;
  testWriterIteration: number;
  testWriterWordCount: number;
  testWindowSnapshots: Record<TestWindowId, number[]>;
  testWindowExecutions: Record<TestWindowId, TestWindowExecution | null>;
  testLogLines: string[];
}

export interface SourceBreakpointInfo {
  sourceName: string;
  line: number;
  address: number;
  mappedLine: number;
  exact: boolean;
  enabled?: boolean;
  hit?: boolean;
}

export interface InterfaceSettingsState {
  language: InterfaceLanguage;
  encoding: InterfaceEncoding;
  tabSize: number;
  theme: InterfaceTheme;
  fontFamily: string;
  fontSize: number;
  fontColor: string;
  menuShortcuts: Record<string, string>;
}

export interface SdkHeaderConfigState {
  configuredHeaderPath: string;
  defaultHeaderPath: string;
  effectiveHeaderPath: string;
  includePath: string;
  exists: boolean;
  source: 'configured' | 'default' | 'virtual' | 'invalid';
  error?: string;
}

export interface OptionVerifyMismatchInfo {
  address: number;
  expected: number;
  actual: number;
  registerName?: string;
  changedBits: string[];
}

export interface DockWindowState {
  open: boolean;
  pinned: boolean;
  width: number;
  height: number;
  x: number;
  y: number;
}

export interface UiChromeState {
  statusBar: boolean;
  fileToolbar: boolean;
  buildToolbar: boolean;
}

export type KunWorkspaceMode = 'new-project' | 'modify-project';

export interface KunWorkspaceTask {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'blocked' | 'done';
}

export interface KunWorkspaceState {
  open: boolean;
  mode: KunWorkspaceMode;
  prompt: string;
  autoOpenProject: boolean;
  autoBuild: boolean;
  autoFlash: boolean;
  serviceStatus: string;
  serviceBaseUrl: string;
  serviceEntry: string;
  targetProjectPath: string;
  approval: KunWorkflowApprovalInfo | null;
  lastResult: KunWorkflowResultInfo | null;
  tasks: KunWorkspaceTask[];
}

export interface KunWorkflowApprovalInfo {
  approvalId: string;
  toolName: string;
  summary?: string;
  changedFiles?: KunWorkflowChangedFileInfo[];
  reviewDiff?: string;
  projectPath: string;
  threadId: string;
  turnId: string;
}

export interface KunWorkflowApprovalRequestInfo {
  approvalId: string;
  toolName: string;
  summary?: string;
  changedFiles?: KunWorkflowChangedFileInfo[];
  reviewDiff?: string;
}

export interface KunWorkflowChangedFileInfo {
  path: string;
  toolName: string;
  diff?: string;
}

export interface KunWorkflowResultInfo {
  projectPath: string;
  threadId: string;
  turnId: string;
  changedFiles: KunWorkflowChangedFileInfo[];
  reviewDiff?: string;
}

export type KunPreviewState =
  | {
      ok: true;
      code: string;
      message: string;
      targetFile: string;
      language: 'c' | 'asm';
      content: string;
      diff: string;
      attempts: KunPreviewAttemptInfo[];
      logLines: string[];
    }
  | {
      ok: false;
      code: string;
      message: string;
      targetFile?: string;
      diff?: string;
      attempts: KunPreviewAttemptInfo[];
      logLines: string[];
    };

export interface KunPreviewAttemptInfo {
  repairRound: number;
  diagnostics: unknown[];
  repairPrompt?: string;
}

export type KunApplyPreviewState =
  | {
      ok: true;
      code: string;
      message: string;
      targetFile: string;
      diff: string;
      logLines: string[];
    }
  | {
      ok: false;
      code: string;
      message: string;
      targetFile: string;
      diff: string;
      diagnostics?: unknown[];
      logLines: string[];
    };

export type KunWorkflowState =
  | {
      ok: true;
      code: string;
      message: string;
      projectPath: string;
      threadId: string;
      turnId: string;
      changedFiles: KunWorkflowChangedFileInfo[];
      reviewDiff?: string;
      logLines: string[];
    }
  | {
      ok: false;
      code: string;
      message: string;
      projectPath: string;
      threadId?: string;
      turnId?: string;
      approval?: KunWorkflowApprovalRequestInfo;
      logLines: string[];
    };

export interface FlashProgressState {
  written: number;
  total: number;
  percent: number;
  phase: 'programming' | 'verifying' | 'completed' | 'failed' | 'cancelled';
  elapsedMs?: number;
  throughputBytesPerSecond?: number;
  statusKey?:
    | 'connecting'
    | 'programming'
    | 'verifying'
    | 'option'
    | 'resetting'
    | 'completed'
    | 'failed'
    | 'cancelled'
    | 'offline-erase'
    | 'offline-write'
    | 'offline-verify';
  dialogOpen?: boolean;
}

export interface FlashDeviceInfoState {
  chipLabel: string;
  firmwareVersion: string;
  rawHex: string;
}

export interface FlashConnectionTestState {
  ok: boolean;
  message: string;
  portPath?: string;
  testing?: boolean;
}

export interface TargetOptionsPatch {
  target?: Partial<HkProjectV2['target']>;
  build?: Partial<HkProjectV2['build']>;
  debug?: Partial<HkProjectV2['debug']>;
  flash?: Partial<HkProjectV2['flash']>;
  includePaths?: string[];
  defines?: Record<string, string>;
}

export interface EditorFileState {
  tabId: string;
  path: string;
  language: string;
  value: string;
  dirty: boolean;
}

export interface EditorRevealRequest {
  tabId: string;
  line: number;
  column?: number;
}

export interface CursorPosition {
  line: number;
  column: number;
}

export interface BuildArtifactInfo {
  kind: string;
  path: string;
}

export interface BuildDiagnosticInfo {
  severity: string;
  code: string;
  message: string;
  sourceName: string;
  line: number;
  column?: number;
}

export interface BuildSymbolRefInfo {
  name: string;
  kind: string;
  sourceName: string;
  line: number;
  address?: number;
  size?: number;
  typeName?: string;
}

export interface BuildSourceMapInfo {
  address: number;
  sourceName: string;
  line: number;
  text: string;
  machineBytes: number[];
  diagnosticRefs?: BuildDiagnosticInfo[];
  symbolRefs?: BuildSymbolRefInfo[];
  asmSourceName?: string;
  asmLine?: number;
  asmText?: string;
}

export interface FlashPortInfo {
  path: string;
  manufacturer: string;
  serialNumber: string;
}

export type WorkbenchAction =
  | { type: 'activate-section'; sectionId: string }
  | { type: 'select-editor-tab'; tabId: string }
  | { type: 'editor-file-opened'; file: Omit<EditorFileState, 'dirty'> }
  | { type: 'select-project-workspace-tab'; tabId: ProjectWorkspaceTabId }
  | { type: 'select-target-options-tab'; tabId: TargetOptionsTabId }
  | { type: 'select-interface-settings-tab'; tabId: InterfaceSettingsTabId }
  | { type: 'close-editor-tab'; tabId: string }
  | { type: 'navigate-editor-history'; direction: 'back' | 'forward' }
  | { type: 'editor-cursor-changed'; line: number; column: number }
  | { type: 'target-mcu-selected'; mcu: string }
  | { type: 'target-options-updated'; patch: TargetOptionsPatch }
  | { type: 'interface-settings-updated'; patch: Partial<InterfaceSettingsState> }
  | { type: 'sdk-header-config-loaded'; config: SdkHeaderConfigState }
  | { type: 'editor-symbol-selected'; tabId: string; line: number; column?: number }
  | { type: 'select-bottom-panel'; panelId: string }
  | { type: 'run-command'; commandId: CommandId }
  | { type: 'append-log'; line: string }
  | { type: 'clear-active-panel' }
  | { type: 'project-closed' }
  | { type: 'project-tree-node-toggled'; nodeId: string }
  | { type: 'project-tree-included-headers-toggled'; path: string }
  | { type: 'project-folder-created'; path: string }
  | { type: 'project-folder-deleted'; path: string }
  | { type: 'ui-chrome-toggled'; target: UiChromeTarget }
  | { type: 'dock-window-opened'; windowId: DockWindowId }
  | { type: 'dock-window-closed'; windowId: DockWindowId }
  | { type: 'dock-window-pin-toggled'; windowId: DockWindowId }
  | { type: 'dock-window-resized'; windowId: DockWindowId; width: number; height: number }
  | { type: 'dock-window-moved'; windowId: DockWindowId; x: number; y: number }
  | { type: 'project-file-added'; file: ProjectSourceFile; content: string }
  | { type: 'project-file-removed'; path: string }
  | { type: 'project-file-renamed'; fromPath: string; toPath: string }
  | { type: 'project-file-set-main'; path: string }
  | { type: 'project-file-properties-selected'; path: string }
  | {
      type: 'kun-ai-window-open-completed';
      success: boolean;
      status: string;
      message: string;
    }
  | { type: 'kun-preview-completed'; result: KunPreviewState }
  | { type: 'kun-apply-completed'; result: KunApplyPreviewState }
  | { type: 'kun-preview-rejected' }
  | { type: 'kun-workspace-closed' }
  | { type: 'kun-workspace-mode-changed'; mode: KunWorkspaceMode }
  | { type: 'kun-workspace-prompt-changed'; prompt: string }
  | { type: 'kun-workspace-workflow-started' }
  | { type: 'kun-workspace-workflow-completed'; result: KunWorkflowState }
  | {
      type: 'kun-workspace-automation-task-completed';
      taskId: 'build' | 'flash';
      success: boolean;
      message: string;
    }
  | {
      type: 'kun-workspace-service-linked';
      launch: {
        baseUrl: string;
        entry: string;
      };
    }
  | { type: 'kun-workspace-service-started' }
  | {
      type: 'kun-workspace-service-start-completed';
      result: {
        status: 'running' | 'starting' | 'stopped' | 'failed';
        baseUrl?: string;
        pid?: number;
        message: string;
      };
    }
  | {
      type: 'kun-workspace-service-start-failed';
      message: string;
    }
  | {
      type: 'kun-workspace-automation-updated';
      patch: Partial<Pick<KunWorkspaceState, 'autoOpenProject' | 'autoBuild' | 'autoFlash'>>;
    }
  | { type: 'go-to-diagnostic'; diagnosticIndex: number }
  | { type: 'go-to-source-map-entry'; sourceMapIndex: number }
  | {
      type: 'project-loaded';
      projectPath: string;
      projectName: string;
      projectFiles: ProjectSourceFile[];
      project?: HkProjectV2;
    }
  | { type: 'editor-files-loaded'; files: Array<Omit<EditorFileState, 'dirty'>> }
  | { type: 'editor-content-changed'; tabId: string; value: string }
  | { type: 'editor-file-saved'; tabId: string }
  | {
      type: 'build-completed';
      success: boolean;
      transcript: string[];
      artifacts: BuildArtifactInfo[];
      diagnostics: BuildDiagnosticInfo[];
      sourceMap: BuildSourceMapInfo[];
    }
  | { type: 'flash-started'; message?: string }
  | {
      type: 'flash-progress';
      written: number;
      total: number;
      percent: number;
      statusKey: NonNullable<FlashProgressState['statusKey']>;
    }
  | { type: 'flash-progress-dismissed' }
  | {
      type: 'flash-completed';
      success: boolean;
      message: string;
      logLines: string[];
      deviceInfo?: FlashDeviceInfoState | null;
      portPath?: string;
      cancelled?: boolean;
    }
  | {
      type: 'flash-connection-tested';
      ok: boolean;
      message: string;
      logLines: string[];
      portPath?: string;
      deviceInfo?: FlashDeviceInfoState | null;
      testing?: boolean;
    }
  | { type: 'flash-log-appended'; lines: string[] }
  | { type: 'flash-log-filter-changed'; filter: FlashLogFilter }
  | { type: 'flash-ports-loaded'; ports: FlashPortInfo[]; source?: 'manual' | 'poll' }
  | { type: 'flash-port-selected'; portPath: string }
  | { type: 'flash-config-saved'; projectPath: string }
  | { type: 'flash-config-save-failed'; code: string; message: string }
  | { type: 'option-value-set'; registerName: string; value: number }
  | { type: 'option-values-loaded'; values: Record<string, number>; message: string; logLines: string[] }
  | {
      type: 'option-write-completed';
      success: boolean;
      message: string;
      logLines: string[];
      /** When write verifies, treat current values as the new baseline. */
      baselineValues?: Record<string, number>;
      verifyMismatch?: OptionVerifyMismatchInfo;
    }
  | { type: 'hardware-breakpoint-set'; address: number }
  | { type: 'source-breakpoint-set'; breakpoint: SourceBreakpointInfo; simulator: 'software' | 'hardware' | string }
  | { type: 'source-breakpoint-disabled'; address: number }
  | { type: 'source-breakpoint-enabled'; address: number }
  | { type: 'source-breakpoint-cleared'; sourceName?: string; line?: number; address?: number }
  | { type: 'source-breakpoints-cleared' }
  | { type: 'debug-breakpoint-input-changed'; value: string }
  | { type: 'hardware-run-started' }
  | { type: 'hardware-breakpoint-stopped'; address: number | null }
  | { type: 'hardware-debug-state-synced'; sfr: number[]; sram: number[]; warning?: string }
  | { type: 'watch-expression-added'; expression: string }
  | { type: 'watch-expression-removed'; index: number }
  | { type: 'memory-region-changed'; region: MemoryRegionId }
  | { type: 'memory-address-input-changed'; value: string }
  | { type: 'memory-address-applied' }
  | { type: 'memory-address-lock-toggled' }
  | { type: 'code-address-input-changed'; value: string }
  | { type: 'code-address-applied' }
  | { type: 'code-address-lock-toggled' }
  | {
      type: 'find-results-loaded';
      query: string;
      matches: FindResultHit[];
      filesSearched: number;
    }
  | { type: 'find-result-selected'; index: number }
  | {
      type: 'hardware-debug-result';
      success: boolean;
      status: string;
      message: string;
      code?: string;
      address?: number | null;
      breakpoints?: number[];
      sfr?: number[];
      sram?: number[];
      warning?: string;
      silent?: boolean;
      logLines: string[];
    }
  | { type: 'select-test-window'; windowId: TestWindowId }
  | { type: 'test-writer-settings-updated'; writerIteration?: number; wordCount?: number }
  | { type: 'test-window-snapshot-loaded'; windowId: TestWindowId; bytes: number[] }
  | {
      type: 'test-window-result';
      success: boolean;
      windowId: TestWindowId;
      execution?: TestWindowExecution;
      message: string;
      bytes: number[];
      logLines: string[];
    };

const defaultProjectFiles: ProjectSourceFile[] = [
  {
    path: 'src/main.c',
    type: 'c',
    role: 'main'
  }
];

export function createInitialWorkbenchState(): WorkbenchState {
  const project = createDefaultProject('HK64S103_Project');

  return {
    activeSection: 'explorer',
    activeEditorTab: 'main.c',
    activeProjectWorkspaceTab: 'project',
    activeTargetOptionsTab: 'device',
    activeInterfaceSettingsTab: 'editor',
    activeBottomPanel: 'output',
    cursorPosition: { line: 1, column: 1 },
    editorBackStack: [],
    editorForwardStack: [],
    windowTitle: '\u822a\u987aC\u4ee3\u7801\u7f16\u8bd1\u5668',
    project,
    projectPath: '',
    projectName: project.name,
    projectFiles: defaultProjectFiles,
    projectFolders: createProjectFolders(defaultProjectFiles),
    activeProjectFilePath: null,
    projectTreeExpanded: {
      root: true,
      src: true,
      'src/main.c': true
    },
    projectTreeIncludedHeaders: {},
    projectSourceContents: {
      'src/main.c': defaultMainCode,
      'include/hk64s8x.h': defaultHeaderCode
    },
    interfaceSettings: createDefaultInterfaceSettings(),
    uiChrome: {
      statusBar: true,
      fileToolbar: true,
      buildToolbar: true
    },
    dockWindows: createInitialDockWindows(),
    editorFiles: {
      'main.c': {
        tabId: 'main.c',
        path: 'src/main.c',
        language: 'c',
        value: defaultMainCode,
        dirty: false
      },
      'hk64s8x.h': {
        tabId: 'hk64s8x.h',
        path: 'include/hk64s8x.h',
        language: 'c',
        value: defaultHeaderCode,
        dirty: false
      }
    },
    buildStatus: 'Idle',
    serialStatus: 'Disconnected',
    debugStatus: 'Stopped',
    debugSessionActive: false,
    debugCursorAddress: null,
    debugBreakpointAddressInput: '0x0000',
    hardwareBreakpoints: [],
    sourceBreakpoints: [],
    debugSfrBytes: [],
    debugSramBytes: [],
    debugPreviousSfrBytes: [],
    debugPreviousSramBytes: [],
    watchExpressions: [...DEFAULT_WATCH_EXPRESSIONS],
    memoryRegion: 'sfr',
    memoryAddressInput: '0x0080',
    memoryAddressLocked: false,
    codeAddressInput: '0x0000',
    codeAddressLocked: false,
    findQuery: '',
    findResults: [],
    findFilesSearched: 0,
    findActiveResultIndex: null,
    kunStatus: 'Offline',
    kunWorkspace: createKunWorkspaceState('modify-project'),
    kunPreview: null,
    buildArtifacts: [],
    buildDiagnostics: [],
    buildSourceMap: [],
    activeSourceMapIndex: null,
    pendingEditorReveal: null,
    optionValues: {},
    optionBaseline: null,
    optionVerifyMismatch: null,
    optionDirty: false,
    sdkHeaderConfig: {
      configuredHeaderPath: '',
      defaultHeaderPath: '',
      effectiveHeaderPath: '',
      includePath: '',
      exists: false,
      source: 'virtual'
    },
    flashPorts: [],
    flashPortsReady: false,
    flashLogLines: [],
    flashLogFilter: 'all',
    flashProgress: null,
    flashDeviceInfo: null,
    flashConnectionTest: null,
    debugLogLines: [],
    activeTestWindow: 'mtp-code',
    testWriterIteration: 1,
    testWriterWordCount: 64,
    testWindowSnapshots: {
      'mtp-code': [],
      sram: [],
      sfr: [],
      writer1: [],
      writer2: []
    },
    testWindowExecutions: {
      'mtp-code': null,
      sram: null,
      sfr: null,
      writer1: null,
      writer2: null
    },
    testLogLines: [],
    logLines: []
  };
}

export function createDefaultInterfaceSettings(): InterfaceSettingsState {
  return {
    language: 'zh-CN',
    encoding: 'utf-8',
    tabSize: 4,
    theme: 'blue-white',
    fontFamily: 'Microsoft YaHei UI',
    fontSize: 14,
    fontColor: '#172033',
    menuShortcuts: {}
  };
}

export function workbenchReducer(state: WorkbenchState, action: WorkbenchAction): WorkbenchState {
  switch (action.type) {
    case 'activate-section':
      return { ...state, activeSection: action.sectionId };
    case 'select-editor-tab':
      return selectEditorTab(state, action.tabId);
    case 'editor-file-opened':
      return openEditorFile(state, action.file);
    case 'select-project-workspace-tab':
      return {
        ...state,
        activeSection: 'explorer',
        activeProjectWorkspaceTab: action.tabId
      };
    case 'select-target-options-tab':
      return selectTargetOptionsTab(state, action.tabId);
    case 'select-interface-settings-tab':
      return selectInterfaceSettingsTab(state, action.tabId);
    case 'close-editor-tab':
      return closeEditorTab(state, action.tabId);
    case 'navigate-editor-history':
      return navigateEditorHistory(state, action.direction);
    case 'editor-cursor-changed':
      return { ...state, cursorPosition: { line: action.line, column: action.column } };
    case 'target-mcu-selected':
      return selectTargetMcu(state, action.mcu);
    case 'target-options-updated':
      return updateTargetOptions(state, action.patch);
    case 'interface-settings-updated':
      return updateInterfaceSettings(state, action.patch);
    case 'sdk-header-config-loaded':
      return {
        ...state,
        sdkHeaderConfig: action.config
      };
    case 'editor-symbol-selected':
      return revealEditorSymbol(state, action.tabId, action.line, action.column);
    case 'select-bottom-panel':
      return { ...state, activeBottomPanel: action.panelId };
    case 'run-command':
      return runCommand(state, action.commandId);
    case 'append-log':
      return { ...state, logLines: [...state.logLines, action.line] };
    case 'clear-active-panel':
      return clearActivePanel(state);
    case 'project-closed':
      return closeProject(state);
    case 'project-tree-node-toggled':
      return {
        ...state,
        projectTreeExpanded: {
          ...state.projectTreeExpanded,
          [action.nodeId]: !state.projectTreeExpanded[action.nodeId]
        }
      };
    case 'project-tree-included-headers-toggled':
      return {
        ...state,
        projectTreeIncludedHeaders: {
          ...state.projectTreeIncludedHeaders,
          [action.path]: state.projectTreeIncludedHeaders[action.path] === false
        }
      };
    case 'project-folder-created':
      return addProjectFolder(state, action.path);
    case 'project-folder-deleted':
      return deleteProjectFolderState(state, action.path);
    case 'ui-chrome-toggled':
      return {
        ...state,
        uiChrome: {
          ...state.uiChrome,
          [action.target]: !state.uiChrome[action.target]
        }
      };
    case 'dock-window-opened': {
      const debugDocks: DockWindowId[] = ['registers', 'memory', 'variables', 'code'];
      if (debugDocks.includes(action.windowId) && !state.debugSessionActive) {
        return {
          ...state,
          debugLogLines: [
            ...state.debugLogLines,
            '[debug] Start Debug before opening debug windows.'
          ]
        };
      }
      return updateDockWindow(state, action.windowId, { open: true });
    }
    case 'dock-window-closed':
      return updateDockWindow(state, action.windowId, { open: false });
    case 'dock-window-pin-toggled':
      return updateDockWindow(state, action.windowId, {
        pinned: !state.dockWindows[action.windowId].pinned
      });
    case 'dock-window-resized':
      return updateDockWindow(state, action.windowId, {
        width: Math.max(220, action.width),
        height: Math.max(120, action.height)
      });
    case 'dock-window-moved':
      return updateDockWindow(state, action.windowId, {
        x: Math.max(0, action.x),
        y: Math.max(0, action.y)
      });
    case 'project-file-added':
      return addProjectFile(state, action.file, action.content);
    case 'project-file-removed':
      return removeProjectFile(state, action.path);
    case 'project-file-renamed':
      return renameProjectFile(state, action.fromPath, action.toPath);
    case 'project-file-set-main':
      return setMainProjectFile(state, action.path);
    case 'project-file-properties-selected':
      return selectProjectFileProperties(state, action.path);
    case 'kun-ai-window-open-completed':
      return {
        ...state,
        kunStatus: action.status,
        logLines: [...state.logLines, `[ai] ${action.message}`]
      };
    case 'kun-preview-completed':
      return {
        ...state,
        activeSection: 'ai',
        activeBottomPanel: 'ai',
        kunStatus: action.result.code,
        kunPreview: action.result,
        logLines: [...state.logLines, ...action.result.logLines]
      };
    case 'kun-apply-completed':
      return applyKunPreviewResult(state, action.result);
    case 'kun-preview-rejected':
      return {
        ...state,
        activeSection: 'ai',
        activeBottomPanel: 'ai',
        kunStatus: 'Preview rejected',
        kunPreview: null,
        logLines: [...state.logLines, '[ai] Kun AI preview rejected.']
      };
    case 'kun-workspace-closed':
      return {
        ...state,
        activeSection: 'explorer',
        kunWorkspace: {
          ...state.kunWorkspace,
          open: false
        },
        logLines: [...state.logLines, '[ai] Kun AI workspace closed.']
      };
    case 'kun-workspace-mode-changed':
      return {
        ...state,
        kunWorkspace: createKunWorkspaceState(action.mode, {
          ...state.kunWorkspace,
          mode: action.mode
        })
      };
    case 'kun-workspace-prompt-changed':
      return {
        ...state,
        kunWorkspace: {
          ...state.kunWorkspace,
          prompt: action.prompt
        }
      };
    case 'kun-workspace-workflow-started':
      return {
        ...state,
        kunStatus: 'Workflow running',
        kunWorkspace: {
          ...state.kunWorkspace,
          serviceStatus: 'Submitting Kun workflow...',
          approval: null,
          lastResult: null,
          tasks: updateKunWorkspaceTaskStatus(state.kunWorkspace.tasks, 'generate', 'running')
        },
        logLines: [...state.logLines, '[ai] Submitting Kun workflow...']
      };
    case 'kun-workspace-workflow-completed':
      return applyKunWorkflowResult(state, action.result);
    case 'kun-workspace-automation-task-completed':
      return applyKunAutomationTaskResult(state, action.taskId, action.success, action.message);
    case 'kun-workspace-service-linked':
      return {
        ...state,
        kunWorkspace: {
          ...state.kunWorkspace,
          serviceStatus: `Local service linked: ${action.launch.baseUrl}`,
          serviceBaseUrl: action.launch.baseUrl,
          serviceEntry: action.launch.entry
        },
        logLines: [...state.logLines, `[ai] Kun local service linked at ${action.launch.baseUrl}.`]
      };
    case 'kun-workspace-service-started':
      return {
        ...state,
        kunWorkspace: {
          ...state.kunWorkspace,
          serviceStatus: 'Starting local service...',
          tasks: updateKunWorkspaceTaskStatus(state.kunWorkspace.tasks, 'generate', 'running')
        },
        logLines: [...state.logLines, '[ai] Starting Kun local service...']
      };
    case 'kun-workspace-service-start-completed':
      return {
        ...state,
        kunWorkspace: {
          ...state.kunWorkspace,
          serviceStatus: action.result.message,
          serviceBaseUrl: action.result.baseUrl ?? state.kunWorkspace.serviceBaseUrl,
          tasks: updateKunWorkspaceTaskStatus(
            state.kunWorkspace.tasks,
            'generate',
            action.result.status === 'running' ? 'done' : 'pending'
          )
        },
        logLines: [...state.logLines, `[ai] ${action.result.message}`]
      };
    case 'kun-workspace-service-start-failed':
      return {
        ...state,
        kunWorkspace: {
          ...state.kunWorkspace,
          serviceStatus: action.message,
          tasks: updateKunWorkspaceTaskStatus(state.kunWorkspace.tasks, 'generate', 'blocked')
        },
        logLines: [...state.logLines, `[ai] ${action.message}`]
      };
    case 'kun-workspace-automation-updated':
      return {
        ...state,
        kunWorkspace: createKunWorkspaceState(state.kunWorkspace.mode, {
          ...state.kunWorkspace,
          ...action.patch
        })
      };
    case 'go-to-diagnostic':
      return goToDiagnostic(state, action.diagnosticIndex);
    case 'go-to-source-map-entry':
      return goToSourceMapEntry(state, action.sourceMapIndex);
    case 'project-loaded':
      {
        const loadedProject = action.project ?? {
          ...createDefaultProject(action.projectName),
          files: action.projectFiles
        };

        return {
          ...state,
          project: loadedProject,
          windowTitle: '\u822a\u987aC\u4ee3\u7801\u7f16\u8bd1\u5668',
          projectPath: action.projectPath,
          projectName: action.projectName,
          projectFiles: action.projectFiles,
          projectFolders: createProjectFolders(action.projectFiles),
          activeProjectFilePath: null,
          projectTreeExpanded: createProjectTreeExpansion(action.projectFiles),
          projectTreeIncludedHeaders: {},
          projectSourceContents: {},
          activeSection: 'explorer',
          activeBottomPanel: 'output',
          serialStatus: formatSerialStatus(loadedProject.flash.comPort, loadedProject.flash.baudRate),
          logLines: []
        };
    }
    case 'editor-files-loaded': {
      const editorFiles = action.files.reduce<Record<string, EditorFileState>>((files, file) => {
        files[file.tabId] = { ...file, dirty: false };
        return files;
      }, {});
      const projectSourceContents = action.files.reduce<Record<string, string>>((contents, file) => {
        contents[file.path] = file.value;
        return contents;
      }, {});
      return {
        ...state,
        editorFiles,
        projectSourceContents: {
          ...state.projectSourceContents,
          ...projectSourceContents
        },
        activeEditorTab: action.files[0]?.tabId ?? state.activeEditorTab,
        editorBackStack: [],
        editorForwardStack: []
      };
    }
    case 'editor-content-changed': {
      const file = state.editorFiles[action.tabId];
      if (!file) return state;
      return {
        ...state,
        editorFiles: {
          ...state.editorFiles,
          [action.tabId]: {
            ...file,
            value: action.value,
            dirty: true
          }
        },
        projectSourceContents: {
          ...state.projectSourceContents,
          [file.path]: action.value
        }
      };
    }
    case 'editor-file-saved': {
      const file = state.editorFiles[action.tabId];
      if (!file) return state;
      return {
        ...state,
        editorFiles: {
          ...state.editorFiles,
          [action.tabId]: {
            ...file,
            dirty: false
          }
        },
        logLines: [...state.logLines, `[file] Saved ${file.path}`]
      };
    }
    case 'build-completed':
      return {
        ...state,
        activeBottomPanel: 'output',
        buildStatus: action.success ? 'SUCCESS' : 'FAILED',
        buildArtifacts: action.artifacts,
        buildDiagnostics: action.diagnostics,
        buildSourceMap: action.sourceMap,
        activeSourceMapIndex: null,
        logLines: [
          ...state.logLines,
          ...action.transcript.filter((line) => !line.startsWith('[artifact]')),
          ...action.diagnostics.flatMap((diagnostic) =>
            formatDiagnosticOutputLines(diagnostic, getDiagnosticSourceContent(state, diagnostic))
          )
        ]
      };
    case 'flash-started':
      return {
        ...state,
        activeSection: 'flash',
        activeBottomPanel: state.activeBottomPanel === 'flash' ? 'output' : state.activeBottomPanel,
        serialStatus: 'Programming...',
        flashProgress: {
          written: 0,
          total: 0,
          percent: 0,
          phase: 'programming',
          statusKey: 'connecting',
          dialogOpen: true
        },
        flashLogLines: limitFlashLogLines([
          ...state.flashLogLines,
          `[flash] ${action.message ?? 'Starting MTP download...'}`
        ])
      };
    case 'flash-progress': {
      const phase: FlashProgressState['phase'] =
        action.statusKey === 'verifying' || action.statusKey === 'offline-verify'
          ? 'verifying'
          : action.statusKey === 'completed'
            ? 'completed'
            : action.statusKey === 'failed'
              ? 'failed'
              : action.statusKey === 'cancelled'
                ? 'cancelled'
                : 'programming';
      return {
        ...state,
        flashProgress: {
          written: action.written,
          total: action.total,
          percent: action.percent,
          phase,
          statusKey: action.statusKey,
          dialogOpen: true
        }
      };
    }
    case 'flash-progress-dismissed':
      return {
        ...state,
        flashProgress: state.flashProgress
          ? { ...state.flashProgress, dialogOpen: false }
          : null
      };
    case 'flash-completed': {
      const progress = deriveFlashProgress(action.logLines, action.success, action.cancelled === true);
      const nextDeviceInfo =
        action.deviceInfo === undefined
          ? state.flashDeviceInfo
          : action.deviceInfo;
      const completedPort = action.portPath && !action.portPath.startsWith('(')
        ? action.portPath
        : undefined;
      const nextProject =
        completedPort
          ? {
              ...state.project,
              flash: {
                ...state.project.flash,
                comPort: completedPort
              }
            }
          : state.project;
      const nextFlashPorts =
        completedPort && !state.flashPorts.some((port) => port.path === completedPort)
          ? [
              ...state.flashPorts,
              { path: completedPort, manufacturer: 'Detected by MTP download', serialNumber: '' }
            ]
          : state.flashPorts;
      return {
        ...state,
        project: nextProject,
        flashPorts: nextFlashPorts,
        activeSection: 'flash',
        activeBottomPanel: state.activeBottomPanel === 'flash' ? 'output' : state.activeBottomPanel,
        serialStatus: action.cancelled ? 'Flash cancelled' : action.success ? 'Flash completed' : 'Flash failed',
        flashProgress: progress
          ? {
              ...progress,
              statusKey: action.cancelled ? 'cancelled' : action.success ? 'completed' : 'failed',
              dialogOpen: true
            }
          : {
              written: 0,
              total: 0,
              percent: action.success ? 100 : 0,
              phase: action.cancelled ? 'cancelled' : action.success ? 'completed' : 'failed',
              statusKey: action.cancelled ? 'cancelled' : action.success ? 'completed' : 'failed',
              dialogOpen: true
            },
        flashDeviceInfo: nextDeviceInfo,
        flashPortsReady: completedPort ? true : state.flashPortsReady,
        flashLogLines: limitFlashLogLines([`[flash] ${action.message}`, ...action.logLines])
      };
    }
    case 'flash-connection-tested': {
      const nextDeviceInfo =
        action.deviceInfo === undefined
          ? state.flashDeviceInfo
          : action.deviceInfo;
      const testing = Boolean(action.testing);
      const testedPort = action.portPath && !action.portPath.startsWith('(')
        ? action.portPath
        : undefined;
      const nextFlashPorts =
        action.ok && testedPort && !state.flashPorts.some((port) => port.path === testedPort)
          ? [
              ...state.flashPorts,
              { path: testedPort, manufacturer: 'Detected by connection test', serialNumber: '' }
            ]
          : state.flashPorts;
      const project =
        action.ok && testedPort
          ? {
              ...state.project,
              flash: {
                ...state.project.flash,
                comPort: testedPort
              }
            }
          : state.project;
      return {
        ...state,
        project,
        flashPorts: nextFlashPorts,
        flashPortsReady: action.ok && testedPort ? true : state.flashPortsReady,
        flashDeviceInfo: nextDeviceInfo,
        flashConnectionTest: {
          ok: action.ok,
          message: action.message,
          portPath: action.portPath,
          testing
        },
        serialStatus: testing
          ? 'Testing connection...'
          : action.ok
            ? `Connected${action.portPath ? `: ${action.portPath}` : ''}`
            : 'Connection failed',
        flashLogLines: action.ok
          ? state.flashLogLines
          : limitFlashLogLines([
              ...state.flashLogLines,
              `[flash] ${action.message}`,
              ...action.logLines
            ])
      };
    }
    case 'flash-log-appended':
      return {
        ...state,
        flashLogLines: limitFlashLogLines([...state.flashLogLines, ...action.lines])
      };
    case 'flash-log-filter-changed':
      return {
        ...state,
        flashLogFilter: action.filter
      };
    case 'flash-ports-loaded': {
      const source = action.source ?? 'manual';
      const previousPaths = state.flashPorts.map((port) => port.path);
      const nextPaths = action.ports.map((port) => port.path);
      const { added, removed } = diffSerialPortPaths(previousPaths, nextPaths);
      const selected = state.project.flash.comPort;
      const portMode = state.project.flash.portMode ?? 'auto';
      const selectedMissing = Boolean(selected && !nextPaths.includes(selected));
      const nextSelectedPort =
        portMode === 'auto' && selectedMissing ? '' : selected;
      const autoSelectedPort =
        action.ports.length > 0 && !nextSelectedPort && portMode === 'auto'
          ? action.ports[0].path
          : nextSelectedPort;
      const nextLogLines = [...state.flashLogLines];

      if (source === 'manual') {
        nextLogLines.push(
          action.ports.length > 0
            ? `[flash] ${action.ports.length} serial port(s) found: ${nextPaths.join(', ')}`
            : '[flash] No serial ports found.'
        );
      } else {
        if (added.length > 0) {
          nextLogLines.push(`[flash] Port(s) attached: ${added.join(', ')}`);
        }
        if (removed.length > 0) {
          nextLogLines.push(`[flash] Port(s) removed: ${removed.join(', ')}`);
        }
        if (selectedMissing && removed.includes(selected)) {
          nextLogLines.push(
            portMode === 'auto'
              ? `[flash] Selected ${selected} is no longer available. Auto mode will retry on the next detected port.`
              : `[flash] Selected ${selected} is no longer available.`
          );
        }
      }

      if (autoSelectedPort && autoSelectedPort !== selected) {
        nextLogLines.push(`[flash] Auto-selected ${autoSelectedPort}.`);
      }

      const project =
        autoSelectedPort !== selected
          ? {
              ...state.project,
              flash: {
                ...state.project.flash,
                comPort: autoSelectedPort,
                portMode: portMode === 'auto' ? 'auto' : state.project.flash.portMode
              }
            }
          : state.project;

      const serialStatus =
        selectedMissing && autoSelectedPort === selected
          ? `${selected} disconnected`
          : autoSelectedPort
            ? formatSerialStatus(autoSelectedPort, state.project.flash.baudRate)
          : selectedMissing
            ? `${selected} disconnected`
          : action.ports.length > 0
          ? formatSerialStatus(autoSelectedPort || action.ports[0].path, state.project.flash.baudRate)
          : selected
            ? `${selected} disconnected`
            : 'No serial ports';

      return {
        ...state,
        project,
        ...(source === 'manual' ? { activeSection: 'flash' as const } : {}),
        flashPorts: action.ports,
        flashPortsReady: true,
        serialStatus,
        flashDeviceInfo: selectedMissing ? null : state.flashDeviceInfo,
        flashLogLines: limitFlashLogLines(nextLogLines)
      };
    }
    case 'flash-port-selected': {
      const project = {
        ...state.project,
        flash: {
          ...state.project.flash,
          comPort: action.portPath,
          portMode: action.portPath ? ('manual' as const) : ('auto' as const)
        }
      };

      return {
        ...state,
        project,
        activeSection: 'flash',
        flashDeviceInfo: null,
        serialStatus: formatSerialStatus(action.portPath, project.flash.baudRate),
        flashLogLines: [
          ...state.flashLogLines,
          `[flash] Selected ${action.portPath} @ ${project.flash.baudRate}`
        ]
      };
    }
    case 'flash-config-saved':
      return {
        ...state,
        activeSection: 'flash',
        flashLogLines: [
          ...state.flashLogLines,
          `[flash] Saved flash settings to ${action.projectPath}`
        ]
      };
    case 'flash-config-save-failed':
      return {
        ...state,
        activeSection: 'flash',
        flashLogLines: [
          ...state.flashLogLines,
          `[flash] ${action.code}: ${action.message}`
        ]
      };
    case 'option-value-set':
      return {
        ...state,
        activeSection: 'flash',
        activeBottomPanel: 'option',
        optionDirty: true,
        optionVerifyMismatch: null,
        optionValues: {
          ...state.optionValues,
          [action.registerName]: action.value & 0xff
        },
        flashLogLines: [
          ...state.flashLogLines,
          `[option] ${action.registerName} = 0x${(action.value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`
        ]
      };
    case 'option-values-loaded':
      return {
        ...state,
        activeSection: 'flash',
        activeBottomPanel: 'option',
        serialStatus: 'OPTION read',
        optionDirty: false,
        optionVerifyMismatch: null,
        optionBaseline: Object.fromEntries(
          Object.entries(action.values).map(([name, value]) => [name, value & 0xff])
        ),
        optionValues: {
          ...state.optionValues,
          ...Object.fromEntries(
            Object.entries(action.values).map(([name, value]) => [name, value & 0xff])
          )
        },
        flashLogLines: [`[option] ${action.message}`, ...action.logLines]
      };
    case 'option-write-completed':
      return {
        ...state,
        activeSection: 'flash',
        activeBottomPanel: 'option',
        serialStatus: action.success ? 'OPTION written' : 'OPTION failed',
        optionVerifyMismatch: action.success ? null : action.verifyMismatch ?? null,
        ...(action.success && action.baselineValues
          ? {
              optionDirty: false,
              optionBaseline: Object.fromEntries(
                Object.entries(action.baselineValues).map(([name, value]) => [name, value & 0xff])
              ),
              optionValues: {
                ...state.optionValues,
                ...Object.fromEntries(
                  Object.entries(action.baselineValues).map(([name, value]) => [name, value & 0xff])
                )
              }
            }
          : action.success
            ? { optionDirty: false, optionBaseline: { ...state.optionValues } }
            : {}),
        flashLogLines: [`[option] ${action.message}`, ...action.logLines]
      };
    case 'hardware-breakpoint-set':
      return {
        ...state,
        activeSection: 'debug',
        activeBottomPanel: preserveDebugBottomPanel(state),
        debugBreakpointAddressInput: formatWord(action.address),
        hardwareBreakpoints: [action.address & 0xffff],
        debugLogLines: [
          ...state.debugLogLines,
          `[debug] Hardware breakpoint #0 set at ${formatWord(action.address)}`
        ]
      };
    case 'source-breakpoint-set': {
      const nextBreakpoint = {
        ...action.breakpoint,
        line: Math.max(1, action.breakpoint.line),
        mappedLine: Math.max(1, action.breakpoint.mappedLine),
        address: action.breakpoint.address & 0xffff,
        enabled: true,
        hit: false
      };
      const withoutSameLine = state.sourceBreakpoints.filter(
        (breakpoint) =>
          normalizeSourceName(breakpoint.sourceName) !== normalizeSourceName(nextBreakpoint.sourceName)
          || breakpoint.line !== nextBreakpoint.line
      );
      return {
        ...state,
        sourceBreakpoints:
          action.simulator === 'software'
            ? [...withoutSameLine, nextBreakpoint]
            : [nextBreakpoint]
      };
    }
    case 'source-breakpoint-disabled':
      return {
        ...state,
        sourceBreakpoints: state.sourceBreakpoints.map((breakpoint) =>
          (breakpoint.address & 0xffff) === (action.address & 0xffff)
            ? { ...breakpoint, enabled: false, hit: false }
            : breakpoint
        )
      };
    case 'source-breakpoint-enabled':
      return {
        ...state,
        sourceBreakpoints: state.sourceBreakpoints.map((breakpoint) =>
          (breakpoint.address & 0xffff) === (action.address & 0xffff)
            ? { ...breakpoint, enabled: true, hit: false }
            : breakpoint
        )
      };
    case 'source-breakpoint-cleared':
      return {
        ...state,
        sourceBreakpoints: state.sourceBreakpoints.filter((breakpoint) => {
          const matchesSourceLine =
            action.sourceName !== undefined
            && action.line !== undefined
            && normalizeSourceName(breakpoint.sourceName) === normalizeSourceName(action.sourceName)
            && breakpoint.line === action.line;
          const matchesAddress =
            action.address !== undefined
            && (breakpoint.address & 0xffff) === (action.address & 0xffff);
          return !matchesSourceLine && !matchesAddress;
        })
      };
    case 'source-breakpoints-cleared':
      return {
        ...state,
        sourceBreakpoints: []
      };
    case 'debug-breakpoint-input-changed':
      return {
        ...state,
        activeSection: 'debug',
        activeBottomPanel: preserveDebugBottomPanel(state),
        debugBreakpointAddressInput: action.value
      };
    case 'hardware-run-started':
      return {
        ...state,
        activeSection: 'debug',
        activeBottomPanel: preserveDebugBottomPanel(state),
        debugStatus: 'Running',
        sourceBreakpoints: clearSourceBreakpointHits(state.sourceBreakpoints),
        debugLogLines: [...state.debugLogLines, '[debug] Hardware run started.']
      };
    case 'hardware-breakpoint-stopped': {
      const address = action.address ?? state.hardwareBreakpoints[0] ?? null;
      const mappedState = address === null ? state : revealSourceMapAddress(state, address);

      return {
        ...mappedState,
        activeSection: 'debug',
        activeBottomPanel: preserveDebugBottomPanel(mappedState),
        debugStatus: 'Breakpoint stopped',
        debugCursorAddress: address,
        sourceBreakpoints: markSourceBreakpointHit(mappedState.sourceBreakpoints, address),
        debugLogLines: [
          ...state.debugLogLines,
          `[debug] 0x89 breakpoint stop${address === null ? '' : ` at ${formatWord(address)}`}`
        ]
      };
    }
    case 'hardware-debug-state-synced':
      return {
        ...state,
        activeSection: 'debug',
        activeBottomPanel: preserveDebugBottomPanel(state),
        debugPreviousSfrBytes: state.debugSfrBytes,
        debugPreviousSramBytes: state.debugSramBytes,
        debugSfrBytes: [...action.sfr],
        debugSramBytes: [...action.sram],
        debugLogLines: [
          ...state.debugLogLines,
          action.warning
            ? `[debug] ${action.warning}`
            : `[debug] 0x88 state synced: SFR=${action.sfr.length} SRAM=${action.sram.length}`
        ]
      };
    case 'watch-expression-added': {
      const expression = normalizeWatchExpression(action.expression);
      if (!expression) return state;
      if (state.watchExpressions.some((entry) => entry.toUpperCase() === expression.toUpperCase())) {
        return state;
      }
      return {
        ...state,
        watchExpressions: [...state.watchExpressions, expression]
      };
    }
    case 'watch-expression-removed': {
      if (action.index < 0 || action.index >= state.watchExpressions.length) return state;
      return {
        ...state,
        watchExpressions: state.watchExpressions.filter((_entry, index) => index !== action.index)
      };
    }
    case 'memory-region-changed': {
      const regionBase = MEMORY_REGION_BASE[action.region];
      return {
        ...state,
        memoryRegion: action.region,
        memoryAddressInput: state.memoryAddressLocked
          ? state.memoryAddressInput
          : formatWord(regionBase),
        activeSection: 'debug'
      };
    }
    case 'memory-address-input-changed':
      return {
        ...state,
        memoryAddressInput: action.value
      };
    case 'memory-address-applied': {
      const address = parseMemoryAddressInput(
        state.memoryAddressInput,
        0x80
      );
      return {
        ...state,
        memoryAddressInput: formatWord(address),
        memoryAddressLocked: true
      };
    }
    case 'memory-address-lock-toggled':
      return {
        ...state,
        memoryAddressLocked: !state.memoryAddressLocked
      };
    case 'code-address-input-changed':
      return {
        ...state,
        codeAddressInput: action.value
      };
    case 'code-address-applied': {
      const address = parseMemoryAddressInput(state.codeAddressInput, 0x0000);
      return {
        ...state,
        codeAddressInput: formatWord(address),
        codeAddressLocked: true
      };
    }
    case 'code-address-lock-toggled':
      return {
        ...state,
        codeAddressLocked: !state.codeAddressLocked
      };
    case 'find-results-loaded': {
      const findResults = action.matches
        .map((match) => ({ ...match }))
        .sort((left, right) => {
          const leftPath = left.path.replace(/\\/g, '/').toLowerCase();
          const rightPath = right.path.replace(/\\/g, '/').toLowerCase();
          if (leftPath !== rightPath) return leftPath.localeCompare(rightPath);
          if (left.line !== right.line) return left.line - right.line;
          return left.column - right.column;
        });
      return {
        ...state,
        findQuery: action.query,
        findResults,
        findFilesSearched: action.filesSearched,
        findActiveResultIndex: null,
        activeBottomPanel: 'find',
        dockWindows: {
          ...state.dockWindows,
          output: { ...state.dockWindows.output, open: true }
        }
      };
    }
    case 'find-result-selected':
      if (action.index < 0 || action.index >= state.findResults.length) return state;
      return {
        ...state,
        findActiveResultIndex: action.index,
        activeBottomPanel: 'find'
      };
    case 'hardware-debug-result': {
      const address = action.address ?? (
        action.status === 'Breakpoint stopped'
          ? state.hardwareBreakpoints[0] ?? null
          : undefined
      );
      const shouldClearBreakpoints = action.code === 'DEBUG_EXITED';
      const shouldSetBreakpoint =
        action.code === 'DEBUG_BREAKPOINT_SET'
        && action.success
        && action.breakpoints === undefined
        && action.address !== undefined
        && action.address !== null
        && action.status !== 'Breakpoint stopped';
      const shouldMoveCursor =
        action.code === 'DEBUG_ENTERED'
        || action.code === 'DEBUG_STEPPED'
        || action.code === 'DEBUG_STOPPED'
        || action.code === 'DEBUG_STATE_REFRESHED'
        || action.status === 'Breakpoint stopped';
      const nextBreakpoints =
        action.breakpoints !== undefined
          ? action.breakpoints.map((value) => value & 0xffff)
          : shouldClearBreakpoints
            ? []
            : action.code === 'DEBUG_BREAKPOINT_CLEARED'
              ? []
              : shouldSetBreakpoint
                ? applyBreakpointList(state.hardwareBreakpoints, action.address as number, state.project.debug.simulator)
                : state.hardwareBreakpoints;
      const nextSourceBreakpoints =
        shouldClearBreakpoints
          ? []
          : action.status === 'Breakpoint stopped' && address !== null && address !== undefined
            ? markSourceBreakpointHit(state.sourceBreakpoints, address)
            : action.code === 'DEBUG_RUNNING'
              ? clearSourceBreakpointHits(state.sourceBreakpoints)
              : state.sourceBreakpoints;

      const nextState = {
        ...state,
        activeSection: 'debug',
        activeBottomPanel:
          action.code === 'DEBUG_ENTERED' ? 'variables' : preserveDebugBottomPanel(state),
        debugStatus: action.status,
        debugSessionActive:
          action.code === 'DEBUG_ENTERED'
            ? true
            : shouldClearBreakpoints
              ? false
              : state.debugSessionActive,
        debugCursorAddress:
          shouldMoveCursor && address !== undefined
            ? address
            : shouldClearBreakpoints
              ? null
              : state.debugCursorAddress,
        hardwareBreakpoints: nextBreakpoints,
        sourceBreakpoints: nextSourceBreakpoints,
        debugBreakpointAddressInput:
          action.code === 'DEBUG_BREAKPOINT_SET' && action.address != null
            ? formatWord(action.address)
            : state.debugBreakpointAddressInput,
        debugPreviousSfrBytes: action.sfr ? state.debugSfrBytes : state.debugPreviousSfrBytes,
        debugPreviousSramBytes: action.sram ? state.debugSramBytes : state.debugPreviousSramBytes,
        debugSfrBytes: action.sfr ? [...action.sfr] : state.debugSfrBytes,
        debugSramBytes: action.sram ? [...action.sram] : state.debugSramBytes,
        dockWindows:
          action.code === 'DEBUG_ENTERED'
            ? openDebugDockWindows(state.dockWindows)
            : shouldClearBreakpoints
              ? closeDebugDockWindows(state.dockWindows)
            : state.dockWindows,
        codeAddressInput:
          shouldMoveCursor
          && address !== null
          && address !== undefined
          && !state.codeAddressLocked
            ? formatWord(address)
            : state.codeAddressInput,
        debugLogLines: [
          ...(action.silent ? [] : [`[debug] ${action.message}`]),
          ...(action.warning ? [`[debug] ${action.warning}`] : []),
          ...action.logLines
        ]
      };
      return shouldMoveCursor && address !== null && address !== undefined
        ? revealSourceMapAddress(nextState, address)
        : nextState;
    }
    case 'select-test-window':
      return {
        ...state,
        activeSection: 'test-mode',
        activeBottomPanel: 'test',
        activeTestWindow: action.windowId
      };
    case 'test-writer-settings-updated':
      return {
        ...state,
        testWriterIteration: normalizePositiveInteger(action.writerIteration, state.testWriterIteration, 1, 65535),
        testWriterWordCount: normalizePositiveInteger(action.wordCount, state.testWriterWordCount, 1, 1024)
      };
    case 'test-window-snapshot-loaded':
      return {
        ...state,
        activeSection: 'test-mode',
        activeBottomPanel: 'test',
        activeTestWindow: action.windowId,
          testWindowSnapshots: {
            ...state.testWindowSnapshots,
            [action.windowId]: [...action.bytes]
          },
        testLogLines: [
          ...state.testLogLines,
          `[test] ${formatTestWindowLabel(action.windowId)} snapshot ${action.bytes.length} bytes`
        ]
      };
    case 'test-window-result':
      return {
        ...state,
        activeSection: 'test-mode',
        activeBottomPanel: 'test',
        activeTestWindow: action.windowId,
        testWindowSnapshots: {
          ...state.testWindowSnapshots,
          [action.windowId]: [...action.bytes]
        },
        testWindowExecutions: {
          ...state.testWindowExecutions,
          [action.windowId]: action.execution ?? null
        },
        testLogLines: [`[test] ${action.message}`, ...action.logLines]
      };
    default:
      return state;
  }
}

function runCommand(state: WorkbenchState, commandId: CommandId): WorkbenchState {
  switch (commandId) {
    case 'save':
      return {
        ...state,
        logLines: [...state.logLines, `[file] ${state.activeEditorTab} save requested`]
      };
    case 'compile-current-file':
      return {
        ...state,
        activeBottomPanel: 'output',
        buildStatus: 'Building...',
        logLines: [...state.logLines, `[build] Compiling ${state.activeEditorTab}`]
      };
    case 'build-project':
      return {
        ...state,
        activeBottomPanel: 'output',
        buildStatus: 'Building...',
        logLines: [...state.logLines, `[build] Starting ${state.projectName}`]
      };
    case 'target-options':
      return {
        ...state,
        activeTargetOptionsTab: 'device'
      };
    case 'flash-download':
      return {
        ...state,
        activeSection: 'flash',
        activeBottomPanel: 'output',
        serialStatus: 'Programming MTP...',
        flashProgress: {
          written: 0,
          total: 0,
          percent: 0,
          phase: 'programming',
          statusKey: 'connecting',
          dialogOpen: true
        },
        flashLogLines: [...state.flashLogLines, '[flash] Starting MTP download...']
      };
    case 'start-debug':
      return {
        ...state,
        activeSection: 'debug',
        activeBottomPanel: 'variables',
        debugStatus: 'Entering hardware debug...',
        debugLogLines: [...state.debugLogLines, '[debug] Entering hardware debug mode...']
      };
    case 'open-ai':
      return {
        ...state,
        kunStatus: 'Opening native Kun AI window',
        logLines: [...state.logLines, '[ai] Opening native Kun AI programming window...']
      };
    case 'validate-data':
      return {
        ...state,
        activeBottomPanel: 'test',
        testLogLines: [
          ...state.testLogLines,
          '[data] Device data validation service is not connected yet.'
        ]
      };
  }
}

function closeProject(state: WorkbenchState): WorkbenchState {
  const closedPath = state.projectPath;
  const initialState = createInitialWorkbenchState();

  return {
    ...initialState,
    logLines: [
      ...state.logLines,
      closedPath ? `[project] Closed ${closedPath}` : '[project] No project is open.'
    ]
  };
}

function createInitialDockWindows(): Record<DockWindowId, DockWindowState> {
  return {
    project: { open: true, pinned: true, width: 300, height: 520, x: 0, y: 0 },
    output: { open: true, pinned: true, width: 960, height: 216, x: 300, y: 0 },
    memory: { open: false, pinned: true, width: 360, height: 220, x: 760, y: 180 },
    registers: { open: false, pinned: true, width: 360, height: 220, x: 760, y: 420 },
    variables: { open: false, pinned: true, width: 380, height: 240, x: 1120, y: 180 },
    code: { open: false, pinned: true, width: 520, height: 280, x: 980, y: 460 }
  };
}

function openDebugDockWindows(
  dockWindows: Record<DockWindowId, DockWindowState>
): Record<DockWindowId, DockWindowState> {
  return {
    ...dockWindows,
    output: { ...dockWindows.output, open: true },
    registers: { ...dockWindows.registers, open: true },
    memory: { ...dockWindows.memory, open: true },
    variables: { ...dockWindows.variables, open: true },
    code: { ...dockWindows.code, open: true }
  };
}

/** Close all debug docks when the session ends. */
function closeDebugDockWindows(
  dockWindows: Record<DockWindowId, DockWindowState>
): Record<DockWindowId, DockWindowState> {
  return {
    ...dockWindows,
    registers: { ...dockWindows.registers, open: false },
    memory: { ...dockWindows.memory, open: false },
    variables: { ...dockWindows.variables, open: false },
    code: { ...dockWindows.code, open: false }
  };
}

function preserveDebugBottomPanel(state: WorkbenchState): string {
  if (
    state.activeBottomPanel === 'memory'
    || state.activeBottomPanel === 'variables'
    || state.activeBottomPanel === 'code'
  ) {
    return state.activeBottomPanel;
  }
  if (state.activeBottomPanel === 'debug') {
    return 'variables';
  }
  return state.activeBottomPanel;
}

function updateDockWindow(
  state: WorkbenchState,
  windowId: DockWindowId,
  patch: Partial<DockWindowState>
): WorkbenchState {
  return {
    ...state,
    dockWindows: {
      ...state.dockWindows,
      [windowId]: {
        ...state.dockWindows[windowId],
        ...patch
      }
    }
  };
}

function createProjectTreeExpansion(files: ProjectSourceFile[]): Record<string, boolean> {
  const expanded: Record<string, boolean> = { root: true };

  for (const file of files) {
    const groupId = file.path.replace(/\\/g, '/').split('/').filter(Boolean).slice(0, -1).join('/') || 'root';
    expanded[groupId] = true;
    if (file.type === 'c') {
      expanded[file.path.replace(/\\/g, '/')] = true;
    }
  }

  return expanded;
}

function createProjectFolders(files: ProjectSourceFile[]): string[] {
  const folders = new Set<string>();

  for (const file of files) {
    const folderPath = getProjectFolderPath(file.path);
    if (folderPath) folders.add(folderPath);
  }

  return [...folders].sort((left, right) => left.localeCompare(right));
}

function addProjectFolder(state: WorkbenchState, path: string): WorkbenchState {
  const folderPath = normalizeProjectFolderPath(path);
  if (!folderPath) return state;
  const projectFolders = state.projectFolders.includes(folderPath)
    ? state.projectFolders
    : [...state.projectFolders, folderPath].sort((left, right) => left.localeCompare(right));

  return {
    ...state,
    projectFolders,
    projectTreeExpanded: {
      ...state.projectTreeExpanded,
      [folderPath]: true
    },
    logLines: [...state.logLines, `[project] Folder ${folderPath} ready`]
  };
}

function deleteProjectFolderState(state: WorkbenchState, path: string): WorkbenchState {
  const folderPath = normalizeProjectFolderPath(path);
  if (!folderPath) return state;
  const prefix = `${folderPath}/`;
  const projectFolders = state.projectFolders.filter(
    (candidate) => candidate !== folderPath && !candidate.startsWith(prefix)
  );
  const projectTreeExpanded = Object.fromEntries(
    Object.entries(state.projectTreeExpanded).filter(
      ([nodeId]) => nodeId !== folderPath && !nodeId.startsWith(prefix)
    )
  );
  const projectSourceContents = Object.fromEntries(
    Object.entries(state.projectSourceContents).filter(
      ([sourcePath]) => sourcePath !== folderPath && !sourcePath.startsWith(prefix)
    )
  );

  return {
    ...state,
    projectFolders,
    projectTreeExpanded,
    projectSourceContents
  };
}

function createKunWorkspaceState(
  mode: KunWorkspaceMode,
  patch: Partial<KunWorkspaceState> = {}
): KunWorkspaceState {
  const autoOpenProject = patch.autoOpenProject ?? true;
  const autoBuild = patch.autoBuild ?? true;
  const autoFlash = patch.autoFlash ?? false;

  return {
    open: patch.open ?? false,
    mode,
    prompt: patch.prompt ?? '',
    autoOpenProject,
    autoBuild,
    autoFlash,
    serviceStatus: patch.serviceStatus ?? 'Local service pending',
    serviceBaseUrl: patch.serviceBaseUrl ?? '',
    serviceEntry: patch.serviceEntry ?? '',
    targetProjectPath: patch.targetProjectPath ?? '',
    approval: patch.approval ?? null,
    lastResult: patch.lastResult ?? null,
    tasks: createKunWorkspaceTasks({ autoOpenProject, autoBuild, autoFlash })
  };
}

function createKunWorkspaceTasks(options: {
  autoOpenProject: boolean;
  autoBuild: boolean;
  autoFlash: boolean;
}): KunWorkspaceTask[] {
  return [
    { id: 'generate', label: 'Generate or modify project', status: 'pending' },
    {
      id: 'open-project',
      label: 'Open project in IDE',
      status: options.autoOpenProject ? 'pending' : 'blocked'
    },
    { id: 'build', label: 'Auto build', status: options.autoBuild ? 'pending' : 'blocked' },
    { id: 'flash', label: 'Auto flash', status: options.autoFlash ? 'pending' : 'blocked' }
  ];
}

function updateKunWorkspaceTaskStatus(
  tasks: KunWorkspaceTask[],
  taskId: string,
  status: KunWorkspaceTask['status']
): KunWorkspaceTask[] {
  return tasks.map((task) => (task.id === taskId ? { ...task, status } : task));
}

function openKunWorkspace(state: WorkbenchState): WorkbenchState {
  return {
    ...state,
    activeSection: 'ai',
    kunStatus: 'Workspace ready',
    kunWorkspace: createKunWorkspaceState(state.kunWorkspace.mode, {
      ...state.kunWorkspace,
      open: true,
      targetProjectPath: state.projectPath
    }),
    logLines: [...state.logLines, '[ai] Kun AI workspace opened.']
  };
}

function clearActivePanel(state: WorkbenchState): WorkbenchState {
  if (state.activeBottomPanel === 'output') {
    return {
      ...state,
      logLines: [],
      buildStatus: 'Idle',
      buildDiagnostics: [],
      activeSourceMapIndex: null
    };
  }
  if (state.activeBottomPanel === 'flash') return { ...state, flashLogLines: [] };
  if (state.activeBottomPanel === 'debug') return { ...state, debugLogLines: [] };
  if (state.activeBottomPanel === 'test') return { ...state, testLogLines: [] };
  if (state.activeBottomPanel === 'find') {
    return {
      ...state,
      findQuery: '',
      findResults: [],
      findFilesSearched: 0,
      findActiveResultIndex: null
    };
  }
  return state;
}

function applyKunPreviewResult(state: WorkbenchState, result: KunApplyPreviewState): WorkbenchState {
  const targetPath = normalizeProjectFilePath(result.targetFile);
  const targetTabId = findEditorTabIdByPath(state.editorFiles, targetPath);
  const appliedProjectSourceContents =
    result.ok && state.kunPreview?.ok
      ? {
          ...state.projectSourceContents,
          [targetPath]: state.kunPreview.content
        }
      : state.projectSourceContents;

  if (!targetTabId) {
    return {
      ...state,
      activeSection: 'ai',
      activeBottomPanel: 'ai',
      kunStatus: result.code,
      kunPreview: result.ok ? null : state.kunPreview,
      projectSourceContents: appliedProjectSourceContents,
      logLines: [...state.logLines, ...result.logLines]
    };
  }
  const targetFile = state.editorFiles[targetTabId];
  const appliedEditorFiles =
    result.ok && targetFile && state.kunPreview?.ok
      ? {
          ...state.editorFiles,
          [targetTabId]: {
            ...targetFile,
            value: state.kunPreview.content,
            dirty: false
          }
        }
      : state.editorFiles;

  return {
    ...state,
    activeSection: 'ai',
    activeBottomPanel: 'ai',
    kunStatus: result.code,
    kunPreview: result.ok ? null : state.kunPreview,
    editorFiles: appliedEditorFiles,
    projectSourceContents: appliedProjectSourceContents,
    logLines: [...state.logLines, ...result.logLines]
  };
}

function applyKunWorkflowResult(state: WorkbenchState, result: KunWorkflowState): WorkbenchState {
  if (!result.ok) {
    return {
      ...state,
      activeSection: 'ai',
      kunStatus: result.code,
      kunWorkspace: {
        ...state.kunWorkspace,
        serviceStatus: result.message,
        approval: toKunWorkflowApprovalInfo(result),
        lastResult: null,
        tasks: updateKunWorkspaceTaskStatus(state.kunWorkspace.tasks, 'generate', 'blocked')
      },
      logLines: [...state.logLines, ...result.logLines]
    };
  }

  let tasks = updateKunWorkspaceTaskStatus(state.kunWorkspace.tasks, 'generate', 'done');
  tasks = updateKunWorkspaceTaskStatus(tasks, 'open-project', state.kunWorkspace.autoOpenProject ? 'done' : 'blocked');
  tasks = updateKunWorkspaceTaskStatus(tasks, 'build', state.kunWorkspace.autoBuild ? 'running' : 'blocked');
  tasks = updateKunWorkspaceTaskStatus(tasks, 'flash', state.kunWorkspace.autoFlash ? 'pending' : 'blocked');

  return {
    ...state,
    activeSection: 'ai',
    kunStatus: result.code,
    projectPath: state.kunWorkspace.autoOpenProject ? result.projectPath : state.projectPath,
    kunWorkspace: {
      ...state.kunWorkspace,
      serviceStatus: result.message,
      targetProjectPath: result.projectPath,
      approval: null,
      lastResult: {
        projectPath: result.projectPath,
        threadId: result.threadId,
        turnId: result.turnId,
        changedFiles: result.changedFiles,
        ...(result.reviewDiff ? { reviewDiff: result.reviewDiff } : {})
      },
      tasks
    },
    logLines: [...state.logLines, ...result.logLines]
  };
}

function toKunWorkflowApprovalInfo(result: Extract<KunWorkflowState, { ok: false }>): KunWorkflowApprovalInfo | null {
  if (!result.approval || !result.threadId || !result.turnId) return null;
  return {
    ...result.approval,
    projectPath: result.projectPath,
    threadId: result.threadId,
    turnId: result.turnId
  };
}

function applyKunAutomationTaskResult(
  state: WorkbenchState,
  taskId: 'build' | 'flash',
  success: boolean,
  message: string
): WorkbenchState {
  let tasks = updateKunWorkspaceTaskStatus(state.kunWorkspace.tasks, taskId, success ? 'done' : 'blocked');
  if (taskId === 'build' && success && state.kunWorkspace.autoFlash) {
    tasks = updateKunWorkspaceTaskStatus(tasks, 'flash', 'running');
  }

  return {
    ...state,
    kunWorkspace: {
      ...state.kunWorkspace,
      tasks
    },
    logLines: [...state.logLines, `[ai] ${message}`]
  };
}

function addProjectFile(
  state: WorkbenchState,
  file: ProjectSourceFile,
  content: string
): WorkbenchState {
  const normalizedFile = { ...file, path: normalizeProjectFilePath(file.path) };
  const existing = state.projectFiles.some((candidate) => candidate.path === normalizedFile.path);
  const projectFiles = existing
    ? state.projectFiles.map((candidate) => (candidate.path === normalizedFile.path ? normalizedFile : candidate))
    : [...state.projectFiles, normalizedFile];
  const tabId = createEditorTabId(normalizedFile.path, projectFiles.map((candidate) => candidate.path));

  return {
    ...state,
    project: {
      ...state.project,
      files: projectFiles
    },
    projectFiles,
    projectFolders: ensureFolderInList(state.projectFolders, getProjectFolderPath(normalizedFile.path)),
    activeEditorTab: tabId,
    activeProjectFilePath: normalizedFile.path,
    editorFiles: {
      ...state.editorFiles,
      [tabId]: {
        tabId,
        path: normalizedFile.path,
        language: normalizedFile.type === 'asm' ? 'asm' : 'c',
        value: content,
        dirty: true
      }
    },
    projectSourceContents: {
      ...state.projectSourceContents,
      [normalizedFile.path]: content
    },
    logLines: [...state.logLines, `[project] Added ${normalizedFile.path}`]
  };
}

function openEditorFile(state: WorkbenchState, file: Omit<EditorFileState, 'dirty'>): WorkbenchState {
  return {
    ...state,
    activeEditorTab: file.tabId,
    activeProjectFilePath: file.path,
    editorFiles: {
      ...state.editorFiles,
      [file.tabId]: {
        ...file,
        dirty: false
      }
    },
    projectSourceContents: {
      ...state.projectSourceContents,
      [file.path]: file.value
    }
  };
}

export function resolveProjectTreeEditorFile(
  state: WorkbenchState,
  file: Pick<EditorFileState, 'tabId' | 'path'> & { type?: string }
): Omit<EditorFileState, 'dirty'> | null {
  const value = state.projectSourceContents[file.path];
  if (typeof value !== 'string') return null;

  return {
    tabId: file.tabId,
    path: file.path,
    language: file.type === 'asm' ? 'asm' : 'c',
    value
  };
}

function removeProjectFile(state: WorkbenchState, path: string): WorkbenchState {
  const normalizedPath = normalizeProjectFilePath(path);
  const tabId = findEditorTabIdByPath(state.editorFiles, normalizedPath);
  const projectFiles = state.projectFiles.filter((file) => file.path !== normalizedPath);
  const editorFiles = tabId
    ? Object.fromEntries(Object.entries(state.editorFiles).filter(([candidate]) => candidate !== tabId))
    : state.editorFiles;
  const { [normalizedPath]: _removedContent, ...projectSourceContents } = state.projectSourceContents;
  const nextActiveTab =
    tabId && state.activeEditorTab === tabId
      ? Object.keys(editorFiles)[0] ?? state.activeEditorTab
      : state.activeEditorTab;

  return {
    ...state,
    project: {
      ...state.project,
      files: projectFiles
    },
    projectFiles,
    projectFolders: reconcileFoldersAfterFileChange(state.projectFolders, projectFiles),
    editorFiles,
    projectSourceContents,
    activeEditorTab: nextActiveTab,
    activeProjectFilePath: state.activeProjectFilePath === normalizedPath ? null : state.activeProjectFilePath,
    editorBackStack: tabId ? state.editorBackStack.filter((candidate) => candidate !== tabId) : state.editorBackStack,
    editorForwardStack: tabId ? state.editorForwardStack.filter((candidate) => candidate !== tabId) : state.editorForwardStack,
    logLines: [...state.logLines, `[project] Removed ${normalizedPath}`]
  };
}

function renameProjectFile(
  state: WorkbenchState,
  fromPath: string,
  toPath: string
): WorkbenchState {
  const normalizedFromPath = normalizeProjectFilePath(fromPath);
  const normalizedToPath = normalizeProjectFilePath(toPath);
  const fromTabId = findEditorTabIdByPath(state.editorFiles, normalizedFromPath);
  const renamedFile = state.projectFiles.find((file) => file.path === normalizedFromPath);
  if (!renamedFile) return state;

  const nextFile = {
    ...renamedFile,
    path: normalizedToPath,
    type: inferProjectFileType(normalizedToPath)
  };
  const projectFiles = state.projectFiles.map((file) => (file.path === normalizedFromPath ? nextFile : file));
  const toTabId = createEditorTabId(normalizedToPath, projectFiles.map((file) => file.path));
  const editorFile = fromTabId ? state.editorFiles[fromTabId] : undefined;
  const editorFiles = fromTabId
    ? Object.fromEntries(Object.entries(state.editorFiles).filter(([candidate]) => candidate !== fromTabId))
    : state.editorFiles;
  const { [normalizedFromPath]: renamedContent, ...projectSourceContents } = state.projectSourceContents;
  const nextProjectSourceContents =
    renamedContent !== undefined
      ? {
          ...projectSourceContents,
          [normalizedToPath]: renamedContent
        }
      : projectSourceContents;

  return {
    ...state,
    project: {
      ...state.project,
      files: projectFiles
    },
    projectFiles,
    projectFolders: ensureFolderInList(
      reconcileFoldersAfterFileChange(state.projectFolders, projectFiles),
      getProjectFolderPath(normalizedToPath)
    ),
    activeEditorTab: fromTabId && state.activeEditorTab === fromTabId ? toTabId : state.activeEditorTab,
    activeProjectFilePath:
      state.activeProjectFilePath === normalizedFromPath ? normalizedToPath : state.activeProjectFilePath,
    projectSourceContents: nextProjectSourceContents,
    editorFiles: editorFile
      ? {
          ...editorFiles,
          [toTabId]: {
            ...editorFile,
            tabId: toTabId,
            path: normalizedToPath,
            language: nextFile.type === 'asm' ? 'asm' : 'c',
            dirty: true
          }
        }
      : editorFiles,
    editorBackStack: fromTabId
      ? state.editorBackStack.map((candidate) => (candidate === fromTabId ? toTabId : candidate))
      : state.editorBackStack,
    editorForwardStack: fromTabId
      ? state.editorForwardStack.map((candidate) => (candidate === fromTabId ? toTabId : candidate))
      : state.editorForwardStack,
    logLines: [...state.logLines, `[project] Renamed ${normalizedFromPath} to ${normalizedToPath}`]
  };
}

function setMainProjectFile(state: WorkbenchState, path: string): WorkbenchState {
  const normalizedPath = normalizeProjectFilePath(path);
  const projectFiles = state.projectFiles.map((file) => {
    if (file.path === normalizedPath && file.type === 'c') return { ...file, role: 'main' as const };
    if (file.role === 'main') return { ...file, role: 'source' as const };
    return file;
  });

  return {
    ...state,
    project: {
      ...state.project,
      files: projectFiles
    },
    projectFiles,
    activeProjectFilePath: normalizedPath,
    logLines: [...state.logLines, `[project] Set ${normalizedPath} as main source`]
  };
}

function selectProjectFileProperties(state: WorkbenchState, path: string): WorkbenchState {
  const normalizedPath = normalizeProjectFilePath(path);

  return {
    ...state,
    activeSection: 'explorer',
    activeProjectFilePath: normalizedPath,
    logLines: [...state.logLines, `[project] Properties ${normalizedPath}`]
  };
}

function selectTargetMcu(state: WorkbenchState, mcu: string): WorkbenchState {
  if (mcu === state.project.target.mcu) return state;
  const profile = getHkMcuProfile(mcu);

  return {
    ...state,
    project: {
      ...state.project,
      target: {
        ...state.project.target,
        ...profile
      }
    },
    logLines: [...state.logLines, `[project] Target MCU set to ${mcu}`]
  };
}

function selectTargetOptionsTab(state: WorkbenchState, tabId: TargetOptionsTabId): WorkbenchState {
  return {
    ...state,
    activeTargetOptionsTab: tabId
  };
}

function selectInterfaceSettingsTab(state: WorkbenchState, tabId: InterfaceSettingsTabId): WorkbenchState {
  return {
    ...state,
    activeInterfaceSettingsTab: tabId
  };
}

function updateTargetOptions(state: WorkbenchState, patch: TargetOptionsPatch): WorkbenchState {
  const targetPatch = patch.target ?? {};
  const profile = targetPatch.mcu ? getHkMcuProfile(targetPatch.mcu) : state.project.target;
  const project: HkProjectV2 = {
    ...state.project,
    target: {
      ...state.project.target,
      ...profile,
      ...targetPatch
    },
    build: {
      ...state.project.build,
      ...patch.build
    },
    debug: {
      ...state.project.debug,
      ...patch.debug
    },
    flash: {
      ...state.project.flash,
      ...patch.flash
    },
    includePaths: patch.includePaths ?? state.project.includePaths,
    defines: patch.defines ?? state.project.defines
  };

  return {
    ...state,
    project,
    serialStatus: formatSerialStatus(project.flash.comPort, project.flash.baudRate)
  };
}

function updateInterfaceSettings(state: WorkbenchState, patch: Partial<InterfaceSettingsState>): WorkbenchState {
  return {
    ...state,
    interfaceSettings: {
      ...state.interfaceSettings,
      ...patch,
      menuShortcuts: {
        ...state.interfaceSettings.menuShortcuts,
        ...(patch.menuShortcuts ?? {})
      }
    }
  };
}

function formatTargetOptionsTabLabel(tabId: TargetOptionsTabId): string {
  switch (tabId) {
    case 'c-asm':
      return 'C/C++';
    default:
      return tabId.charAt(0).toUpperCase() + tabId.slice(1);
  }
}

function formatInterfaceSettingsTabLabel(tabId: InterfaceSettingsTabId): string {
  switch (tabId) {
    case 'editor':
      return 'Editor';
    case 'colors-fonts':
      return 'Colors & Fonts';
    case 'shortcut-keys':
      return 'Shortcut Keys';
    case 'other':
      return 'Other';
  }
}

function revealEditorSymbol(state: WorkbenchState, tabId: string, line: number, column?: number): WorkbenchState {
  if (!state.editorFiles[tabId]) return state;

  return {
    ...state,
    activeEditorTab: tabId,
    pendingEditorReveal: {
      tabId,
      line,
      column
    }
  };
}

function selectEditorTab(state: WorkbenchState, tabId: string): WorkbenchState {
  if (tabId === state.activeEditorTab) return state;

  return {
    ...state,
    activeEditorTab: tabId,
    editorBackStack: [...state.editorBackStack, state.activeEditorTab],
    editorForwardStack: []
  };
}

function closeEditorTab(state: WorkbenchState, tabId: string): WorkbenchState {
  const tabIds = Object.keys(state.editorFiles);
  if (!state.editorFiles[tabId]) return state;

  const closedIndex = tabIds.indexOf(tabId);
  const remainingTabIds = tabIds.filter((candidate) => candidate !== tabId);
  const nextActiveTab =
    state.activeEditorTab === tabId
      ? remainingTabIds[Math.min(closedIndex, remainingTabIds.length - 1)] ?? ''
      : state.activeEditorTab;
  const { [tabId]: _closedFile, ...editorFiles } = state.editorFiles;

  return {
    ...state,
    activeEditorTab: nextActiveTab,
    editorFiles,
    editorBackStack: state.editorBackStack.filter((candidate) => candidate !== tabId),
    editorForwardStack: state.editorForwardStack.filter((candidate) => candidate !== tabId)
  };
}

function navigateEditorHistory(
  state: WorkbenchState,
  direction: 'back' | 'forward'
): WorkbenchState {
  if (direction === 'back') {
    const targetTab = state.editorBackStack.at(-1);
    if (!targetTab) return state;

    return {
      ...state,
      activeEditorTab: targetTab,
      editorBackStack: state.editorBackStack.slice(0, -1),
      editorForwardStack: [...state.editorForwardStack, state.activeEditorTab]
    };
  }

  const targetTab = state.editorForwardStack.at(-1);
  if (!targetTab) return state;

  return {
    ...state,
    activeEditorTab: targetTab,
    editorBackStack: [...state.editorBackStack, state.activeEditorTab],
    editorForwardStack: state.editorForwardStack.slice(0, -1)
  };
}

function goToDiagnostic(state: WorkbenchState, diagnosticIndex: number): WorkbenchState {
  const diagnostic = state.buildDiagnostics[diagnosticIndex];
  if (!diagnostic) return state;

  const tabId = findEditorTabIdByPath(state.editorFiles, diagnostic.sourceName);
  if (!tabId) return state;

  return {
    ...state,
    activeEditorTab: tabId,
    pendingEditorReveal: {
      tabId,
      line: diagnostic.line,
      column: Math.max(1, diagnostic.column ?? 1)
    }
  };
}

function goToSourceMapEntry(state: WorkbenchState, sourceMapIndex: number): WorkbenchState {
  const entry = state.buildSourceMap[sourceMapIndex];
  if (!entry) return state;

  const tabId = findEditorTabIdByPath(state.editorFiles, entry.sourceName);
  if (!tabId) {
    return {
      ...state,
      activeSourceMapIndex: sourceMapIndex,
      logLines: [
        ...state.logLines,
        `[mapping] ${entry.sourceName}:${entry.line} is not open in the editor.`
      ]
    };
  }

  return {
    ...state,
    activeEditorTab: tabId,
    pendingEditorReveal: {
      tabId,
      line: entry.line
    },
    activeSourceMapIndex: sourceMapIndex
  };
}

function revealSourceMapAddress(state: WorkbenchState, address: number): WorkbenchState {
  const sourceMapIndex = state.buildSourceMap.findIndex((entry) => (entry.address & 0xffff) === (address & 0xffff));
  if (sourceMapIndex < 0) return state;
  return goToSourceMapEntry(state, sourceMapIndex);
}

function normalizeProjectFilePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

function normalizeProjectFolderPath(folderPath: string): string {
  return normalizeProjectFilePath(folderPath).replace(/^\/+|\/+$/g, '');
}

function getProjectFolderPath(filePath: string): string {
  const segments = normalizeProjectFilePath(filePath).split('/').filter(Boolean);
  return segments.length > 1 ? segments.slice(0, -1).join('/') : 'root';
}

function ensureFolderInList(projectFolders: string[], folderPath: string): string[] {
  const normalizedFolderPath = normalizeProjectFolderPath(folderPath);
  if (!normalizedFolderPath) return projectFolders;
  if (projectFolders.includes(normalizedFolderPath)) return projectFolders;
  return [...projectFolders, normalizedFolderPath].sort((left, right) => left.localeCompare(right));
}

function reconcileFoldersAfterFileChange(
  projectFolders: string[],
  projectFiles: ProjectSourceFile[]
): string[] {
  const usedFolders = createProjectFolders(projectFiles);
  return [...new Set([...projectFolders, ...usedFolders])].sort((left, right) => left.localeCompare(right));
}

function inferProjectFileType(filePath: string): ProjectSourceFile['type'] {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.c')) return 'c';
  if (lower.endsWith('.asm') || lower.endsWith('.s')) return 'asm';
  if (lower.endsWith('.h') || lower.endsWith('.inc')) return 'header';
  return 'other';
}

export function deriveFlashProgress(
  logLines: string[],
  success: boolean,
  cancelled = false
): FlashProgressState | null {
  let written = 0;
  let total = 0;
  let percent = 0;
  let phase: FlashProgressState['phase'] = cancelled ? 'cancelled' : success ? 'completed' : 'failed';
  let elapsedMs: number | undefined;
  let throughputBytesPerSecond: number | undefined;

  for (const line of logLines) {
    const progressMatch = /progress\s+(\d+)\s*\/\s*(\d+)\s*\((\d+)%\)/i.exec(line);
    if (progressMatch) {
      written = Number(progressMatch[1]);
      total = Number(progressMatch[2]);
      percent = Number(progressMatch[3]);
      if (!cancelled) phase = success ? 'completed' : 'failed';
    }
    if (/MTP verify OK/i.test(line) || /OPTION verify OK/i.test(line)) {
      if (!cancelled) phase = success ? 'completed' : 'failed';
      if (total > 0) {
        written = total;
        percent = 100;
      }
    }
    const summaryMatch = /Summary\s+bytes=(\d+)\s+elapsed=(\d+)ms\s+throughput=([\d.]+)B\/s/i.exec(line);
    if (summaryMatch) {
      written = Number(summaryMatch[1]);
      total = Number(summaryMatch[1]);
      percent = 100;
      elapsedMs = Number(summaryMatch[2]);
      throughputBytesPerSecond = Number(summaryMatch[3]);
      if (!cancelled) phase = success ? 'completed' : 'failed';
    }
    const resultElapsedMatch = /Result=(?:OK|FAIL)\s+elapsed=(\d+)ms/i.exec(line);
    if (resultElapsedMatch && elapsedMs === undefined) {
      elapsedMs = Number(resultElapsedMatch[1]);
    }
    if (/verify mismatch/i.test(line)) {
      if (!cancelled) phase = 'failed';
    }
  }

  if (total === 0 && written === 0 && percent === 0) {
    return cancelled
      ? { written: 0, total: 0, percent: 0, phase: 'cancelled' }
      : success
      ? { written: 0, total: 0, percent: 100, phase: 'completed' }
      : { written: 0, total: 0, percent: 0, phase: 'failed' };
  }

  return {
    written,
    total,
    percent,
    phase,
    ...(elapsedMs === undefined ? {} : { elapsedMs }),
    ...(throughputBytesPerSecond === undefined ? {} : { throughputBytesPerSecond })
  };
}

function getDiagnosticSourceContent(
  state: WorkbenchState,
  diagnostic: BuildDiagnosticInfo
): string | undefined {
  const sourceName = normalizeProjectFilePath(diagnostic.sourceName).toLowerCase();
  const exact = Object.entries(state.projectSourceContents).find(
    ([path]) => normalizeProjectFilePath(path).toLowerCase() === sourceName
  );
  if (exact) return exact[1];

  const suffix = `/${sourceName}`;
  const matching = Object.entries(state.projectSourceContents).find(([path]) => {
    const normalizedPath = normalizeProjectFilePath(path).toLowerCase();
    return normalizedPath.endsWith(suffix) || sourceName.endsWith(`/${normalizedPath}`);
  });
  return matching?.[1];
}

const MAX_FLASH_LOG_LINES = 500;

function limitFlashLogLines(lines: string[]): string[] {
  return lines.length > MAX_FLASH_LOG_LINES ? lines.slice(-MAX_FLASH_LOG_LINES) : lines;
}

export function getFlashLogLineKind(line: string): Exclude<FlashLogFilter, 'all'> {
  const payload = line.trim().replace(/^(?:\[[^\]]+\]\s*)+/, '').trim();
  if (/^TX(?:\b|:|>|-)/i.test(payload)) return 'tx';
  if (/^RX(?:\b|:|>|-)/i.test(payload)) return 'rx';
  return 'status';
}

export function filterFlashLogLines(lines: string[], filter: FlashLogFilter): string[] {
  if (filter === 'all') return lines;
  return lines.filter((line) => getFlashLogLineKind(line) === filter);
}

function formatSerialStatus(comPort: string, baudRate: number): string {
  return comPort ? `${comPort} @ ${baudRate}` : 'Disconnected';
}

function normalizeSourceName(sourceName: string): string {
  return sourceName.replace(/\\/g, '/').toLowerCase();
}

function clearSourceBreakpointHits(breakpoints: SourceBreakpointInfo[]): SourceBreakpointInfo[] {
  return breakpoints.map((breakpoint) =>
    breakpoint.hit ? { ...breakpoint, hit: false } : breakpoint
  );
}

function markSourceBreakpointHit(
  breakpoints: SourceBreakpointInfo[],
  address: number | null
): SourceBreakpointInfo[] {
  if (address === null) return clearSourceBreakpointHits(breakpoints);
  const normalizedAddress = address & 0xffff;
  return breakpoints.map((breakpoint) => ({
    ...breakpoint,
    hit: (breakpoint.address & 0xffff) === normalizedAddress
  }));
}

/** Software accumulates breakpoints; hardware keeps a single slot. */
export function applyBreakpointList(
  current: number[],
  address: number,
  simulator: 'software' | 'hardware' | string
): number[] {
  const normalized = address & 0xffff;
  if (simulator === 'software') {
    return current.includes(normalized) ? current : [...current, normalized];
  }
  return [normalized];
}

export function diffSerialPortPaths(
  previousPaths: string[],
  nextPaths: string[]
): { added: string[]; removed: string[] } {
  const previous = new Set(previousPaths);
  const next = new Set(nextPaths);
  return {
    added: nextPaths.filter((path) => !previous.has(path)),
    removed: previousPaths.filter((path) => !next.has(path))
  };
}

export function isSelectedFlashPortMissing(state: {
  flashPortsReady: boolean;
  flashPorts: Array<{ path: string }>;
  project: { flash: { comPort: string } };
}): boolean {
  const selected = state.project.flash.comPort;
  if (!selected || !state.flashPortsReady) return false;
  return !state.flashPorts.some((port) => port.path === selected);
}

function formatWord(value: number): string {
  return `0x${(value & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

function normalizePositiveInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function formatTestWindowLabel(windowId: TestWindowId): string {
  const labels: Record<TestWindowId, string> = {
    'mtp-code': 'MTP CODE',
    sram: 'SRAM',
    sfr: 'SFR',
    writer1: 'Writer1',
    writer2: 'Writer2'
  };
  return labels[windowId];
}

const defaultMainCode = STARTUP_EXAMPLE_MAIN_CODE;

const defaultHeaderCode = HK64S8X_HEADER_CODE;
