import { contextBridge, ipcRenderer } from 'electron';
import type { HkProjectV2, SimulatorMode } from '../shared/project-schema';

contextBridge.exposeInMainWorld('hkIde', {
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),
  closeApp: () => ipcRenderer.invoke('app:quit'),
  getUserManual: () => ipcRenderer.invoke('app:getUserManual'),
  openUserManual: () => ipcRenderer.invoke('app:openUserManual'),
  openExternalUrl: (url: string) => ipcRenderer.invoke('app:openExternalUrl', url),
  checkUpdates: () => ipcRenderer.invoke('app:checkUpdates'),
  setWindowTheme: (backgroundColor: string, symbolColor: string) =>
    ipcRenderer.invoke('app:setWindowTheme', { backgroundColor, symbolColor }),
  getSdkHeaderConfig: () => ipcRenderer.invoke('app:getSdkHeaderConfig'),
  selectSdkHeaderPath: () => ipcRenderer.invoke('app:selectSdkHeaderPath'),
  resetSdkHeaderPath: () => ipcRenderer.invoke('app:resetSdkHeaderPath'),
  showSdkHeaderInFolder: () => ipcRenderer.invoke('app:showSdkHeaderInFolder'),
  createProject: (projectDirectory: string, projectName: string) =>
    ipcRenderer.invoke('project:create', { projectDirectory, projectName }),
  createProjectWithDialog: (projectName: string, targetMcu?: string) =>
    ipcRenderer.invoke('project:createWithDialog', { projectName, targetMcu }),
  openProject: (projectPath: string) => ipcRenderer.invoke('project:open', projectPath),
  openProjectWithDialog: () => ipcRenderer.invoke('project:openWithDialog'),
  openExampleProject: (exampleId: string) => ipcRenderer.invoke('project:openExample', exampleId),
  buildProject: (projectPath: string, options?: { onlySourcePaths?: string[] }) =>
    ipcRenderer.invoke('project:build', projectPath, options),
  showProjectFileInFolder: (projectPath: string, filePath: string) =>
    ipcRenderer.invoke('project:showFileInFolder', { projectPath, filePath }),
  listFlashPorts: () => ipcRenderer.invoke('flash:listPorts'),
  testFlashConnection: (projectPath: string) =>
    ipcRenderer.invoke('flash:testConnection', projectPath),
  programMtp: (
    projectPath: string,
    optionPayload?: { startAddress: number; values: number[] }
  ) => ipcRenderer.invoke('flash:programMtp', { projectPath, optionPayload }),
  programOffline: (projectPath: string) => ipcRenderer.invoke('flash:programOffline', projectPath),
  cancelFlash: () => ipcRenderer.invoke('flash:cancel'),
  saveFlashLogWithDialog: (text: string) =>
    ipcRenderer.invoke('flash:saveLogWithDialog', text),
  onFlashProgress: (handler: (progress: {
    phase: string;
    written: number;
    total: number;
    percent: number;
  }) => void) => {
    const wrapped = (
      _event: Electron.IpcRendererEvent,
      progress: { phase: string; written: number; total: number; percent: number }
    ) => handler(progress);
    ipcRenderer.on('flash:progress', wrapped);
    return () => ipcRenderer.removeListener('flash:progress', wrapped);
  },
  resetTarget: (projectPath: string, mode?: 'power' | 'software') =>
    ipcRenderer.invoke('flash:resetTarget', { projectPath, mode }),
  readOption: (projectPath: string) => ipcRenderer.invoke('flash:readOption', projectPath),
  writeOption: (projectPath: string, values: number[], startAddress = 0) =>
    ipcRenderer.invoke('flash:writeOption', { projectPath, values, startAddress }),
  hardwareDebug: (action: string, projectPath?: string, address?: number, simulator?: SimulatorMode) =>
    ipcRenderer.invoke('debug:hardware', { action, projectPath, address, simulator }),
  runTestWindow: (
    projectPath: string,
    windowId: string,
    simulator?: SimulatorMode,
    options?: { writerIteration?: number; wordCount?: number }
  ) =>
    ipcRenderer.invoke('test:runWindow', {
      projectPath,
      windowId,
      simulator,
      writerIteration: options?.writerIteration,
      wordCount: options?.wordCount
    }),
  readProjectFile: (projectPath: string, filePath: string) =>
    ipcRenderer.invoke('project:fileRead', { projectPath, filePath }),
  writeProjectFile: (projectPath: string, filePath: string, content: string) =>
    ipcRenderer.invoke('project:fileWrite', { projectPath, filePath, content }),
  createProjectFolder: (projectPath: string, folderPath: string) =>
    ipcRenderer.invoke('project:folderCreate', { projectPath, folderPath }),
  deleteProjectEntry: (projectPath: string, entryPath: string) =>
    ipcRenderer.invoke('project:entryDelete', { projectPath, entryPath }),
  selectExternalCFile: () => ipcRenderer.invoke('project:selectExternalCFile'),
  selectIncludeDirectory: () => ipcRenderer.invoke('project:selectIncludeDirectory'),
  saveProject: (projectPath: string, project: HkProjectV2) =>
    ipcRenderer.invoke('project:save', { projectPath, project }),
  saveProjectAs: (project: HkProjectV2) => ipcRenderer.invoke('project:saveWithDialog', project),
  openKunAiWindow: () => ipcRenderer.invoke('kun:openAiWindow'),
  onExternalProjectOpen: (handler: (result: { projectPath: string; project: HkProjectV2 }) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, result: { projectPath: string; project: HkProjectV2 }) =>
      handler(result);
    ipcRenderer.on('project:externalOpen', wrapped);
    return () => ipcRenderer.removeListener('project:externalOpen', wrapped);
  },
  generateKunPreview: (projectPath: string, prompt: string, targetFile?: string) =>
    ipcRenderer.invoke('kun:generatePreview', { projectPath, prompt, targetFile }),
  getKunLocalServiceLaunch: () => ipcRenderer.invoke('kun:getLocalServiceLaunch', {}),
  startKunLocalService: () => ipcRenderer.invoke('kun:startLocalService', {}),
  getKunLocalServiceStatus: () => ipcRenderer.invoke('kun:getLocalServiceStatus', {}),
  stopKunLocalService: () => ipcRenderer.invoke('kun:stopLocalService', {}),
  runKunWorkflow: (
    projectPath: string,
    projectName: string,
    mode: 'new-project' | 'modify-project',
    prompt: string,
    automation: { openProject: boolean; build: boolean; flash: boolean }
  ) =>
    ipcRenderer.invoke('kun:runWorkflow', {
      projectPath,
      projectName,
      mode,
      prompt,
      automation
    }),
  decideKunWorkflowApproval: (
    projectPath: string,
    threadId: string,
    turnId: string,
    approvalId: string,
    decision: 'allow' | 'deny',
    reason?: string
  ) =>
    ipcRenderer.invoke('kun:decideWorkflowApproval', {
      projectPath,
      threadId,
      turnId,
      approvalId,
      decision,
      reason
    }),
  applyKunPreview: (
    projectPath: string,
    targetFile: string,
    language: 'c' | 'asm',
    content: string,
    diff: string,
    approved = false
  ) =>
    ipcRenderer.invoke('kun:applyPreview', {
      projectPath,
      targetFile,
      language,
      content,
      diff,
      approved
    })
});
