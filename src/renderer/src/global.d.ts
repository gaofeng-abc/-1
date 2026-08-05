import type { HkProjectV2, SimulatorMode } from '../../shared/project-schema';

type IpcResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string; diagnostics?: unknown } };

interface ProjectFileResult {
  projectPath: string;
  project: HkProjectV2;
  diagnostics: Array<{ level: string; code: string; message: string }>;
}

interface ProjectTextFileResult {
  projectPath: string;
  filePath: string;
  absolutePath: string;
  content: string;
}

interface ProjectFolderResult {
  folderPath: string;
}

interface ProjectEntryDeleteResult {
  entryPath: string;
}

interface ExternalCFileResult {
  absolutePath: string;
  fileName: string;
  content: string;
}

interface IncludeDirectoryResult {
  directoryPath: string;
}

interface FlashProgramResult {
  ok: boolean;
  code: string;
  message: string;
  logLines: string[];
  failedAt?: string;
  portPath?: string;
  deviceInfoHex?: string;
  chipLabel?: string;
  firmwareVersion?: string;
}

interface FlashCancelResult {
  cancelled: boolean;
}

interface FlashOptionResult {
  ok: boolean;
  code: string;
  message: string;
  startAddress: number;
  values: number[];
  logLines: string[];
  verifyMismatch?: {
    address: number;
    expected: number;
    actual: number;
    registerName?: string;
    changedBits: string[];
  };
}

interface FlashPortInfo {
  path: string;
  manufacturer: string;
  serialNumber: string;
}

type HardwareDebugAction =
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

interface HardwareDebugResult {
  ok: boolean;
  code: string;
  message: string;
  status?: string;
  address?: number | null;
  breakpoints?: number[];
  sfr?: number[];
  sram?: number[];
  warning?: string;
  silent?: boolean;
  logLines: string[];
}

interface DeviceTestWindowResult {
  ok: boolean;
  code: string;
  execution?: 'hardware' | 'simulation';
  windowId: 'mtp-code' | 'sram' | 'sfr' | 'writer1' | 'writer2';
  message: string;
  baseAddress: number;
  bytes: number[];
  logLines: string[];
  failedAt?: string;
}

interface DeviceTestWindowRunOptions {
  writerIteration?: number;
  wordCount?: number;
}

interface BuildSourceMapResult {
  address: number;
  sourceName: string;
  line: number;
  text: string;
  machineBytes: number[];
  diagnosticRefs?: Array<{
    severity: string;
    code: string;
    message: string;
    sourceName: string;
    line: number;
  }>;
  symbolRefs?: Array<{
    name: string;
    kind: string;
    sourceName: string;
    line: number;
  }>;
  asmSourceName?: string;
  asmLine?: number;
  asmText?: string;
}

interface FlashProgramOptionPayload {
  startAddress: number;
  values: number[];
}

interface KunPreviewAttemptResult {
  repairRound: number;
  diagnostics: unknown[];
  repairPrompt?: string;
}

type KunGeneratePreviewResult =
  | {
      ok: true;
      code: string;
      message: string;
      targetFile: string;
      language: 'c' | 'asm';
      content: string;
      diff: string;
      attempts: KunPreviewAttemptResult[];
      logLines: string[];
    }
  | {
      ok: false;
      code: string;
      message: string;
      targetFile?: string;
      diff?: string;
      attempts: KunPreviewAttemptResult[];
      logLines: string[];
    };

type KunApplyPreviewResult =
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

interface KunLocalServiceLaunchResult {
  executable: string;
  cwd: string;
  entry: string;
  baseUrl: string;
  args: string[];
}

interface KunLocalServiceStatusResult {
  status: 'stopped' | 'starting' | 'running' | 'failed';
  baseUrl?: string;
  pid?: number;
  message: string;
}

type KunWorkflowModeResult = 'new-project' | 'modify-project';

interface KunWorkflowAutomationResult {
  openProject: boolean;
  build: boolean;
  flash: boolean;
}

interface KunWorkflowApprovalResult {
  approvalId: string;
  toolName: string;
  summary?: string;
  changedFiles?: KunWorkflowChangedFileResult[];
  reviewDiff?: string;
}

interface KunWorkflowChangedFileResult {
  path: string;
  toolName: string;
  diff?: string;
}

type KunWorkflowResult =
  | {
      ok: true;
      code: string;
      message: string;
      projectPath: string;
      threadId: string;
      turnId: string;
      changedFiles: KunWorkflowChangedFileResult[];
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
      approval?: KunWorkflowApprovalResult;
      logLines: string[];
    };

interface HkIdeApi {
  getAppInfo: () => Promise<{
    name: string;
    version: string;
    supportedTargets: string[];
    electron: string;
    chrome: string;
    node: string;
    appPath: string;
    executablePath: string;
  }>;
  closeApp: () => Promise<{ ok: true }>;
  getUserManual: () => Promise<IpcResult<{ manualPath: string; content: string }>>;
  openUserManual: () => Promise<IpcResult<{ manualPath: string }>>;
  openExternalUrl: (url: string) => Promise<IpcResult<{ url: string }>>;
  checkUpdates: () => Promise<IpcResult<{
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
  }>>;
  setWindowTheme: (backgroundColor: string, symbolColor: string) => Promise<{ ok: true }>;
  getSdkHeaderConfig: () => Promise<IpcResult<SdkHeaderConfigResult>>;
  selectSdkHeaderPath: () => Promise<IpcResult<SdkHeaderConfigResult>>;
  resetSdkHeaderPath: () => Promise<IpcResult<SdkHeaderConfigResult>>;
  showSdkHeaderInFolder: () => Promise<IpcResult<SdkHeaderConfigResult>>;
  createProject: (projectDirectory: string, projectName: string) => Promise<IpcResult<ProjectFileResult>>;
  createProjectWithDialog: (projectName: string, targetMcu?: string) => Promise<IpcResult<ProjectFileResult>>;
  openProject: (projectPath: string) => Promise<IpcResult<ProjectFileResult>>;
  openProjectWithDialog: () => Promise<IpcResult<ProjectFileResult>>;
  openExampleProject: (exampleId: string) => Promise<IpcResult<ProjectFileResult>>;
  showProjectFileInFolder: (projectPath: string, filePath: string) => Promise<IpcResult<{ ok: boolean }>>;
  buildProject: (
    projectPath: string,
    options?: { onlySourcePaths?: string[] }
  ) => Promise<IpcResult<{
    success: boolean;
    projectPath: string;
    diagnostics: Array<{
      severity: string;
      code: string;
      message: string;
      sourceName: string;
      line: number;
      column?: number;
    }>;
    artifacts: Array<{ kind: string; path: string }>;
    sourceMap: BuildSourceMapResult[];
    transcript: string[];
  }>>;
  listFlashPorts: () => Promise<IpcResult<FlashPortInfo[]>>;
  testFlashConnection: (projectPath: string) => Promise<IpcResult<{
    ok: boolean;
    code: string;
    message: string;
    portPath?: string;
    deviceInfoHex?: string;
    chipLabel?: string;
    firmwareVersion?: string;
    logLines: string[];
  }>>;
  programMtp: (
    projectPath: string,
    optionPayload?: FlashProgramOptionPayload
  ) => Promise<IpcResult<FlashProgramResult>>;
  programOffline: (projectPath: string) => Promise<IpcResult<FlashProgramResult>>;
  cancelFlash: () => Promise<IpcResult<FlashCancelResult>>;
  saveFlashLogWithDialog: (text: string) => Promise<IpcResult<{ filePath: string }>>;
  onFlashProgress: (
    handler: (progress: {
      phase: string;
      written: number;
      total: number;
      percent: number;
    }) => void
  ) => () => void;
  resetTarget: (projectPath: string, mode?: 'power' | 'software') =>
    Promise<IpcResult<FlashProgramResult>>;
  readOption: (projectPath: string) => Promise<IpcResult<FlashOptionResult>>;
  writeOption: (projectPath: string, values: number[], startAddress?: number) => Promise<IpcResult<FlashOptionResult>>;
  hardwareDebug: (
    action: HardwareDebugAction,
    projectPath?: string,
    address?: number,
    simulator?: SimulatorMode
  ) => Promise<IpcResult<HardwareDebugResult>>;
  runTestWindow: (
    projectPath: string,
    windowId: 'mtp-code' | 'sram' | 'sfr' | 'writer1' | 'writer2',
    simulator?: SimulatorMode,
    options?: DeviceTestWindowRunOptions
  ) => Promise<IpcResult<DeviceTestWindowResult>>;
  readProjectFile: (projectPath: string, filePath: string) => Promise<IpcResult<ProjectTextFileResult>>;
  writeProjectFile: (
    projectPath: string,
    filePath: string,
    content: string
  ) => Promise<IpcResult<ProjectTextFileResult>>;
  createProjectFolder: (projectPath: string, folderPath: string) => Promise<IpcResult<ProjectFolderResult>>;
  deleteProjectEntry: (projectPath: string, entryPath: string) => Promise<IpcResult<ProjectEntryDeleteResult>>;
  selectExternalCFile: () => Promise<IpcResult<ExternalCFileResult>>;
  selectIncludeDirectory: () => Promise<IpcResult<IncludeDirectoryResult>>;
  saveProject: (projectPath: string, project: HkProjectV2) => Promise<IpcResult<ProjectFileResult>>;
  saveProjectAs: (project: HkProjectV2) => Promise<IpcResult<ProjectFileResult>>;
  openKunAiWindow: () => Promise<IpcResult<{
    ok: boolean;
    code: string;
    message: string;
    pid?: number;
    command?: string;
    cwd?: string;
  }>>;
  onExternalProjectOpen: (
    handler: (result: { projectPath: string; project: HkProjectV2 }) => void
  ) => () => void;
  generateKunPreview: (
    projectPath: string,
    prompt: string,
    targetFile?: string
  ) => Promise<IpcResult<KunGeneratePreviewResult>>;
  getKunLocalServiceLaunch: () => Promise<IpcResult<KunLocalServiceLaunchResult>>;
  startKunLocalService: () => Promise<IpcResult<KunLocalServiceStatusResult>>;
  getKunLocalServiceStatus: () => Promise<IpcResult<KunLocalServiceStatusResult>>;
  stopKunLocalService: () => Promise<IpcResult<KunLocalServiceStatusResult>>;
  runKunWorkflow: (
    projectPath: string,
    projectName: string,
    mode: KunWorkflowModeResult,
    prompt: string,
    automation: KunWorkflowAutomationResult
  ) => Promise<IpcResult<KunWorkflowResult>>;
  decideKunWorkflowApproval: (
    projectPath: string,
    threadId: string,
    turnId: string,
    approvalId: string,
    decision: 'allow' | 'deny',
    reason?: string
  ) => Promise<IpcResult<KunWorkflowResult>>;
  applyKunPreview: (
    projectPath: string,
    targetFile: string,
    language: 'c' | 'asm',
    content: string,
    diff: string,
    approved?: boolean
  ) => Promise<IpcResult<KunApplyPreviewResult>>;
}

interface SdkHeaderConfigResult {
  configuredHeaderPath: string;
  defaultHeaderPath: string;
  effectiveHeaderPath: string;
  includePath: string;
  exists: boolean;
  source: 'configured' | 'default' | 'virtual' | 'invalid';
  error?: string;
}

declare global {
  interface Window {
    hkIde?: HkIdeApi;
  }
}

export {};
