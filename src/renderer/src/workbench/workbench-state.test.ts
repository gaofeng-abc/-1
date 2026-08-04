import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '../../../shared/project-schema';
import {
  createInitialWorkbenchState,
  filterFlashLogLines,
  getFlashLogLineKind,
  resolveProjectTreeEditorFile,
  workbenchReducer
} from './workbench-state';
import { getProjectTreeGroups } from './workbench-model';

describe('workbench state', () => {
  it('starts with an empty compile output log', () => {
    const state = createInitialWorkbenchState();

    expect(state.logLines).toEqual([]);
  });

  it('opens the startup page with the four-digit seven-segment example', () => {
    const state = createInitialWorkbenchState();
    const mainFile = state.editorFiles['main.c'];

    expect(state.activeEditorTab).toBe('main.c');
    expect(mainFile.path).toBe('src/main.c');
    expect(mainFile.value).toContain('void main(void)');
    expect(mainFile.value).toContain('PA_POE = 0x6C;');
    expect(mainFile.value).toContain('PB_POE = 0xFF;');
    expect(mainFile.value).toContain('PA_PIO = 0x64;');
    expect(mainFile.value).toContain('PA_PIO = 0x20;');
    expect(mainFile.value).not.toContain('return 0');
  });

  it('switches activity, editor tab, and bottom panel', () => {
    let state = createInitialWorkbenchState();

    state = workbenchReducer(state, { type: 'activate-section', sectionId: 'ai' });
    state = workbenchReducer(state, { type: 'select-editor-tab', tabId: 'startup.asm' });
    state = workbenchReducer(state, { type: 'select-bottom-panel', panelId: 'output' });

    expect(state.activeSection).toBe('ai');
    expect(state.activeEditorTab).toBe('startup.asm');
    expect(state.activeBottomPanel).toBe('output');
  });

  it('switches Keil Project Workspace tabs independently from editor tabs', () => {
    let state = createInitialWorkbenchState();

    state = workbenchReducer(state, { type: 'select-project-workspace-tab', tabId: 'functions' });
    state = workbenchReducer(state, { type: 'select-editor-tab', tabId: 'hk64s8x.h' });

    expect(state.activeSection).toBe('explorer');
    expect(state.activeProjectWorkspaceTab).toBe('functions');
    expect(state.activeEditorTab).toBe('hk64s8x.h');
  });

  it('records command activity in the output log and status slots', () => {
    let state = createInitialWorkbenchState();

    state = workbenchReducer(state, { type: 'run-command', commandId: 'build-project' });
    state = workbenchReducer(state, { type: 'run-command', commandId: 'start-debug' });

    expect(state.buildStatus).toBe('Building...');
    expect(state.debugStatus).toBe('Entering hardware debug...');
    expect(state.logLines).toContain('[build] Starting HK64S103_Project');
    expect(state.debugLogLines).toContain('[debug] Entering hardware debug mode...');
  });

  it('marks the build as running before the build service returns', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'run-command',
      commandId: 'build-project'
    });

    expect(state.activeBottomPanel).toBe('output');
    expect(state.buildStatus).toBe('Building...');
    expect(state.logLines.at(-1)).toBe('[build] Starting HK64S103_Project');
  });

  it('appends project operation feedback to the output log', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'append-log',
      line: '[project] Saved C:/demo/Blink.hkproj'
    });

    expect(state.logLines.at(-1)).toBe('[project] Saved C:/demo/Blink.hkproj');
  });

  it('stores the current project path and keeps build output clean when a project is loaded', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'append-log',
      line: '[build] Previous project output'
    });

    state = workbenchReducer(state, {
      type: 'project-loaded',
      projectPath: 'C:/demo/Blink.hkproj',
      projectName: 'Blink',
      projectFiles: [
        { path: 'src/main.c', type: 'c', role: 'main' },
        { path: 'include/hk64s8x.h', type: 'header', role: 'include' }
      ]
    });

    expect(state.projectPath).toBe('C:/demo/Blink.hkproj');
    expect(state.projectName).toBe('Blink');
    expect(state.projectFiles).toEqual([
      { path: 'src/main.c', type: 'c', role: 'main' },
      { path: 'include/hk64s8x.h', type: 'header', role: 'include' }
    ]);
    expect(state.logLines).toEqual([]);
  });

  it('formats the native window title from project state', () => {
    let state = createInitialWorkbenchState();

    expect(state.windowTitle).toBe('\u822a\u987aC\u4ee3\u7801\u7f16\u8bd1\u5668');

    state = workbenchReducer(state, {
      type: 'project-loaded',
      projectPath: 'C:/demo/Blink/Blink.hkproj',
      projectName: 'Blink',
      projectFiles: [
        { path: 'src/main.c', type: 'c', role: 'main' },
        { path: 'include/hk64s8x.h', type: 'header', role: 'include' }
      ]
    });

    expect(state.windowTitle).toBe('\u822a\u987aC\u4ee3\u7801\u7f16\u8bd1\u5668');
  });

  it('closes the current project and returns to the startup title', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'project-loaded',
      projectPath: 'C:/demo/Blink/Blink.hkproj',
      projectName: 'Blink',
      projectFiles: [{ path: 'src/main.c', type: 'c', role: 'main' }]
    });

    state = workbenchReducer(state, { type: 'project-closed' });

    expect(state.projectPath).toBe('');
    expect(state.windowTitle).toBe('\u822a\u987aC\u4ee3\u7801\u7f16\u8bd1\u5668');
    expect(state.projectName).toBe('HK64S103_Project');
    expect(state.activeEditorTab).toBe('main.c');
    expect(state.logLines.at(-1)).toBe('[project] Closed C:/demo/Blink/Blink.hkproj');
  });

  it('toggles project tree folder expansion state', () => {
    let state = createInitialWorkbenchState();

    expect(state.projectTreeExpanded).toMatchObject({
      root: true,
      src: true
    });

    state = workbenchReducer(state, { type: 'project-tree-node-toggled', nodeId: 'src' });
    expect(state.projectTreeExpanded.src).toBe(false);

    state = workbenchReducer(state, { type: 'project-tree-node-toggled', nodeId: 'src' });
    expect(state.projectTreeExpanded.src).toBe(true);
  });

  it('toggles included header visibility for a C source node', () => {
    let state = createInitialWorkbenchState();

    state = workbenchReducer(state, {
      type: 'project-tree-included-headers-toggled',
      path: 'src/main.c'
    });
    expect(state.projectTreeIncludedHeaders['src/main.c']).toBe(false);

    state = workbenchReducer(state, {
      type: 'project-tree-included-headers-toggled',
      path: 'src/main.c'
    });
    expect(state.projectTreeIncludedHeaders['src/main.c']).toBe(true);
  });

  it('opens and closes dock windows from the View menu model', () => {
    let state = createInitialWorkbenchState();

    expect(state.dockWindows.project.open).toBe(true);
    expect(state.dockWindows.output.open).toBe(true);
    expect(state.dockWindows.variables.open).toBe(false);
    expect(state.dockWindows.code.open).toBe(false);

    state = workbenchReducer(state, { type: 'dock-window-closed', windowId: 'project' });
    expect(state.dockWindows.project.open).toBe(false);

    state = workbenchReducer(state, { type: 'dock-window-opened', windowId: 'project' });
    expect(state.dockWindows.project.open).toBe(true);

    state = workbenchReducer(state, { type: 'dock-window-opened', windowId: 'variables' });
    state = workbenchReducer(state, { type: 'dock-window-opened', windowId: 'code' });
    expect(state.dockWindows.variables.open).toBe(false);
    expect(state.dockWindows.code.open).toBe(false);

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_ENTERED',
      status: 'Debug entered',
      message: 'Entered',
      address: 0,
      logLines: []
    });
    expect(state.dockWindows.variables.open).toBe(true);
    expect(state.dockWindows.code.open).toBe(true);
  });

  it('toggles status bar and toolbar chrome from the View menu controls', () => {
    let state = createInitialWorkbenchState();

    expect(state.uiChrome).toEqual({
      statusBar: true,
      fileToolbar: true,
      buildToolbar: true
    });

    state = workbenchReducer(state, { type: 'ui-chrome-toggled', target: 'statusBar' });
    state = workbenchReducer(state, { type: 'ui-chrome-toggled', target: 'fileToolbar' });
    state = workbenchReducer(state, { type: 'ui-chrome-toggled', target: 'buildToolbar' });

    expect(state.uiChrome).toEqual({
      statusBar: false,
      fileToolbar: false,
      buildToolbar: false
    });
  });

  it('updates interface configuration for language, encoding, font, theme, tab size, and menu shortcuts', () => {
    const initialState = createInitialWorkbenchState();
    let state = workbenchReducer(initialState, {
      type: 'select-interface-settings-tab',
      tabId: 'shortcut-keys'
    });

    state = workbenchReducer(state, {
      type: 'interface-settings-updated',
      patch: {
        language: 'zh-CN',
        encoding: 'gbk',
        tabSize: 2,
        theme: 'purple-white',
        fontFamily: 'Microsoft YaHei UI',
        fontSize: 16,
        fontColor: '#23324a',
        menuShortcuts: {
          'project-build': 'Alt+B'
        }
      }
    });

    expect(state.activeSection).toBe(initialState.activeSection);
    expect(state.activeInterfaceSettingsTab).toBe('shortcut-keys');
    expect(state.interfaceSettings).toMatchObject({
      language: 'zh-CN',
      encoding: 'gbk',
      tabSize: 2,
      theme: 'purple-white',
      fontFamily: 'Microsoft YaHei UI',
      fontSize: 16,
      fontColor: '#23324a'
    });
    expect(state.interfaceSettings.menuShortcuts['project-build']).toBe('Alt+B');
    expect(state.logLines).toEqual(initialState.logLines);
  });

  it('pins and resizes Keil-style dock windows', () => {
    let state = createInitialWorkbenchState();

    state = workbenchReducer(state, { type: 'dock-window-pin-toggled', windowId: 'output' });
    expect(state.dockWindows.output.pinned).toBe(false);

    state = workbenchReducer(state, {
      type: 'dock-window-resized',
      windowId: 'output',
      width: 980,
      height: 240
    });
    expect(state.dockWindows.output.width).toBe(980);
    expect(state.dockWindows.output.height).toBe(240);

    state = workbenchReducer(state, {
      type: 'dock-window-moved',
      windowId: 'output',
      x: 120,
      y: 64
    });
    expect(state.dockWindows.output.x).toBe(120);
    expect(state.dockWindows.output.y).toBe(64);
  });

  it('keeps the full loaded project configuration in workbench state', () => {
    const project = createDefaultProject('Blink');
    project.target.mcu = 'HK64S8102';
    project.flash.comPort = 'COM7';
    project.flash.baudRate = 115200;
    project.build.optimization = 'size';

    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'project-loaded',
      projectPath: 'C:/demo/Blink.hkproj',
      projectName: project.name,
      projectFiles: project.files,
      project
    });

    expect(state.project?.target.mcu).toBe('HK64S8102');
    expect(state.project?.flash.comPort).toBe('COM7');
    expect(state.project?.build.optimization).toBe('size');
    expect(state.serialStatus).toBe('COM7 @ 115200');
  });

  it('adds a project source file and opens an editor tab for it', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'project-file-added',
      file: { path: 'src/driver.c', type: 'c', role: 'source' },
      content: 'void Driver_Init(void) {}\n'
    });

    expect(state.projectFiles).toContainEqual({ path: 'src/driver.c', type: 'c', role: 'source' });
    expect(state.project.files).toContainEqual({ path: 'src/driver.c', type: 'c', role: 'source' });
    expect(state.editorFiles['driver.c']).toMatchObject({
      tabId: 'driver.c',
      path: 'src/driver.c',
      language: 'c',
      value: 'void Driver_Init(void) {}\n',
      dirty: true
    });
    expect(state.activeEditorTab).toBe('driver.c');
    expect(state.logLines.at(-1)).toBe('[project] Added src/driver.c');
  });

  it('tracks visible project folders independently from source membership', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'project-folder-created',
      path: 'src/drivers'
    });

    expect(state.projectFolders).toContain('src/drivers');
    expect(state.projectTreeExpanded['src/drivers']).toBe(true);

    state = workbenchReducer(state, {
      type: 'project-file-added',
      file: { path: 'src/drivers/gpio.c', type: 'c', role: 'source' },
      content: 'void GPIO_Init(void) {}\n'
    });

    expect(state.projectFolders).toContain('src/drivers');

    state = workbenchReducer(state, {
      type: 'project-folder-deleted',
      path: 'src/drivers'
    });

    expect(state.projectFolders).not.toContain('src/drivers');
    expect(state.projectTreeExpanded['src/drivers']).toBeUndefined();
  });

  it('renames a project file across project files and editor tabs', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'project-file-added',
      file: { path: 'src/driver.c', type: 'c', role: 'source' },
      content: 'void Driver_Init(void) {}\n'
    });

    state = workbenchReducer(state, {
      type: 'project-file-renamed',
      fromPath: 'src/driver.c',
      toPath: 'src/io_driver.c'
    });

    expect(state.projectFiles).not.toContainEqual({ path: 'src/driver.c', type: 'c', role: 'source' });
    expect(state.projectFiles).toContainEqual({ path: 'src/io_driver.c', type: 'c', role: 'source' });
    expect(state.editorFiles['driver.c']).toBeUndefined();
    expect(state.editorFiles['io_driver.c']).toMatchObject({
      tabId: 'io_driver.c',
      path: 'src/io_driver.c',
      value: 'void Driver_Init(void) {}\n',
      dirty: true
    });
    expect(state.activeEditorTab).toBe('io_driver.c');
    expect(state.logLines.at(-1)).toBe('[project] Renamed src/driver.c to src/io_driver.c');
  });

  it('removes a project file and closes its editor tab', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'project-file-added',
      file: { path: 'src/driver.c', type: 'c', role: 'source' },
      content: 'void Driver_Init(void) {}\n'
    });

    state = workbenchReducer(state, {
      type: 'project-file-removed',
      path: 'src/driver.c'
    });

    expect(state.projectFiles.some((file) => file.path === 'src/driver.c')).toBe(false);
    expect(state.project.files.some((file) => file.path === 'src/driver.c')).toBe(false);
    expect(state.editorFiles['driver.c']).toBeUndefined();
    expect(state.activeEditorTab).toBe('main.c');
    expect(state.logLines.at(-1)).toBe('[project] Removed src/driver.c');
  });

  it('sets a project C file as the main source and demotes the previous main file', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'project-file-added',
      file: { path: 'src/app.c', type: 'c', role: 'source' },
      content: 'int app_main(void) { return 0; }\n'
    });

    state = workbenchReducer(state, {
      type: 'project-file-set-main',
      path: 'src/app.c'
    });

    expect(state.projectFiles.find((file) => file.path === 'src/main.c')?.role).toBe('source');
    expect(state.projectFiles.find((file) => file.path === 'src/app.c')?.role).toBe('main');
    expect(state.project.files.find((file) => file.path === 'src/app.c')?.role).toBe('main');
    expect(state.logLines.at(-1)).toBe('[project] Set src/app.c as main source');
  });

  it('selects project file properties without changing file membership', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'project-file-properties-selected',
      path: 'src/main.c'
    });

    expect(state.activeProjectFilePath).toBe('src/main.c');
    expect(state.activeSection).toBe('explorer');
    expect(state.logLines.at(-1)).toBe('[project] Properties src/main.c');
  });

  it('records real build artifacts and diagnostics from the build service', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'build-completed',
      success: true,
      transcript: [
        "Rebuilding 'Blink'",
        'compiling src/main.c...',
        '[artifact] C:/demo/build/main.bin',
        'Program Size: Code=27024 RO-data=880 RW-data=404 ZI-data=7364',
        'SUCCESS'
      ],
      artifacts: [
        { kind: 'asm', path: 'C:/demo/build/main.asm' },
        { kind: 'bin', path: 'C:/demo/build/main.bin' },
        { kind: 'hex', path: 'C:/demo/build/main.hex' }
      ],
      sourceMap: [],
      diagnostics: []
    });

    expect(state.buildStatus).toBe('SUCCESS');
    expect(state.activeBottomPanel).toBe('output');
    expect(state.buildArtifacts).toHaveLength(3);
    expect(state.logLines.some((line) => line.startsWith('[artifact]'))).toBe(false);
    expect(state.logLines).toEqual(
      expect.arrayContaining([
        "Rebuilding 'Blink'",
        'compiling src/main.c...',
        'Program Size: Code=27024 RO-data=880 RW-data=404 ZI-data=7364',
        'SUCCESS'
      ])
    );
  });

  it('closes the final editor tab and leaves the editor empty', () => {
    const state = workbenchReducer(
      workbenchReducer(createInitialWorkbenchState(), {
        type: 'close-editor-tab',
        tabId: 'hk64s8x.h'
      }),
      {
        type: 'close-editor-tab',
        tabId: 'main.c'
      }
    );

    expect(state.editorFiles).toEqual({});
    expect(state.activeEditorTab).toBe('');
    expect(state.editorBackStack).toEqual([]);
    expect(state.editorForwardStack).toEqual([]);
  });

  it('keeps included-header tree data after all editor tabs are closed', () => {
    const state = workbenchReducer(
      workbenchReducer(createInitialWorkbenchState(), {
        type: 'close-editor-tab',
        tabId: 'hk64s8x.h'
      }),
      {
        type: 'close-editor-tab',
        tabId: 'main.c'
      }
    );
    const groups = getProjectTreeGroups(state.projectName, state.projectFiles, {
      includePaths: state.project.includePaths,
      folders: state.projectFolders,
      sourceContents: state.projectSourceContents
    });
    const mainFile = groups.flatMap((group) => group.files).find((file) => file.path === 'src/main.c');

    expect(state.editorFiles).toEqual({});
    expect(state.projectSourceContents['src/main.c']).toContain('#include "hk64s8x.h"');
    expect(mainFile?.includedHeaders?.map((file) => file.path)).toContain('include/hk64s8x.h');
  });

  it('creates expandable source-file nodes for included headers', () => {
    const state = createInitialWorkbenchState();

    expect(state.projectTreeExpanded.root).toBe(true);
    expect(state.projectTreeExpanded.src).toBe(true);
    expect(state.projectTreeExpanded['src/main.c']).toBe(true);
  });

  it('marks build failure and exposes compiler diagnostics', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'build-completed',
      success: false,
      transcript: ["Rebuilding 'Broken'", 'FAILED'],
      artifacts: [],
      sourceMap: [],
      diagnostics: [
        {
          severity: 'error',
          code: 'C_STRUCT_MEMBER_UNKNOWN',
          message: 'Struct LedConfig has no member mode.',
          sourceName: 'src/main.c',
          line: 8
        }
      ]
    });

    expect(state.buildStatus).toBe('FAILED');
    expect(state.activeBottomPanel).toBe('output');
    expect(state.buildDiagnostics).toHaveLength(1);
    expect(state.logLines).toContain('src/main.c(8): error: Struct LedConfig has no member mode.');
  });

  it('loads project files into editor state and selects the first source file', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'editor-files-loaded',
      files: [
        {
          tabId: 'main.c',
          path: 'src/main.c',
          language: 'c',
          value: 'int main(void) { return 0; }\n'
        },
        {
          tabId: 'hk64s8x.h',
          path: 'include/hk64s8x.h',
          language: 'c',
          value: '#define PA 0x10\n'
        }
      ]
    });

    expect(state.activeEditorTab).toBe('main.c');
    expect(state.editorFiles['main.c'].path).toBe('src/main.c');
    expect(state.editorFiles['main.c'].dirty).toBe(false);
  });

  it('marks edited file content dirty and clears dirty after save', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'editor-files-loaded',
      files: [
        {
          tabId: 'main.c',
          path: 'src/main.c',
          language: 'c',
          value: 'old'
        }
      ]
    });

    state = workbenchReducer(state, {
      type: 'editor-content-changed',
      tabId: 'main.c',
      value: 'new'
    });

    expect(state.editorFiles['main.c'].value).toBe('new');
    expect(state.editorFiles['main.c'].dirty).toBe(true);

    state = workbenchReducer(state, { type: 'editor-file-saved', tabId: 'main.c' });

    expect(state.editorFiles['main.c'].dirty).toBe(false);
    expect(state.logLines.at(-1)).toBe('[file] Saved src/main.c');
  });

  it('records Monaco cursor position for the Keil status bar', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'editor-cursor-changed',
      line: 93,
      column: 25
    });

    expect(state.cursorPosition).toEqual({ line: 93, column: 25 });
  });

  it('updates the active target MCU from the Keil target selector', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'target-mcu-selected',
      mcu: 'HK64S8102'
    });

    expect(state.project.target.mcu).toBe('HK64S8102');
    expect(state.logLines.at(-1)).toBe('[project] Target MCU set to HK64S8102');
  });

  it('opens Keil Target Options from the command router', () => {
    const initialState = createInitialWorkbenchState();
    const state = workbenchReducer(initialState, {
      type: 'run-command',
      commandId: 'target-options'
    });

    expect(state.activeSection).toBe(initialState.activeSection);
    expect(state.activeBottomPanel).toBe('output');
    expect(state.activeTargetOptionsTab).toBe('device');
    expect(state.logLines).toEqual(initialState.logLines);
  });

  it('switches Keil Target Options pages without using the output panel host', () => {
    const initialState = createInitialWorkbenchState();
    const state = workbenchReducer(initialState, {
      type: 'select-target-options-tab',
      tabId: 'debug'
    });

    expect(state.activeSection).toBe(initialState.activeSection);
    expect(state.activeBottomPanel).toBe('output');
    expect(state.activeTargetOptionsTab).toBe('debug');
    expect(state.logLines).toEqual(initialState.logLines);
  });

  it('updates project build, debug, flash, and target values from Target Options', () => {
    const initialState = createInitialWorkbenchState();
    const state = workbenchReducer(initialState, {
      type: 'target-options-updated',
      patch: {
        target: { mcu: 'HK64S8102' },
        build: {
          buildPath: 'out',
          outputFormat: 'BIN + HEX',
          generateListFile: false,
          generateSymbolTable: false,
          warningLevel: 'all',
          optimization: 'size',
          outputFiles: {
            bin: true,
            hex: true,
            lst: false,
            map: true,
            lib: true,
            asm: true
          }
        },
        debug: {
          simulator: 'hardware',
          enableBreakpoints: false,
          enableRegisterWatch: true,
          command: 'hk-writer-debug',
          arguments: '--probe COM9'
        },
        flash: {
          comPort: 'COM9',
          baudRate: 57600,
          programOptionAfterMtp: true
        },
        includePaths: ['include', 'drivers']
      }
    });

    expect(state.activeSection).toBe(initialState.activeSection);
    expect(state.activeBottomPanel).toBe('output');
    expect(state.project.target.mcu).toBe('HK64S8102');
    expect(state.project.target.package).toBe('QFN20');
    expect(state.project.target.clockHz).toBe(16000000);
    expect(state.project.target.sfrBytes).toBe(128);
    expect(state.project.target.sramBytes).toBe(512);
    expect(state.project.target.mtpBytes).toBe(2048);
    expect(state.project.build).toMatchObject({
      buildPath: 'out',
      outputFormat: 'BIN + HEX',
      generateListFile: false,
      generateSymbolTable: false,
      warningLevel: 'all',
      optimization: 'size',
      outputFiles: {
        bin: true,
        hex: true,
        lst: false,
        map: true,
        lib: true,
        asm: true
      }
    });
    expect(state.project.debug).toMatchObject({
      simulator: 'hardware',
      enableBreakpoints: false,
      enableRegisterWatch: true,
      command: 'hk-writer-debug',
      arguments: '--probe COM9'
    });
    expect(state.project.flash).toMatchObject({
      comPort: 'COM9',
      baudRate: 57600,
      programOptionAfterMtp: true
    });
    expect(state.project.includePaths).toEqual(['include', 'drivers']);
    expect(state.serialStatus).toBe('COM9 @ 57600');
    expect(state.logLines).toEqual(initialState.logLines);
  });

  it('reveals a selected editor symbol from the Keil symbol selector', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'editor-symbol-selected',
      tabId: 'main.c',
      line: 12
    });

    expect(state.activeEditorTab).toBe('main.c');
    expect(state.pendingEditorReveal).toEqual({ tabId: 'main.c', line: 12 });
  });

  it('closes editor tabs and selects the nearest remaining tab', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'editor-files-loaded',
      files: [
        {
          tabId: 'main.c',
          path: 'src/main.c',
          language: 'c',
          value: 'main'
        },
        {
          tabId: 'mid_chip.c',
          path: 'Application/Mid/mid_chip.c',
          language: 'c',
          value: 'chip'
        },
        {
          tabId: 'mid_chip.h',
          path: 'Application/Mid/mid_chip.h',
          language: 'c',
          value: 'header'
        }
      ]
    });

    state = workbenchReducer(state, { type: 'select-editor-tab', tabId: 'mid_chip.c' });
    state = workbenchReducer(state, { type: 'close-editor-tab', tabId: 'mid_chip.c' });

    expect(Object.keys(state.editorFiles)).toEqual(['main.c', 'mid_chip.h']);
    expect(state.activeEditorTab).toBe('mid_chip.h');
  });

  it('allows closing the last editor tab from the close command', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'close-editor-tab',
      tabId: 'hk64s8x.h'
    });

    state = workbenchReducer(state, {
      type: 'close-editor-tab',
      tabId: 'main.c'
    });

    expect(state.editorFiles).toEqual({});
    expect(state.activeEditorTab).toBe('');
  });

  it('reopens default in-memory project tree files after every editor tab is closed', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'close-editor-tab',
      tabId: 'hk64s8x.h'
    });
    state = workbenchReducer(state, {
      type: 'close-editor-tab',
      tabId: 'main.c'
    });

    const sourceFile = resolveProjectTreeEditorFile(state, {
      tabId: 'main.c',
      path: 'src/main.c',
      type: 'c'
    });
    const headerFile = resolveProjectTreeEditorFile(state, {
      tabId: 'hk64s8x.h',
      path: 'include/hk64s8x.h',
      type: 'header'
    });

    expect(sourceFile?.value).toContain('void main(void)');
    expect(sourceFile?.value).toContain('PA_POE = 0x6C;');
    expect(headerFile?.value).toContain('#define');
  });

  it('opens same-folder included headers after a compile failure keeps source contents in memory', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'project-loaded',
      projectPath: 'C:/demo/Blink.hkproj',
      projectName: 'Blink',
      projectFiles: [
        { path: 'src/main.c', type: 'c', role: 'main' },
        { path: 'src/hk8s8110x.h', type: 'header', role: 'include' }
      ],
      project: {
        ...createDefaultProject('Blink'),
        files: [
          { path: 'src/main.c', type: 'c', role: 'main' },
          { path: 'src/hk8s8110x.h', type: 'header', role: 'include' }
        ],
        includePaths: ['include']
      }
    });
    state = workbenchReducer(state, {
      type: 'editor-files-loaded',
      files: [
        {
          tabId: 'main.c',
          path: 'src/main.c',
          language: 'c',
          value: '#include "hk8s8110x.h"\n\nvoid main(void) { DELAY(); }\n'
        },
        {
          tabId: 'hk8s8110x.h',
          path: 'src/hk8s8110x.h',
          language: 'c',
          value: '#define PA_PIO (*(volatile unsigned char*)0x10)\n'
        }
      ]
    });
    state = workbenchReducer(state, {
      type: 'build-completed',
      success: false,
      transcript: ['FAILED'],
      artifacts: [],
      diagnostics: [
        {
          severity: 'error',
          code: 'C_STATEMENT_UNSUPPORTED',
          message: 'Unsupported C statement DELAY().',
          sourceName: 'src/main.c',
          line: 3
        }
      ],
      sourceMap: []
    });

    const groups = getProjectTreeGroups(state.projectName, state.projectFiles, {
      includePaths: state.project.includePaths,
      folders: state.projectFolders,
      sourceContents: state.projectSourceContents
    });
    const mainFile = groups.flatMap((group) => group.files).find((file) => file.path === 'src/main.c');
    const headerFile = resolveProjectTreeEditorFile(state, mainFile?.includedHeaders?.[0] ?? {
      tabId: '',
      path: '',
      type: 'header'
    });

    expect(mainFile?.includedHeaders?.[0]?.path).toBe('src/hk8s8110x.h');
    expect(headerFile?.value).toContain('PA_PIO');
  });

  it('navigates editor tab history backward and forward like Keil toolbar buttons', () => {
    let state = createInitialWorkbenchState();

    state = workbenchReducer(state, { type: 'select-editor-tab', tabId: 'hk64s8x.h' });
    state = workbenchReducer(state, { type: 'select-editor-tab', tabId: 'main.c' });

    expect(state.editorBackStack).toEqual(['main.c', 'hk64s8x.h']);
    expect(state.editorForwardStack).toEqual([]);

    state = workbenchReducer(state, { type: 'navigate-editor-history', direction: 'back' });

    expect(state.activeEditorTab).toBe('hk64s8x.h');
    expect(state.editorBackStack).toEqual(['main.c']);
    expect(state.editorForwardStack).toEqual(['main.c']);

    state = workbenchReducer(state, { type: 'navigate-editor-history', direction: 'forward' });

    expect(state.activeEditorTab).toBe('main.c');
    expect(state.editorBackStack).toEqual(['main.c', 'hk64s8x.h']);
    expect(state.editorForwardStack).toEqual([]);
  });

  it('keeps flash download logs separate from the build output panel', () => {
    let state = createInitialWorkbenchState();

    state = workbenchReducer(state, { type: 'append-log', line: '[build] Existing output' });
    state = workbenchReducer(state, { type: 'run-command', commandId: 'flash-download' });
    state = workbenchReducer(state, { type: 'clear-active-panel' });

    expect(state.activeBottomPanel).toBe('output');
    expect(state.flashLogLines).toEqual(['[flash] Starting MTP download...']);
    expect(state.logLines).toEqual([]);
  });

  it('clears the build result badge with the build output', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'build-completed',
      success: true,
      transcript: ['SUCCESS'],
      artifacts: [],
      sourceMap: [],
      diagnostics: []
    });

    state = workbenchReducer(state, { type: 'clear-active-panel' });

    expect(state.logLines).toEqual([]);
    expect(state.buildStatus).toBe('Idle');
    expect(state.buildDiagnostics).toEqual([]);
  });

  it('selects the editor tab for a clicked diagnostic', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'build-completed',
      success: false,
      transcript: ['FAILED'],
      artifacts: [],
      sourceMap: [],
      diagnostics: [
        {
          severity: 'error',
          code: 'C_PARSE_ERROR',
          message: 'Expected semicolon.',
          sourceName: 'src/main.c',
          line: 12,
          column: 9
        }
      ]
    });

    state = workbenchReducer(state, { type: 'go-to-diagnostic', diagnosticIndex: 0 });

    expect(state.activeEditorTab).toBe('main.c');
    expect(state.pendingEditorReveal).toEqual({ tabId: 'main.c', line: 12, column: 9 });
  });

  it('stores build source mappings and reveals source lines from mapping rows', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'build-completed',
      success: true,
      transcript: ['SUCCESS'],
      artifacts: [],
      sourceMap: [
        {
          address: 0x0012,
          sourceName: 'src/main.c',
          line: 10,
          text: 'MOV A, #0x01',
          machineBytes: [0x40, 0x01],
          asmSourceName: 'build/main.asm',
          asmLine: 15,
          asmText: 'MOV A,#0x01'
        }
      ],
      diagnostics: []
    });

    expect(state.buildSourceMap).toHaveLength(1);

    state = workbenchReducer(state, { type: 'go-to-source-map-entry', sourceMapIndex: 0 });

    expect(state.activeEditorTab).toBe('main.c');
    expect(state.pendingEditorReveal).toEqual({ tabId: 'main.c', line: 10 });
    expect(state.activeSourceMapIndex).toBe(0);
  });

  it('reveals diagnostics in the correct editor when project files share a basename', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'editor-files-loaded',
      files: [
        {
          tabId: 'src/main.c',
          path: 'src/main.c',
          language: 'c',
          value: 'int main(void) { return 0; }\n'
        },
        {
          tabId: 'drivers/main.c',
          path: 'drivers/main.c',
          language: 'c',
          value: 'void driver_main(void) {}\n'
        }
      ]
    });
    state = workbenchReducer(state, {
      type: 'build-completed',
      success: false,
      transcript: ['FAILED'],
      artifacts: [],
      sourceMap: [],
      diagnostics: [
        {
          severity: 'error',
          code: 'C_IDENTIFIER_UNKNOWN',
          message: 'Unknown identifier missing.',
          sourceName: 'drivers/main.c',
          line: 1
        }
      ]
    });

    state = workbenchReducer(state, { type: 'go-to-diagnostic', diagnosticIndex: 0 });

    expect(state.activeEditorTab).toBe('drivers/main.c');
    expect(state.pendingEditorReveal).toEqual({ tabId: 'drivers/main.c', line: 1, column: 1 });
  });

  it('keeps an unavailable generated ASM mapping selected and reports why it cannot reveal it', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'build-completed',
      success: true,
      transcript: ['SUCCESS'],
      artifacts: [],
      sourceMap: [
        {
          address: 0x0012,
          sourceName: 'build/main.asm',
          line: 15,
          text: 'RET',
          machineBytes: [0xa0, 0x00]
        }
      ],
      diagnostics: []
    });

    state = workbenchReducer(state, { type: 'go-to-source-map-entry', sourceMapIndex: 0 });

    expect(state.activeSourceMapIndex).toBe(0);
    expect(state.logLines.at(-1)).toBe('[mapping] build/main.asm:15 is not open in the editor.');
  });

  it('routes service commands to pending panels before IPC results arrive', () => {
    let state = createInitialWorkbenchState();

    state = workbenchReducer(state, { type: 'run-command', commandId: 'flash-download' });
    expect(state.activeSection).toBe('flash');
    expect(state.activeBottomPanel).toBe('output');
    expect(state.serialStatus).toBe('Programming MTP...');
    expect(state.flashLogLines.at(-1)).toBe('[flash] Starting MTP download...');

    state = workbenchReducer(state, { type: 'run-command', commandId: 'start-debug' });
    expect(state.activeSection).toBe('debug');
    expect(state.activeBottomPanel).toBe('variables');
    expect(state.dockWindows.registers.open).toBe(false);
    expect(state.debugStatus).toBe('Entering hardware debug...');
    expect(state.debugLogLines.at(-1)).toBe('[debug] Entering hardware debug mode...');
    expect(state.debugSessionActive).toBe(false);
  });

  it('routes unsupported tool commands to honest panel messages and starts the native Kun AI window', () => {
    let state = createInitialWorkbenchState();

    state = workbenchReducer(state, { type: 'run-command', commandId: 'validate-data' });
    expect(state.activeBottomPanel).toBe('test');
    expect(state.testLogLines.at(-1)).toBe('[data] Device data validation service is not connected yet.');

    state = workbenchReducer(state, { type: 'run-command', commandId: 'open-ai' });
    expect(state.activeSection).toBe('explorer');
    expect(state.activeBottomPanel).toBe('test');
    // Output dock stays in its previous open/closed state; open-ai does not force-close it.
    expect(state.dockWindows.output.open).toBe(true);
    expect(state.kunWorkspace.open).toBe(false);
    expect(state.kunStatus).toBe('Opening native Kun AI window');
    expect(state.logLines.at(-1)).toBe('[ai] Opening native Kun AI programming window...');

    state = workbenchReducer(state, {
      type: 'kun-ai-window-open-completed',
      success: true,
      status: 'Kun AI ready',
      message: 'Kun AI programming window opened.'
    });
    expect(state.kunStatus).toBe('Kun AI ready');
    expect(state.logLines.at(-1)).toBe('[ai] Kun AI programming window opened.');
  });

  it('tracks Kun AI full-screen workspace mode and local service automation', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'kun-workspace-mode-changed',
      mode: 'modify-project'
    });

    state = workbenchReducer(state, { type: 'kun-workspace-mode-changed', mode: 'new-project' });
    state = workbenchReducer(state, {
      type: 'kun-workspace-automation-updated',
      patch: {
        autoOpenProject: true,
        autoBuild: true,
        autoFlash: true
      }
    });
    state = workbenchReducer(state, {
      type: 'kun-workspace-prompt-changed',
      prompt: 'Generate a timer blink project.'
    });

    expect(state.kunWorkspace).toMatchObject({
      open: false,
      mode: 'new-project',
      prompt: 'Generate a timer blink project.',
      autoOpenProject: true,
      autoBuild: true,
      autoFlash: true,
      serviceStatus: 'Local service pending'
    });
    expect(state.kunWorkspace.tasks.map((task) => task.label)).toEqual([
      'Generate or modify project',
      'Open project in IDE',
      'Auto build',
      'Auto flash'
    ]);

    state = workbenchReducer(state, { type: 'kun-workspace-closed' });
    expect(state.kunWorkspace.open).toBe(false);
    expect(state.activeSection).toBe('explorer');
  });

  it('records Kun AI local service launch details in the workspace', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), { type: 'run-command', commandId: 'open-ai' });

    state = workbenchReducer(state, {
      type: 'kun-workspace-service-linked',
      launch: {
        baseUrl: 'http://127.0.0.1:18899',
        entry: 'D:/Project/HK_C_Compiler2/Kun-0.2.23/kun/dist/cli/serve-entry.js'
      }
    });

    expect(state.kunWorkspace.serviceStatus).toBe('Local service linked: http://127.0.0.1:18899');
    expect(state.kunWorkspace.serviceBaseUrl).toBe('http://127.0.0.1:18899');
    expect(state.kunWorkspace.serviceEntry).toContain('Kun-0.2.23/kun/dist/cli/serve-entry.js');
    expect(state.logLines.at(-1)).toBe('[ai] Kun local service linked at http://127.0.0.1:18899.');
  });

  it('tracks Kun AI local service start results in the workspace', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), { type: 'run-command', commandId: 'open-ai' });

    state = workbenchReducer(state, { type: 'kun-workspace-service-started' });
    expect(state.kunWorkspace.serviceStatus).toBe('Starting local service...');
    expect(state.kunWorkspace.tasks[0].status).toBe('running');

    state = workbenchReducer(state, {
      type: 'kun-workspace-service-start-completed',
      result: {
        status: 'running',
        baseUrl: 'http://127.0.0.1:18899',
        pid: 1234,
        message: 'Kun local service is running.'
      }
    });

    expect(state.kunWorkspace.serviceStatus).toBe('Kun local service is running.');
    expect(state.kunWorkspace.serviceBaseUrl).toBe('http://127.0.0.1:18899');
    expect(state.kunWorkspace.tasks[0].status).toBe('done');
    expect(state.logLines.at(-1)).toBe('[ai] Kun local service is running.');
  });

  it('records Kun AI workflow submission and advances enabled automation tasks', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), { type: 'run-command', commandId: 'open-ai' });

    state = workbenchReducer(state, {
      type: 'kun-workspace-automation-updated',
      patch: {
        autoOpenProject: true,
        autoBuild: true,
        autoFlash: false
      }
    });
    state = workbenchReducer(state, {
      type: 'kun-workspace-workflow-started'
    });
    expect(state.kunWorkspace.tasks[0].status).toBe('running');

    state = workbenchReducer(state, {
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: true,
        code: 'KUN_WORKFLOW_COMPLETED',
        message: 'Kun workflow completed in thread thread-1.',
        projectPath: 'D:/Project/Demo/Demo.hkproj',
        threadId: 'thread-1',
        turnId: 'turn-1',
        changedFiles: [],
        logLines: ['[ai] Kun workflow turn turn-1 completed.']
      }
    });

    expect(state.kunStatus).toBe('KUN_WORKFLOW_COMPLETED');
    expect(state.kunWorkspace.serviceStatus).toBe('Kun workflow completed in thread thread-1.');
    expect(state.kunWorkspace.tasks.map((task) => task.status)).toEqual([
      'done',
      'done',
      'running',
      'blocked'
    ]);
    expect(state.logLines.at(-1)).toBe('[ai] Kun workflow turn turn-1 completed.');
  });

  it('keeps Kun AI workflow changed files for diff review', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), { type: 'run-command', commandId: 'open-ai' });

    state = workbenchReducer(state, {
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: true,
        code: 'KUN_WORKFLOW_COMPLETED',
        message: 'Kun workflow completed in thread thread-1.',
        projectPath: 'D:/Project/Demo/Demo.hkproj',
        threadId: 'thread-1',
        turnId: 'turn-1',
        changedFiles: [
          {
            path: 'src/main.c',
            toolName: 'edit',
            diff: '--- a/src/main.c\n+++ b/src/main.c\n@@\n-old\n+new\n'
          },
          {
            path: 'include/hk64s8x.h',
            toolName: 'write'
          }
        ],
        reviewDiff: '--- a/src/main.c\n+++ b/src/main.c\n@@\n-old\n+new\n',
        logLines: [
          '[ai] Kun workflow turn turn-1 completed.',
          '[ai] Kun changed 2 file(s): src/main.c, include/hk64s8x.h'
        ]
      }
    });

    expect(state.kunWorkspace.lastResult?.changedFiles.map((file) => file.path)).toEqual([
      'src/main.c',
      'include/hk64s8x.h'
    ]);
    expect(state.kunWorkspace.lastResult?.reviewDiff).toContain('--- a/src/main.c');
    expect(state.logLines).toContain('[ai] Kun changed 2 file(s): src/main.c, include/hk64s8x.h');
  });

  it('records Kun AI workflow failures without advancing automation tasks', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), { type: 'run-command', commandId: 'open-ai' });

    state = workbenchReducer(state, {
      type: 'kun-workspace-workflow-started'
    });
    state = workbenchReducer(state, {
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: false,
        code: 'KUN_WORKFLOW_PROMPT_EMPTY',
        message: 'Kun workflow prompt is empty.',
        projectPath: 'D:/Project/Demo/Demo.hkproj',
        logLines: ['[ai] Kun workflow prompt is empty.']
      }
    });

    expect(state.kunStatus).toBe('KUN_WORKFLOW_PROMPT_EMPTY');
    expect(state.kunWorkspace.tasks[0].status).toBe('blocked');
    expect(state.kunWorkspace.tasks[1].status).toBe('pending');
    expect(state.kunWorkspace.serviceStatus).toBe('Kun workflow prompt is empty.');
  });

  it('records Kun AI workflow approval requests for review', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), { type: 'run-command', commandId: 'open-ai' });

    state = workbenchReducer(state, {
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: false,
        code: 'KUN_WORKFLOW_APPROVAL_REQUIRED',
        message: 'Kun workflow requires approval for write_file: Write src/main.c',
        projectPath: 'D:/Project/Demo/Demo.hkproj',
        threadId: 'thread-1',
        turnId: 'turn-1',
        approval: {
          approvalId: 'approval-1',
          toolName: 'write_file',
          summary: 'Write src/main.c'
        },
        logLines: ['[ai] Kun workflow requires approval for write_file: Write src/main.c']
      }
    });

    expect(state.kunStatus).toBe('KUN_WORKFLOW_APPROVAL_REQUIRED');
    expect(state.kunWorkspace.serviceStatus).toBe('Kun workflow requires approval for write_file: Write src/main.c');
    expect(state.kunWorkspace.approval).toMatchObject({
      approvalId: 'approval-1',
      toolName: 'write_file',
      summary: 'Write src/main.c',
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      threadId: 'thread-1',
      turnId: 'turn-1'
    });
    expect(state.kunWorkspace.tasks[0].status).toBe('blocked');
  });

  it('keeps Kun AI approval changed files for pre-approval review', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), { type: 'run-command', commandId: 'open-ai' });

    state = workbenchReducer(state, {
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: false,
        code: 'KUN_WORKFLOW_APPROVAL_REQUIRED',
        message: 'Kun workflow requires approval for edit: Run edit(path="src/main.c")',
        projectPath: 'D:/Project/Demo/Demo.hkproj',
        threadId: 'thread-1',
        turnId: 'turn-1',
        approval: {
          approvalId: 'approval-1',
          toolName: 'edit',
          summary: 'Run edit(path="src/main.c")',
          changedFiles: [
            {
              path: 'src/main.c',
              toolName: 'edit',
              diff: '--- a/src/main.c\n+++ b/src/main.c\n@@\n-old\n+new\n'
            }
          ],
          reviewDiff: '--- a/src/main.c\n+++ b/src/main.c\n@@\n-old\n+new\n'
        },
        logLines: ['[ai] Kun workflow requires approval for edit: Run edit(path="src/main.c")']
      }
    });

    expect(state.kunWorkspace.approval?.changedFiles?.map((file) => file.path)).toEqual(['src/main.c']);
    expect(state.kunWorkspace.approval?.reviewDiff).toContain('--- a/src/main.c');
  });

  it('records Kun AI workflow automation build and flash completion', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), { type: 'run-command', commandId: 'open-ai' });
    state = workbenchReducer(state, {
      type: 'kun-workspace-automation-updated',
      patch: {
        autoOpenProject: true,
        autoBuild: true,
        autoFlash: true
      }
    });
    state = workbenchReducer(state, {
      type: 'kun-workspace-workflow-completed',
      result: {
        ok: true,
        code: 'KUN_WORKFLOW_COMPLETED',
        message: 'Kun workflow completed in thread thread-1.',
        projectPath: 'D:/Project/Demo/Demo.hkproj',
        threadId: 'thread-1',
        turnId: 'turn-1',
        changedFiles: [],
        logLines: ['[ai] Kun workflow turn turn-1 completed.']
      }
    });

    state = workbenchReducer(state, {
      type: 'kun-workspace-automation-task-completed',
      taskId: 'build',
      success: true,
      message: 'Auto build completed.'
    });
    expect(state.kunWorkspace.tasks.map((task) => task.status)).toEqual([
      'done',
      'done',
      'done',
      'running'
    ]);

    state = workbenchReducer(state, {
      type: 'kun-workspace-automation-task-completed',
      taskId: 'flash',
      success: false,
      message: 'Auto flash failed.'
    });
    expect(state.kunWorkspace.tasks.map((task) => task.status)).toEqual([
      'done',
      'done',
      'done',
      'blocked'
    ]);
    expect(state.logLines.at(-1)).toBe('[ai] Auto flash failed.');
  });

  it('records Kun AI preview IPC results for review', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'kun-preview-completed',
      result: {
        ok: false,
        code: 'KUN_PROVIDER_UNAVAILABLE',
        message: 'Kun AI provider is not configured.',
        attempts: [],
        logLines: ['[ai] Kun AI provider is not configured.']
      }
    });

    expect(state.activeSection).toBe('ai');
    expect(state.activeBottomPanel).toBe('ai');
    expect(state.kunStatus).toBe('KUN_PROVIDER_UNAVAILABLE');
    expect(state.kunPreview).toMatchObject({
      code: 'KUN_PROVIDER_UNAVAILABLE',
      message: 'Kun AI provider is not configured.'
    });
    expect(state.logLines.at(-1)).toBe('[ai] Kun AI provider is not configured.');
  });

  it('records Kun AI apply results and clears the accepted preview', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'kun-preview-completed',
      result: {
        ok: true,
        code: 'KUN_PREVIEW_READY',
        message: 'Kun AI preview is ready for review.',
        targetFile: 'src/main.c',
        language: 'c',
        content: 'int main(void) { return 0; }\n',
        diff: 'preview diff',
        attempts: [],
        logLines: ['[ai] Kun AI preview generated for src/main.c.']
      }
    });

    state = workbenchReducer(state, {
      type: 'kun-apply-completed',
      result: {
        ok: true,
        code: 'KUN_APPLY_COMPLETED',
        message: 'Kun AI preview applied to src/main.c.',
        targetFile: 'src/main.c',
        diff: 'preview diff',
        logLines: ['[ai] Applied Kun AI preview to src/main.c.']
      }
    });

    expect(state.activeSection).toBe('ai');
    expect(state.activeBottomPanel).toBe('ai');
    expect(state.kunStatus).toBe('KUN_APPLY_COMPLETED');
    expect(state.kunPreview).toBeNull();
    expect(state.logLines.at(-1)).toBe('[ai] Applied Kun AI preview to src/main.c.');
    expect(state.editorFiles['main.c'].value).toBe('int main(void) { return 0; }\n');
    expect(state.editorFiles['main.c'].dirty).toBe(false);
  });

  it('rejects a Kun AI preview without mutating editor files', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'kun-preview-completed',
      result: {
        ok: true,
        code: 'KUN_PREVIEW_READY',
        message: 'Kun AI preview is ready for review.',
        targetFile: 'src/main.c',
        language: 'c',
        content: 'int main(void) { return 0; }\n',
        diff: 'preview diff',
        attempts: [],
        logLines: ['[ai] Kun AI preview generated for src/main.c.']
      }
    });

    state = workbenchReducer(state, { type: 'kun-preview-rejected' });

    expect(state.kunStatus).toBe('Preview rejected');
    expect(state.kunPreview).toBeNull();
    expect(state.editorFiles['main.c'].value).toContain('PA_PIO = 0x64;');
    expect(state.logLines.at(-1)).toBe('[ai] Kun AI preview rejected.');
  });

  it('records real flash service results without replacing the build output panel', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-completed',
      success: false,
      message: 'Serial flash transport is not configured yet.',
      logLines: ['TX AA03010000', 'RX error TIMEOUT']
    });

    expect(state.activeSection).toBe('flash');
    expect(state.activeBottomPanel).toBe('output');
    expect(state.serialStatus).toBe('Flash failed');
    expect(state.flashLogLines).toEqual([
      '[flash] Serial flash transport is not configured yet.',
      'TX AA03010000',
      'RX error TIMEOUT'
    ]);
  });

  it('stores Connection Test device info and clears it when the COM port changes', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-completed',
      success: true,
      message: 'Connected. Chip: HK64S810x  Ver: 1.0',
      logLines: ['TX CMD_GET_DEVICE_INFO'],
      deviceInfo: {
        chipLabel: 'HK64S810x',
        firmwareVersion: '1.0',
        rawHex: '64 81 01'
      }
    });

    expect(state.flashDeviceInfo).toEqual({
      chipLabel: 'HK64S810x',
      firmwareVersion: '1.0',
      rawHex: '64 81 01'
    });

    state = workbenchReducer(state, { type: 'flash-port-selected', portPath: 'COM9' });
    expect(state.flashDeviceInfo).toBeNull();
  });

  it('appends live flash log lines without replacing the buffer', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-completed',
      success: true,
      message: 'ok',
      logLines: ['TX line']
    });
    state = workbenchReducer(state, {
      type: 'flash-log-appended',
      lines: ['RX line']
    });

    expect(state.flashLogLines).toEqual(['[flash] ok', 'TX line', 'RX line']);
  });

  it('filters Writer Output log lines by TX, RX, and status groups', () => {
    const lines = [
      '[flash] Starting MTP download...',
      'TX CMD_GET_DEVICE_INFO',
      '[flash] RX 64 81 01',
      '[option] OPT_LVR = 0x85'
    ];

    expect(getFlashLogLineKind(lines[0])).toBe('status');
    expect(getFlashLogLineKind(lines[1])).toBe('tx');
    expect(getFlashLogLineKind(lines[2])).toBe('rx');
    expect(filterFlashLogLines(lines, 'all')).toEqual(lines);
    expect(filterFlashLogLines(lines, 'tx')).toEqual(['TX CMD_GET_DEVICE_INFO']);
    expect(filterFlashLogLines(lines, 'rx')).toEqual(['[flash] RX 64 81 01']);
    expect(filterFlashLogLines(lines, 'status')).toEqual([
      '[flash] Starting MTP download...',
      '[option] OPT_LVR = 0x85'
    ]);
  });

  it('stores the selected Writer Output log filter without dropping log lines', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-log-appended',
      lines: ['TX A5', 'RX 5A']
    });

    state = workbenchReducer(state, { type: 'flash-log-filter-changed', filter: 'rx' });

    expect(state.flashLogFilter).toBe('rx');
    expect(state.flashLogLines).toEqual(['TX A5', 'RX 5A']);
  });

  it('derives flash progress percent from MTP progress log lines', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-completed',
      success: true,
      message: 'MTP download completed.',
      logLines: [
        'MTP program start bytes=300',
        'progress 256/300 (85%)',
        'progress 300/300 (100%)',
        'MTP verify OK',
        'Summary bytes=300 elapsed=120ms throughput=2500.00B/s',
        'Result=OK elapsed=120ms'
      ]
    });

    expect(state.flashProgress).toEqual({
      written: 300,
      total: 300,
      percent: 100,
      phase: 'completed',
      elapsedMs: 120,
      throughputBytesPerSecond: 2500,
      statusKey: 'completed',
      dialogOpen: true
    });
  });

  it('keeps failed flash progress closeable even when the last progress line reached 100%', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-completed',
      success: false,
      message: 'Flash failed: target-reset.',
      logLines: [
        'MTP program start bytes=26',
        'progress 26/26 (100%)',
        'MTP verify OK',
        'Result=FAIL elapsed=1200ms failedAt=target-reset'
      ]
    });

    expect(state.flashProgress).toEqual({
      written: 26,
      total: 26,
      percent: 100,
      phase: 'failed',
      elapsedMs: 1200,
      statusKey: 'failed',
      dialogOpen: true
    });

    state = workbenchReducer(state, { type: 'flash-progress-dismissed' });
    expect(state.flashProgress?.dialogOpen).toBe(false);
  });

  it('keeps a cancelled flash operation distinct from success and failure', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-completed',
      success: false,
      cancelled: true,
      message: '\u5df2\u53d6\u6d88\u70e7\u5f55\u3002',
      logLines: ['Result=CANCELLED']
    });

    expect(state.serialStatus).toBe('Flash cancelled');
    expect(state.flashProgress).toMatchObject({
      phase: 'cancelled',
      statusKey: 'cancelled',
      dialogOpen: true
    });
  });

  it('records connection test results without opening the flash progress dialog', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-connection-tested',
      ok: false,
      message: 'Connection test failed on COM6: Port is not open',
      logLines: ['Result=FAIL']
    });

    expect(state.flashProgress).toBeNull();
    expect(state.flashConnectionTest).toEqual({
      ok: false,
      message: 'Connection test failed on COM6: Port is not open',
      testing: false
    });
    expect(state.serialStatus).toBe('Connection failed');
    expect(state.flashLogLines[0]).toBe('[flash] Connection test failed on COM6: Port is not open');
  });

  it('shows the real auto-selected port after a successful connection test', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-connection-tested',
      ok: true,
      message: 'Connected on COM6. Chip: HK64S8x Writer  Ver: 1.0',
      portPath: 'COM6',
      logLines: ['Result=OK'],
      deviceInfo: {
        chipLabel: 'HK64S8x Writer',
        firmwareVersion: '1.0',
        rawHex: '01 00 01 00 01 00 01 2C 01 03 00 00'
      }
    });

    expect(state.serialStatus).toBe('Connected: COM6');
    expect(state.flashConnectionTest).toEqual({
      ok: true,
      message: 'Connected on COM6. Chip: HK64S8x Writer  Ver: 1.0',
      portPath: 'COM6',
      testing: false
    });
    expect(state.project.flash.comPort).toBe('COM6');
    expect(state.flashPorts.map((port) => port.path)).toContain('COM6');
    expect(state.flashPortsReady).toBe(true);
  });

  it('updates live flash progress for the modal dialog', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-started',
      message: 'Starting...'
    });
    expect(state.flashProgress?.dialogOpen).toBe(true);

    state = workbenchReducer(state, {
      type: 'flash-progress',
      written: 128,
      total: 256,
      percent: 50,
      statusKey: 'programming'
    });
    expect(state.flashProgress).toEqual({
      written: 128,
      total: 256,
      percent: 50,
      phase: 'programming',
      statusKey: 'programming',
      dialogOpen: true
    });

    state = workbenchReducer(state, { type: 'flash-progress-dismissed' });
    expect(state.flashProgress?.dialogOpen).toBe(false);
  });

  it('records enumerated flash ports and selected COM port', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-ports-loaded',
      ports: [
        { path: 'COM3', manufacturer: 'WCH', serialNumber: 'A1' },
        { path: 'COM7', manufacturer: 'HK Writer', serialNumber: 'B2' }
      ]
    });

    expect(state.flashPorts.map((port) => port.path)).toEqual(['COM3', 'COM7']);
    expect(state.flashPortsReady).toBe(true);
    expect(state.project.flash.comPort).toBe('COM3');
    expect(state.serialStatus).toBe('COM3 @ 115200');
    expect(state.flashLogLines).toEqual(
      expect.arrayContaining([
        '[flash] 2 serial port(s) found: COM3, COM7',
        '[flash] Auto-selected COM3.'
      ])
    );

    state = workbenchReducer(state, { type: 'flash-port-selected', portPath: 'COM7' });

    expect(state.project?.flash.comPort).toBe('COM7');
    expect(state.serialStatus).toBe('COM7 @ 115200');
    expect(state.flashLogLines.at(-1)).toBe('[flash] Selected COM7 @ 115200');
  });

  it('polls flash ports with incremental attach/remove logs and marks missing selection', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-ports-loaded',
      source: 'poll',
      ports: [
        { path: 'COM3', manufacturer: '', serialNumber: '' },
        { path: 'COM7', manufacturer: '', serialNumber: '' }
      ]
    });

    expect(state.activeBottomPanel).not.toBe('flash');
    expect(state.project.flash.comPort).toBe('COM3');
    expect(state.flashLogLines).toEqual(
      expect.arrayContaining([
        '[flash] Port(s) attached: COM3, COM7',
        '[flash] Auto-selected COM3.'
      ])
    );

    state = workbenchReducer(state, { type: 'flash-port-selected', portPath: 'COM7' });
    state = workbenchReducer(state, {
      type: 'flash-ports-loaded',
      source: 'poll',
      ports: [{ path: 'COM3', manufacturer: '', serialNumber: '' }]
    });

    expect(state.serialStatus).toBe('COM7 disconnected');
    expect(state.project.flash.comPort).toBe('COM7');
    expect(state.flashLogLines).toEqual(
      expect.arrayContaining([
        '[flash] Port(s) removed: COM7',
        '[flash] Selected COM7 is no longer available.'
      ])
    );
    expect(state.flashLogLines.filter((line) => line === '[flash] Auto-selected COM3.')).toHaveLength(1);

    state = workbenchReducer(state, {
      type: 'flash-ports-loaded',
      source: 'poll',
      ports: [{ path: 'COM3', manufacturer: '', serialNumber: '' }]
    });
    expect(state.flashLogLines.filter((line) => line.includes('Port(s) removed'))).toHaveLength(1);
  });

  it('records flash configuration persistence results in the flash panel', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'flash-config-saved',
      projectPath: 'C:/demo/Blink.hkproj'
    });

    expect(state.flashLogLines.at(-1)).toBe('[flash] Saved flash settings to C:/demo/Blink.hkproj');

    state = workbenchReducer(state, {
      type: 'flash-config-save-failed',
      code: 'PROJECT_OPERATION_FAILED',
      message: 'disk is read-only'
    });

    expect(state.flashLogLines.at(-1)).toBe('[flash] PROJECT_OPERATION_FAILED: disk is read-only');
  });

  it('stores OPTION register byte values edited from the dynamic UI', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'option-value-set',
      registerName: 'OPT_LVR',
      value: 0x85
    });

    expect(state.activeBottomPanel).toBe('option');
    expect(state.optionDirty).toBe(true);
    expect(state.optionValues.OPT_LVR).toBe(0x85);
    expect(state.flashLogLines.at(-1)).toBe('[option] OPT_LVR = 0x85');
  });

  it('loads OPTION bytes read from the target and keeps protocol logs', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'option-values-loaded',
      values: {
        OPT_LVR: 0x12,
        OPT_OSC16M: 0x34
      },
      message: 'OPTION read completed from 0x00.',
      logLines: ['TX AA41040000000B00', 'RX AAA10300001234']
    });

    expect(state.activeSection).toBe('flash');
    expect(state.activeBottomPanel).toBe('option');
    expect(state.optionDirty).toBe(false);
    expect(state.optionBaseline).toMatchObject({
      OPT_LVR: 0x12,
      OPT_OSC16M: 0x34
    });
    expect(state.optionValues).toMatchObject({
      OPT_LVR: 0x12,
      OPT_OSC16M: 0x34
    });
    expect(state.flashLogLines).toEqual([
      '[option] OPTION read completed from 0x00.',
      'TX AA41040000000B00',
      'RX AAA10300001234'
    ]);
  });

  it('clears OPTION dirty state after a verified write', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'option-value-set',
      registerName: 'OPT_LVR',
      value: 0x04
    });
    expect(state.optionDirty).toBe(true);

    state = workbenchReducer(state, {
      type: 'option-write-completed',
      success: true,
      message: 'OPTION write verified.',
      logLines: ['OPTION verify OK'],
      baselineValues: { OPT_LVR: 0x04 }
    });

    expect(state.activeBottomPanel).toBe('option');
    expect(state.optionDirty).toBe(false);
    expect(state.optionBaseline).toEqual({ OPT_LVR: 0x04 });
  });

  it('records OPTION write results and protocol logs', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'option-write-completed',
      success: true,
      message: 'OPTION write completed from 0x00.',
      logLines: ['TX AA400D0000', 'RX AAC0010000']
    });

    expect(state.activeSection).toBe('flash');
    expect(state.activeBottomPanel).toBe('option');
    expect(state.serialStatus).toBe('OPTION written');
    expect(state.optionDirty).toBe(false);
    expect(state.flashLogLines).toEqual([
      '[option] OPTION write completed from 0x00.',
      'TX AA400D0000',
      'RX AAC0010000'
    ]);
  });

  it('keeps OPTION verify mismatch details for register and bit highlighting', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'option-write-completed',
      success: false,
      message: 'OPTION verify mismatch OPT_LVR at 0x02 expected=0x20 actual=0x00 bits=bit5/LVR_EN.',
      logLines: ['OPTION verify mismatch OPT_LVR at 0x02 expected=0x20 actual=0x00 bits=bit5/LVR_EN'],
      verifyMismatch: {
        address: 2,
        registerName: 'OPT_LVR',
        expected: 0x20,
        actual: 0x00,
        changedBits: ['bit5/LVR_EN']
      }
    });

    expect(state.activeBottomPanel).toBe('option');
    expect(state.serialStatus).toBe('OPTION failed');
    expect(state.optionVerifyMismatch).toEqual({
      address: 2,
      registerName: 'OPT_LVR',
      expected: 0x20,
      actual: 0x00,
      changedBits: ['bit5/LVR_EN']
    });
    expect(state.optionDirty).toBe(false);
  });

  it('clears OPTION verify mismatch after a new edit or readback', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'option-write-completed',
      success: false,
      message: 'OPTION verify mismatch.',
      logLines: [],
      verifyMismatch: {
        address: 2,
        registerName: 'OPT_LVR',
        expected: 0x20,
        actual: 0x00,
        changedBits: ['bit5/LVR_EN']
      }
    });

    state = workbenchReducer(state, { type: 'option-value-set', registerName: 'OPT_LVR', value: 0x20 });
    expect(state.optionVerifyMismatch).toBeNull();

    state = workbenchReducer(state, {
      type: 'option-write-completed',
      success: false,
      message: 'OPTION verify mismatch.',
      logLines: [],
      verifyMismatch: {
        address: 2,
        registerName: 'OPT_LVR',
        expected: 0x20,
        actual: 0x00,
        changedBits: ['bit5/LVR_EN']
      }
    });
    state = workbenchReducer(state, {
      type: 'option-values-loaded',
      values: { OPT_LVR: 0x20 },
      message: 'OPTION read completed.',
      logLines: []
    });
    expect(state.optionVerifyMismatch).toBeNull();
  });

  it('keeps only one hardware breakpoint for hardware debug mode', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'hardware-breakpoint-set',
      address: 0x0120
    });

    state = workbenchReducer(state, {
      type: 'hardware-breakpoint-set',
      address: 0x0234
    });

    expect(state.hardwareBreakpoints).toEqual([0x0234]);
    expect(state.debugBreakpointAddressInput).toBe('0x0234');
    expect(state.debugLogLines.at(-1)).toBe('[debug] Hardware breakpoint #0 set at 0x0234');
  });

  it('keeps source breakpoint enabled, disabled, and current-hit states for the list', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'source-breakpoint-set',
      simulator: 'software',
      breakpoint: {
        sourceName: 'src/main.c',
        line: 12,
        mappedLine: 12,
        address: 0x0100,
        exact: true
      }
    });

    expect(state.sourceBreakpoints).toEqual([
      {
        sourceName: 'src/main.c',
        line: 12,
        mappedLine: 12,
        address: 0x0100,
        exact: true,
        enabled: true,
        hit: false
      }
    ]);

    state = workbenchReducer(state, { type: 'source-breakpoint-disabled', address: 0x0100 });
    expect(state.sourceBreakpoints[0]).toMatchObject({ enabled: false, hit: false });

    state = workbenchReducer(state, { type: 'source-breakpoint-enabled', address: 0x0100 });
    expect(state.sourceBreakpoints[0]).toMatchObject({ enabled: true, hit: false });

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_BREAKPOINT_STOPPED',
      status: 'Breakpoint stopped',
      message: 'Software breakpoint stopped at 0x0100.',
      address: 0x0100,
      logLines: []
    });
    expect(state.sourceBreakpoints[0]).toMatchObject({ enabled: true, hit: true });

    state = workbenchReducer(state, { type: 'hardware-run-started' });
    expect(state.sourceBreakpoints[0]).toMatchObject({ enabled: true, hit: false });
  });

  it('syncs software multi-breakpoints and hardware single-breakpoint lists from debug results', () => {
    let state = createInitialWorkbenchState();
    expect(state.project.debug.simulator).toBe('software');

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_BREAKPOINT_SET',
      status: 'Stopped',
      message: 'Software breakpoint #0 set at 0x0100.',
      address: 0x0100,
      breakpoints: [0x0100],
      logLines: []
    });
    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_BREAKPOINT_SET',
      status: 'Stopped',
      message: 'Software breakpoint #1 set at 0x0200.',
      address: 0x0200,
      breakpoints: [0x0100, 0x0200],
      logLines: []
    });
    expect(state.hardwareBreakpoints).toEqual([0x0100, 0x0200]);

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_BREAKPOINT_CLEARED',
      status: 'Stopped',
      message: 'Software breakpoint #0 cleared at 0x0100.',
      address: 0x0100,
      breakpoints: [0x0200],
      logLines: []
    });
    expect(state.hardwareBreakpoints).toEqual([0x0200]);

    state = workbenchReducer(state, {
      type: 'target-options-updated',
      patch: { debug: { simulator: 'hardware' } }
    });
    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_BREAKPOINT_SET',
      status: 'Stopped',
      message: 'Hardware breakpoint #0 set at 0x0300 (replaced 0x0200).',
      address: 0x0300,
      breakpoints: [0x0300],
      logLines: []
    });
    expect(state.hardwareBreakpoints).toEqual([0x0300]);
  });

  it('tracks the editable hardware breakpoint address input', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'debug-breakpoint-input-changed',
      value: '0x1234'
    });

    expect(state.activeSection).toBe('debug');
    expect(state.activeBottomPanel).toBe('output');
    expect(state.debugBreakpointAddressInput).toBe('0x1234');
  });

  it('handles 0x89 breakpoint stop reports and falls back to the single hardware breakpoint address', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'hardware-breakpoint-set',
      address: 0x0120
    });
    state = workbenchReducer(state, { type: 'hardware-run-started' });
    state = workbenchReducer(state, {
      type: 'hardware-breakpoint-stopped',
      address: null
    });

    expect(state.debugStatus).toBe('Breakpoint stopped');
    expect(state.debugCursorAddress).toBe(0x0120);
    expect(state.debugLogLines.at(-1)).toBe('[debug] 0x89 breakpoint stop at 0x0120');

    state = workbenchReducer(state, {
      type: 'hardware-breakpoint-stopped',
      address: 0x0345
    });
    expect(state.debugCursorAddress).toBe(0x0345);
  });

  it('reveals the source map row that matches a 0x89 breakpoint stop address', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'build-completed',
      success: true,
      transcript: ['SUCCESS'],
      artifacts: [],
      diagnostics: [],
      sourceMap: [
        {
          address: 0x0120,
          sourceName: 'src/main.c',
          line: 14,
          text: 'MOV A, #0x01',
          machineBytes: [0x40, 0x01],
          asmSourceName: 'build/main.asm',
          asmLine: 21
        },
        {
          address: 0x0121,
          sourceName: 'src/startup.asm',
          line: 3,
          text: 'RET',
          machineBytes: [0xa0, 0x00]
        }
      ]
    });

    state = workbenchReducer(state, {
      type: 'hardware-breakpoint-stopped',
      address: 0x0120
    });

    expect(state.debugCursorAddress).toBe(0x0120);
    expect(state.activeEditorTab).toBe('main.c');
    expect(state.pendingEditorReveal).toEqual({ tabId: 'main.c', line: 14 });
    expect(state.activeSourceMapIndex).toBe(0);
  });

  it('moves the program counter to the entered debug address when the debug state provides PC', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'build-completed',
      success: true,
      transcript: ['SUCCESS'],
      artifacts: [],
      diagnostics: [],
      sourceMap: [
        {
          address: 0x1000,
          sourceName: 'src/main.c',
          line: 10,
          text: 'init();',
          machineBytes: [0x00, 0x00]
        }
      ]
    });

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_ENTERED',
      status: 'Stopped',
      message: 'Hardware debug mode entered.',
      address: 0x1000,
      sfr: [0x00],
      sram: [0x80],
      logLines: []
    });

    expect(state.debugCursorAddress).toBe(0x1000);
    expect(state.debugSessionActive).toBe(true);
    expect(state.hardwareBreakpoints).toEqual([]);
    expect(state.activeEditorTab).toBe('main.c');
    expect(state.pendingEditorReveal).toEqual({ tabId: 'main.c', line: 10 });
    expect(state.activeSourceMapIndex).toBe(0);
  });

  it('keeps debug session active while stopped and clears it only on debug exit', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_ENTERED',
      status: 'Stopped',
      message: 'Hardware debug mode entered.',
      address: 0x0000,
      logLines: []
    });

    expect(state.debugStatus).toBe('Stopped');
    expect(state.debugSessionActive).toBe(true);

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_RUNNING',
      status: 'Running',
      message: 'Hardware run started.',
      logLines: []
    });

    expect(state.debugStatus).toBe('Running');
    expect(state.debugSessionActive).toBe(true);

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_STOPPED',
      status: 'Stopped',
      message: 'Hardware run stopped.',
      address: 0x0001,
      logLines: []
    });

    expect(state.debugStatus).toBe('Stopped');
    expect(state.debugSessionActive).toBe(true);

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_EXITED',
      status: 'Stopped',
      message: 'Hardware debug mode exited.',
      logLines: []
    });

    expect(state.debugStatus).toBe('Stopped');
    expect(state.debugSessionActive).toBe(false);
  });

  it('moves the program counter to the stepped source map row', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'build-completed',
      success: true,
      transcript: ['SUCCESS'],
      artifacts: [],
      diagnostics: [],
      sourceMap: [
        {
          address: 0x0000,
          sourceName: 'src/main.c',
          line: 11,
          text: 'blink.pin = 3;',
          machineBytes: [0x10, 0x03]
        },
        {
          address: 0x0001,
          sourceName: 'src/main.c',
          line: 12,
          text: 'blink.period = 500;',
          machineBytes: [0x11, 0xf4]
        }
      ]
    });

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_STEPPED',
      status: 'Stopped',
      message: 'Software step executed at 0x0001.',
      address: 0x0001,
      sfr: [0x00, 0x00],
      sram: [0x00, 0x00],
      logLines: []
    });

    expect(state.debugCursorAddress).toBe(0x0001);
    expect(state.hardwareBreakpoints).toEqual([]);
    expect(state.activeEditorTab).toBe('main.c');
    expect(state.pendingEditorReveal).toEqual({ tabId: 'main.c', line: 12 });
    expect(state.activeSourceMapIndex).toBe(1);
  });

  it('does not turn visited PC addresses into breakpoints while stepping', () => {
    let state = createInitialWorkbenchState();

    for (const address of [0x0000, 0x0001, 0x0002]) {
      state = workbenchReducer(state, {
        type: 'hardware-debug-result',
        success: true,
        code: address === 0x0000 ? 'DEBUG_ENTERED' : 'DEBUG_STEPPED',
        status: 'Stopped',
        message: 'Software step executed.',
        address,
        sfr: [0x00],
        sram: [0x00],
        logLines: []
      });
    }

    expect(state.debugCursorAddress).toBe(0x0002);
    expect(state.hardwareBreakpoints).toEqual([]);
    expect(state.sourceBreakpoints).toEqual([]);
  });

  it('stores 0x88 SFR and SRAM snapshots for hardware debug windows', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'hardware-debug-state-synced',
      sfr: [0x01, 0x02],
      sram: [0x80, 0x81],
      warning: 'Legacy debug state payload has 127 SFR bytes.'
    });

    expect(state.debugSfrBytes).toEqual([0x01, 0x02]);
    expect(state.debugSramBytes).toEqual([0x80, 0x81]);
    expect(state.debugLogLines.at(-1)).toBe('[debug] Legacy debug state payload has 127 SFR bytes.');

    state = workbenchReducer(state, {
      type: 'hardware-debug-state-synced',
      sfr: [0x03, 0x02],
      sram: [0x80, 0x99]
    });

    expect(state.debugPreviousSfrBytes).toEqual([0x01, 0x02]);
    expect(state.debugPreviousSramBytes).toEqual([0x80, 0x81]);
    expect(state.debugSfrBytes).toEqual([0x03, 0x02]);
    expect(state.debugSramBytes).toEqual([0x80, 0x99]);
  });

  it('refreshes debug PC and keeps prior memory bytes for changed-byte highlighting', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'build-completed',
      success: true,
      transcript: ['SUCCESS'],
      artifacts: [],
      diagnostics: [],
      sourceMap: [
        {
          address: 0x0010,
          sourceName: 'src/main.c',
          line: 16,
          text: 'step_here();',
          machineBytes: [0x00]
        }
      ]
    });

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_ENTERED',
      status: 'Stopped',
      message: 'Software debug mode entered.',
      address: 0x0000,
      sfr: [0x01, 0x02],
      sram: [0x80, 0x81],
      logLines: []
    });

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_STATE_REFRESHED',
      status: 'Stopped',
      message: 'Software debug state refreshed.',
      address: 0x0010,
      breakpoints: [0x0010],
      sfr: [0x01, 0x22],
      sram: [0x90, 0x81],
      logLines: []
    });

    expect(state.debugCursorAddress).toBe(0x0010);
    expect(state.pendingEditorReveal).toEqual({ tabId: 'main.c', line: 16 });
    expect(state.hardwareBreakpoints).toEqual([0x0010]);
    expect(state.debugPreviousSfrBytes).toEqual([0x01, 0x02]);
    expect(state.debugPreviousSramBytes).toEqual([0x80, 0x81]);
    expect(state.debugSfrBytes).toEqual([0x01, 0x22]);
    expect(state.debugSramBytes).toEqual([0x90, 0x81]);
  });

  it('records real hardware debug command results and protocol logs', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'hardware-debug-result',
      success: true,
      status: 'Stopped',
      message: 'Hardware debug mode entered.',
      address: null,
      sfr: [0x01, 0x02],
      sram: [0x80, 0x81],
      logLines: ['TX AA800000473D', 'RX AA80010000']
    });

    expect(state.activeSection).toBe('debug');
    expect(state.activeBottomPanel).toBe('output');
    expect(state.debugStatus).toBe('Stopped');
    expect(state.debugSfrBytes).toEqual([0x01, 0x02]);
    expect(state.debugSramBytes).toEqual([0x80, 0x81]);
    expect(state.debugLogLines).toEqual([
      '[debug] Hardware debug mode entered.',
      'TX AA800000473D',
      'RX AA80010000'
    ]);

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_BREAKPOINT_SET',
      status: 'Running',
      message: 'Hardware breakpoint #0 set at 0x0200.',
      address: 0x0200,
      logLines: ['TX AA840300000002']
    });

    expect(state.debugStatus).toBe('Running');
    expect(state.activeBottomPanel).toBe('output');
    expect(state.hardwareBreakpoints).toEqual([0x0200]);
    expect(state.debugLogLines[0]).toBe('[debug] Hardware breakpoint #0 set at 0x0200.');
  });

  it('switches between test mode windows and stores window snapshots', () => {
    let state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'select-test-window',
      windowId: 'sfr'
    });

    expect(state.activeSection).toBe('test-mode');
    expect(state.activeBottomPanel).toBe('test');
    expect(state.activeTestWindow).toBe('sfr');

    state = workbenchReducer(state, {
      type: 'test-window-snapshot-loaded',
      windowId: 'sfr',
      bytes: [0x10, 0x20, 0x30]
    });

    expect(state.testWindowSnapshots.sfr).toEqual([0x10, 0x20, 0x30]);
    expect(state.testLogLines.at(-1)).toBe('[test] SFR snapshot 3 bytes');
  });

  it('records real device test window results and protocol logs', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'test-window-result',
      success: true,
      windowId: 'sram',
      execution: 'hardware',
      message: 'SRAM snapshot read.',
      bytes: [0x80, 0x81],
      logLines: ['TX AA6104000080004000', 'RX AAE10300008081']
    });

    expect(state.activeSection).toBe('test-mode');
    expect(state.activeBottomPanel).toBe('test');
    expect(state.activeTestWindow).toBe('sram');
    expect(state.testWindowExecutions.sram).toBe('hardware');
    expect(state.testWindowSnapshots.sram).toEqual([0x80, 0x81]);
    expect(state.testLogLines).toEqual([
      '[test] SRAM snapshot read.',
      'TX AA6104000080004000',
      'RX AAE10300008081'
    ]);
  });

  it('stores writer test settings for Writer1 and Writer2 windows', () => {
    const state = workbenchReducer(createInitialWorkbenchState(), {
      type: 'test-writer-settings-updated',
      writerIteration: 3,
      wordCount: 16
    });

    expect(state.testWriterIteration).toBe(3);
    expect(state.testWriterWordCount).toBe(16);
  });

  it('manages watch expressions and memory address lock for Keil docks', () => {
    let state = createInitialWorkbenchState();
    expect(state.watchExpressions).toContain('PA_PIO');
    expect(state.memoryAddressLocked).toBe(false);

    state = workbenchReducer(state, { type: 'watch-expression-added', expression: '  ACC  ' });
    expect(state.watchExpressions).toContain('ACC');
    state = workbenchReducer(state, { type: 'watch-expression-added', expression: 'acc' });
    expect(state.watchExpressions.filter((entry) => entry.toUpperCase() === 'ACC')).toHaveLength(1);

    const accIndex = state.watchExpressions.indexOf('ACC');
    state = workbenchReducer(state, { type: 'watch-expression-removed', index: accIndex });
    expect(state.watchExpressions).not.toContain('ACC');

    state = workbenchReducer(state, { type: 'memory-region-changed', region: 'sram' });
    expect(state.memoryRegion).toBe('sram');
    expect(state.memoryAddressInput).toBe('0x0080');

    state = workbenchReducer(state, { type: 'memory-address-input-changed', value: '0x0090' });
    state = workbenchReducer(state, { type: 'memory-address-applied' });
    expect(state.memoryAddressInput).toBe('0x0090');
    expect(state.memoryAddressLocked).toBe(true);

    state = workbenchReducer(state, { type: 'memory-region-changed', region: 'code' });
    expect(state.memoryAddressInput).toBe('0x0090');

    state = workbenchReducer(state, { type: 'memory-address-lock-toggled' });
    expect(state.memoryAddressLocked).toBe(false);
  });

  it('refreshes SFR/SRAM snapshots on hardware debug step results', () => {
    let state = createInitialWorkbenchState();
    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_ENTERED',
      status: 'Debug entered',
      message: 'Entered',
      address: 0x0100,
      logLines: [],
      sfr: [0x11, 0x22],
      sram: [0xaa]
    });

    expect(state.debugSessionActive).toBe(true);
    expect(state.activeBottomPanel).toBe('variables');
    expect(state.debugSfrBytes).toEqual([0x11, 0x22]);
    expect(state.debugSramBytes).toEqual([0xaa]);
    expect(state.dockWindows.registers.open).toBe(true);
    expect(state.dockWindows.memory.open).toBe(true);
    expect(state.dockWindows.variables.open).toBe(true);
    expect(state.dockWindows.code.open).toBe(true);
    expect(state.codeAddressInput).toBe('0x0100');

    state = workbenchReducer(state, { type: 'code-address-lock-toggled' });
    expect(state.codeAddressLocked).toBe(true);

    state = workbenchReducer(state, {
      type: 'hardware-debug-result',
      success: true,
      code: 'DEBUG_STEPPED',
      status: 'Stepped',
      message: 'Step',
      address: 0x0101,
      logLines: [],
      sfr: [0x33, 0x44],
      sram: [0xbb]
    });

    expect(state.activeBottomPanel).toBe('variables');
    expect(state.codeAddressInput).toBe('0x0100');
    expect(state.debugPreviousSfrBytes).toEqual([0x11, 0x22]);
    expect(state.debugSfrBytes).toEqual([0x33, 0x44]);
    expect(state.debugCursorAddress).toBe(0x0101);
  });

  it('stores find-in-files results and selects the Find bottom panel', () => {
    let state = createInitialWorkbenchState();
    state = workbenchReducer(state, {
      type: 'find-results-loaded',
      query: 'PA_PIO',
      filesSearched: 3,
      matches: [
        { path: 'src/main.c', line: 12, column: 3, length: 6, text: 'PA_PIO = 0x01;' }
      ]
    });

    expect(state.activeBottomPanel).toBe('find');
    expect(state.dockWindows.output.open).toBe(true);
    expect(state.findQuery).toBe('PA_PIO');
    expect(state.findResults).toHaveLength(1);
    expect(state.findFilesSearched).toBe(3);

    state = workbenchReducer(state, { type: 'find-result-selected', index: 0 });
    expect(state.findActiveResultIndex).toBe(0);
  });
});
