import { describe, expect, it } from 'vitest';
import {
  getBottomPanelTabs,
  getEditorSymbols,
  getKeilToolbarRows,
  findMainMenuShortcutItem,
  getMainMenuShortcutConflicts,
  getMainMenuItems,
  getMainMenuPopup,
  getPrimaryWorkbenchSections,
  getProjectExampleEntries,
  getProjectBookEntries,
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
  getToolbarCommands
} from './workbench-model';
import { getSolidIconName, getSolidIconTone } from './solid-icons';

describe('workbench model', () => {
  it('exposes the P0 HK IDE activity sections in stable order', () => {
    expect(getPrimaryWorkbenchSections().map((section) => section.id)).toEqual([
      'explorer',
      'search',
      'build',
      'flash',
      'debug',
      'test-mode',
      'ai',
      'settings'
    ]);
  });

  it('shows target, build, serial, debug, and Kun runtime status slots', () => {
    expect(getStatusBarItems().map((item) => item.id)).toEqual([
      'target',
      'build',
      'serial',
      'debug',
      'kun',
      'cursor'
    ]);
  });

  it('exposes the HK IDE main menu entries in stable order', () => {
    expect(getMainMenuItems()).toEqual([
      '\u6587\u4ef6',
      '\u7f16\u8f91',
      '\u89c6\u56fe',
      '\u9879\u76ee',
      '\u70e7\u5f55',
      '\u8c03\u8bd5',
      '\u5de5\u5177',
      '\u5e2e\u52a9'
    ]);
    expect(getMainMenuItems('en-US')).toEqual([
      'File',
      'Editor',
      'View',
      'Project',
      'Flash',
      'Debug',
      'Tools',
      'Help'
    ]);
  });

  it('exposes the requested popup submenu entries for every HK IDE menu', () => {
    for (const menu of getMainMenuItems()) {
      const popup = getMainMenuPopup(menu);
      expect(popup.title).toBe(menu);
      expect(popup.id.length).toBeGreaterThan(0);
      expect(popup.items.length).toBeGreaterThan(0);
      expect(popup.items.every((item) => item.label.length > 0)).toBe(true);
    }

    expect(getMainMenuPopup('File').items.map((item) => item.id)).toEqual([
      'file-new',
      'file-open',
      'file-close',
      'file-save',
      'file-save-as',
      'file-save-all',
      'file-exit'
    ]);
    expect(getMainMenuPopup('Editor').items.map((item) => item.id)).toEqual([
      'editor-undo',
      'editor-redo',
      'editor-cut',
      'editor-copy',
      'editor-paste',
      'editor-find',
      'editor-replace',
      'editor-find-next',
      'editor-find-previous',
      'editor-find-in-files',
      'editor-interface-settings'
    ]);
    expect(getMainMenuPopup('View').items.map((item) => item.id)).toEqual([
      'view-status-bar',
      'view-file-toolbar',
      'view-build-toolbar',
      'view-project',
      'view-output',
      'view-registers',
      'view-memory',
      'view-variables',
      'view-code'
    ]);
    expect(getMainMenuPopup('Project').items.map((item) => item.id)).toEqual([
      'project-new-project',
      'project-open-project',
      'project-close-project',
      'project-options',
      'project-build',
      'project-rebuild'
    ]);
    expect(getMainMenuPopup('Flash').items.map((item) => item.id)).toEqual([
      'writer-download',
      'writer-reset',
      'writer-option',
      'writer-offline-download',
      'writer-tool-config'
    ]);
    expect(getMainMenuPopup('Writer').items.map((item) => item.id)).toEqual([
      'writer-download',
      'writer-reset',
      'writer-option',
      'writer-offline-download',
      'writer-tool-config'
    ]);
    expect(getMainMenuPopup('Flash', {}, 'en-US').items.find((item) => item.id === 'writer-tool-config')?.label).toBe(
      'Configure Flash Tool'
    );
    expect(getMainMenuPopup('Debug').items.map((item) => item.id)).toEqual([
      'debug-toggle',
      'debug-reset',
      'debug-run',
      'debug-stop',
      'debug-step',
      'debug-step-over',
      'debug-run-to-cursor',
      'debug-toggle-breakpoint',
      'debug-breakpoint-list',
      'debug-clear-breakpoints'
    ]);
    expect(getMainMenuPopup('Tools').items.map((item) => item.id)).toEqual([
      'tools-shared-c-header',
      'tools-ai-window',
      'tools-ai-settings',
      'tools-test-mode'
    ]);
    expect(getMainMenuPopup('Help').items.map((item) => item.id)).toEqual([
      'help-user-manual',
      'help-check-updates',
      'help-about'
    ]);
    expect(getMainMenuPopup('File').items.map((item) => item.label)).toEqual([
      '\u65b0\u5efa',
      '\u6253\u5f00',
      '\u5173\u95ed',
      '\u4fdd\u5b58',
      '\u53e6\u5b58\u4e3a',
      '\u4fdd\u5b58\u6240\u6709',
      '\u9000\u51fa'
    ]);
    expect(getMainMenuPopup('File', {}, 'en-US').items.map((item) => item.label)).toEqual([
      'New',
      'Open',
      'Close',
      'Save',
      'Save As',
      'Save All',
      'Exit'
    ]);

    for (const language of ['zh-CN', 'en-US'] as const) {
      for (const menu of getMainMenuItems(language)) {
        expect(getMainMenuPopup(menu, {}, language).items.map((item) => item.label)).not.toContainEqual(
          expect.stringContaining('...')
        );
      }
    }
  });

  it('describes menu popup rows with icons and shortcuts', () => {
    const projectMenu = getMainMenuPopup('Project');

    expect(projectMenu.items.every((item) => item.icon.length > 0)).toBe(true);
    expect(projectMenu.items.find((item) => item.id === 'project-open-project')?.shortcut).toBe('Ctrl+Shift+O');
    expect(projectMenu.items.find((item) => item.id === 'project-build')?.shortcut).toBe('Ctrl+F7');
    expect(projectMenu.items.find((item) => item.id === 'project-rebuild')?.shortcut).toBe('F7');
    expect(getMainMenuPopup('Flash').items.find((item) => item.id === 'writer-download')?.shortcut).toBe('F8');
    expect(getMainMenuPopup('Debug').items.find((item) => item.id === 'debug-step')?.shortcut).toBe('F11');
  });

  it('defines shortcuts for every submenu command', () => {
    for (const menu of getMainMenuItems('en-US')) {
      const items = getMainMenuPopup(menu, {}, 'en-US').items;
      expect(items.map((item) => `${menu}:${item.id}:${item.shortcut ?? ''}`)).toEqual(
        items.map((item) => expect.stringMatching(/:.+:.+/))
      );
    }
  });

  it('resolves editable command shortcuts from the menu model', () => {
    expect(findMainMenuShortcutItem('Ctrl+S')?.id).toBe('file-save');
    expect(findMainMenuShortcutItem('Ctrl+O')?.id).toBe('file-open');
    expect(findMainMenuShortcutItem('ctrl + shift + o')?.id).toBe('project-open-project');
    expect(findMainMenuShortcutItem('Alt+F7')?.id).toBe('project-options');
  });

  it('allows interface configuration to override any submenu shortcut', () => {
    const projectMenu = getMainMenuPopup('Project', {
      'project-build': 'Alt+B',
      'project-options': 'Ctrl+Alt+O'
    });

    expect(projectMenu.items.find((item) => item.id === 'project-build')?.shortcut).toBe('Alt+B');
    expect(projectMenu.items.find((item) => item.id === 'project-options')?.shortcut).toBe('Ctrl+Alt+O');
  });

  it('reports duplicate normalized shortcuts instead of silently choosing the first command', () => {
    const conflicts = getMainMenuShortcutConflicts({
      'project-build': 'Ctrl+S',
      'debug-run-to-cursor': 'ctrl + shift + r',
      'debug-step-over': 'Ctrl+Shift+R'
    });

    expect(conflicts).toEqual(expect.arrayContaining([
      expect.objectContaining({
        shortcut: 'Ctrl+S',
        items: expect.arrayContaining([
          expect.objectContaining({ id: 'file-save' }),
          expect.objectContaining({ id: 'project-build' })
        ])
      }),
      expect.objectContaining({
        shortcut: 'Ctrl+Shift+R',
        items: expect.arrayContaining([
          expect.objectContaining({ id: 'debug-run-to-cursor' }),
          expect.objectContaining({ id: 'debug-step-over' })
        ])
      })
    ]));
  });

  it('exposes C example projects for project manager and build testing', () => {
    expect(getProjectExampleEntries().map((entry) => entry.id)).toEqual([
      'blink-c',
      'struct_config_c',
      'hk64s103-t0-polling',
      'hk64s103-t0-interrupt',
      'hk64s103-seven-segment-scan'
    ]);
    expect(getProjectExampleEntries()[0]).toMatchObject({
      id: 'blink-c',
      projectFile: 'examples/blink-c/HK64S8x_Blink_C.hkproj'
    });
    expect(getProjectExampleEntries()[2]).toMatchObject({
      id: 'hk64s103-t0-polling',
      projectFile: 'examples/hk64s103_t0_polling/HK64S103_T0_Polling_C.hkproj'
    });
  });

  it('exposes two rows of shortcut icons grouped by menu function', () => {
    expect(getKeilToolbarRows().map((row) => row.id)).toEqual(['file-editor-view', 'project-writer-debug']);
    expect(getKeilToolbarRows()[0].groups.map((group) => group.id)).toEqual([
      'file-tools',
      'editor-tools',
      'view-controls'
    ]);
    expect(getKeilToolbarRows()[1].groups.map((group) => group.id)).toEqual([
      'project-tools',
      'writer-tools',
      'debug-tools',
      'ai-tools'
    ]);
    expect(getKeilToolbarRows()[1].groups.map((group) => group.id)).not.toContain('sections');
    expect(
      getKeilToolbarRows()[1]
        .groups.flatMap((group) => group.items)
        .slice(0, 4)
        .map((item) => item.id)
    ).toEqual(['compile-current-file', 'build-project', 'writer-download', 'target-options']);
    expect(
      getKeilToolbarRows()
        .flatMap((row) => row.groups)
        .flatMap((group) => group.items)
        .map((item) => item.id)
    ).toEqual(
      expect.arrayContaining([
        'save',
        'save-all',
        'find',
        'replace',
        'compile-current-file',
        'target-options',
        'build-project',
        'rebuild-project',
        'writer-download',
        'writer-option',
        'start-debug',
        'run-debug',
        'step-debug',
        'step-over-debug',
        'stop-debug',
        'toggle-status-bar',
        'toggle-file-toolbar',
        'toggle-build-toolbar',
        'symbol-select'
      ])
    );
    expect(
      getKeilToolbarRows()
        .flatMap((row) => row.groups)
        .flatMap((group) => group.items)
        .map((item) => item.id)
    ).not.toContain('target-select');
    const chineseStep = getKeilToolbarRows()
      .flatMap((row) => row.groups)
      .flatMap((group) => group.items)
      .find((item) => item.id === 'step-debug');
    const englishStep = getKeilToolbarRows('en-US')
      .flatMap((row) => row.groups)
      .flatMap((group) => group.items)
      .find((item) => item.id === 'step-debug');
    expect(chineseStep?.label).toBe('\u5355\u6b65\u6267\u884c');
    expect(englishStep?.label).toBe('Step Execute');
  });

  it('uses matching icon identifiers between toolbar buttons and submenu rows', () => {
    const menuIconByCommand = new Map(
      getMainMenuItems()
        .flatMap((menu) => getMainMenuPopup(menu).items)
        .map((item) => [item.id, item.icon])
    );
    const toolbarItems = getKeilToolbarRows().flatMap((row) => row.groups).flatMap((group) => group.items);
    const toolbarToMenu: Record<string, string> = {
      'new-file': 'file-new',
      'open-file': 'file-open',
      save: 'file-save',
      'save-all': 'file-save-all',
      undo: 'editor-undo',
      redo: 'editor-redo',
      cut: 'editor-cut',
      copy: 'editor-copy',
      paste: 'editor-paste',
      find: 'editor-find',
      replace: 'editor-replace',
      'toggle-status-bar': 'view-status-bar',
      'toggle-file-toolbar': 'view-file-toolbar',
      'toggle-build-toolbar': 'view-build-toolbar',
      'toggle-project': 'view-project',
      'toggle-output': 'view-output',
      'compile-current-file': 'project-build',
      'target-options': 'project-options',
      'build-project': 'project-rebuild',
      'rebuild-project': 'project-rebuild',
      'writer-download': 'writer-download',
      'writer-option': 'writer-option',
      'start-debug': 'debug-toggle',
      'run-debug': 'debug-run',
      'stop-debug': 'debug-stop',
      'step-debug': 'debug-step',
      'step-over-debug': 'debug-step-over'
    };

    for (const [toolbarId, menuId] of Object.entries(toolbarToMenu)) {
      expect(toolbarItems.find((item) => item.id === toolbarId)?.icon).toBe(menuIconByCommand.get(menuId));
    }
  });

  it('exposes compact toolbar commands in stable visual order', () => {
    expect(getToolbarCommands().map((command) => command.id)).toEqual([
      'save',
      'compile-current-file',
      'build-project',
      'flash-download',
      'target-options',
      'start-debug',
      'validate-data',
      'open-ai'
    ]);
  });

  it('resolves the build toolbar download command to the same solid icon as Writer Download', () => {
    expect(getSolidIconName('flash-download')).toBe(getSolidIconName('writer-download'));
    expect(getSolidIconTone('flash-download')).toBe(getSolidIconTone('writer-download'));
  });

  it('exposes Keil-style command and panel labels', () => {
    expect(getToolbarCommands().map((command) => command.label)).toEqual([
      '\u4fdd\u5b58',
      '\u7f16\u8bd1\u5f53\u524d\u6587\u4ef6',
      '\u7f16\u8bd1\u9879\u76ee',
      '\u4e0b\u8f7d',
      '\u9009\u9879\u8bbe\u7f6e',
      '\u8c03\u8bd5',
      '\u9a8c\u8bc1',
      'Kun AI'
    ]);
    expect(getPrimaryWorkbenchSections().map((section) => section.label)).toEqual([
      '\u9879\u76ee',
      '\u641c\u7d22',
      '\u7f16\u8bd1',
      '\u70e7\u5f55',
      '\u8c03\u8bd5',
      '\u6d4b\u8bd5',
      'AI',
      '\u8bbe\u7f6e'
    ]);
    expect(getBottomPanelTabs().map((tab) => tab.label)).toEqual([
      '\u7f16\u8bd1\u8f93\u51fa',
      '\u95ee\u9898',
      '\u67e5\u627e',
      '\u5185\u5b58\u7a97\u53e3',
      '\u53d8\u91cf\u7a97\u53e3',
      '\u4ee3\u7801\u7a97\u53e3'
    ]);
    expect(getToolbarCommands('en-US').map((command) => command.label)).toEqual([
      'Save',
      'Compile Current File',
      'Build Project',
      'Download',
      'Options',
      'Debug',
      'Validate',
      'Kun AI'
    ]);
    expect(getToolbarCommands('en-US').find((command) => command.id === 'start-debug')?.shortcut).toBe('Ctrl+F5');
    expect(getToolbarCommands('en-US').find((command) => command.id === 'flash-download')?.shortcut).toBe('F8');
  });

  it('keeps Keil toolbar shortcuts aligned with menu commands', () => {
    const items = getKeilToolbarRows('en-US').flatMap((row) => row.groups.flatMap((group) => group.items));

    expect(items.find((item) => item.id === 'start-debug')?.shortcut).toBe('Ctrl+F5');
    expect(items.find((item) => item.id === 'run-debug')?.shortcut).toBe('F5');
    expect(items.find((item) => item.id === 'writer-download')?.shortcut).toBe('F8');
  });

  it('marks View submenu entries as checkable for open and closed window indicators', () => {
    expect(getMainMenuPopup('View').items.map((item) => [item.id, item.checkable])).toEqual([
      ['view-status-bar', true],
      ['view-file-toolbar', true],
      ['view-build-toolbar', true],
      ['view-project', true],
      ['view-output', true],
      ['view-registers', true],
      ['view-memory', true],
      ['view-variables', true],
      ['view-code', true]
    ]);
  });

  it('exposes Keil bottom dock tabs', () => {
    expect(getBottomPanelTabs().map((tab) => tab.id)).toEqual(['output', 'problems', 'find', 'memory', 'variables', 'code']);
  });

  it('exposes Keil Project Workspace tabs', () => {
    expect(getProjectWorkspaceTabs().map((tab) => tab.label)).toEqual([
      '\u9879\u76ee',
      '\u6587\u6863',
      '\u51fd\u6570',
      '\u6a21\u677f'
    ]);
  });

  it('builds Books tab entries from reference manuals and project headers', () => {
    expect(
      getProjectBookEntries([
        { path: 'src/main.c', type: 'c', role: 'main' },
        { path: 'include/hk64s8x.h', type: 'header', role: 'include' }
      ])
    ).toEqual([
      { id: 'manual:hk64s8x-user', label: 'HK64S8x User Manual', kind: 'manual' },
      { id: 'manual:hk64s8x-registers', label: 'HK64S8x Register Reference', kind: 'manual' },
      { id: 'header:include/hk64s8x.h', label: 'hk64s8x.h', kind: 'header', path: 'include/hk64s8x.h' }
    ]);
  });

  it('builds Functions tab entries from opened C and ASM editor files', () => {
    expect(
      getProjectFunctionEntries([
        {
          tabId: 'main.c',
          path: 'src/main.c',
          language: 'c',
          value: 'void CLK_Init(void) {\n}\nint main(void) {\n}\n'
        },
        {
          tabId: 'startup.asm',
          path: 'startup.asm',
          language: 'asm',
          value: 'RESET:\n    NOP\n'
        }
      ])
    ).toEqual([
      { id: 'main.c:CLK_Init:1', tabId: 'main.c', label: 'CLK_Init', path: 'src/main.c', line: 1, kind: 'function' },
      { id: 'main.c:main:3', tabId: 'main.c', label: 'main', path: 'src/main.c', line: 3, kind: 'function' },
      { id: 'startup.asm:RESET:1', tabId: 'startup.asm', label: 'RESET', path: 'startup.asm', line: 1, kind: 'label' }
    ]);
  });

  it('exposes Keil-like source templates', () => {
    expect(getProjectTemplateEntries().map((entry) => entry.id)).toEqual([
      'c-main',
      'c-module',
      'asm-startup',
      'isr-handler'
    ]);
  });

  it('exposes supported HK64S8 target options for the Keil target selector', () => {
    expect(getTargetOptions()).toEqual([
      { mcu: 'HK64S103', label: 'HK64S103 (\u5c01\u88c5\u5f85\u786e\u8ba4)' },
      { mcu: 'HK64S8101', label: 'HK64S8101 (SSOP20)' },
      { mcu: 'HK64S8102', label: 'HK64S8102 (QFN20)' }
    ]);
  });

  it('exposes Keil-style Target Options pages in stable order', () => {
    expect(getTargetOptionTabs()).toEqual([
      { id: 'device', label: '\u82af\u7247\u9009\u9879' },
      { id: 'target', label: '\u76ee\u6807' },
      { id: 'output', label: '\u8f93\u51fa' },
      { id: 'listing', label: '\u6e05\u5355' },
      { id: 'c-asm', label: 'C/C++' },
      { id: 'linker', label: '\u94fe\u63a5' },
      { id: 'debug', label: '\u8c03\u8bd5' }
    ]);
    expect(getTargetOptionTabs('en-US')).toEqual([
      { id: 'device', label: 'Device' },
      { id: 'target', label: 'Target' },
      { id: 'output', label: 'Output' },
      { id: 'listing', label: 'Listing' },
      { id: 'c-asm', label: 'C/C++' },
      { id: 'linker', label: 'Linker' },
      { id: 'debug', label: 'Debug' }
    ]);
  });

  it('extracts C functions and ASM labels for the Keil symbol selector', () => {
    expect(
      getEditorSymbols(
        'c',
        [
          'static void HAL_Delay(unsigned int value) {',
          '  return;',
          '}',
          'int main(void) {',
          '  return 0;',
          '}'
        ].join('\n')
      )
    ).toEqual([
      { id: 'HAL_Delay:1', label: 'HAL_Delay', line: 1, kind: 'function' },
      { id: 'main:4', label: 'main', line: 4, kind: 'function' }
    ]);

    expect(
      getEditorSymbols(
        'asm',
        [
          'RESET:',
          '    NOP',
          'delay_loop:',
          '    RET'
        ].join('\n')
      )
    ).toEqual([
      { id: 'RESET:1', label: 'RESET', line: 1, kind: 'label' },
      { id: 'delay_loop:3', label: 'delay_loop', line: 3, kind: 'label' }
    ]);
  });

  it('derives project tree groups from source paths and nests included headers under C files', () => {
    const groups = getProjectTreeGroups(
      'Demo',
      [
        { path: 'src/main.c', type: 'c', role: 'main' },
        { path: 'include/hk64s8x.h', type: 'header', role: 'include' },
        { path: 'startup.asm', type: 'asm', role: 'startup' }
      ],
      {
        includePaths: ['include'],
        sourceContents: {
          'src/main.c': '#include "hk64s8x.h"\n\nint main(void) { return 0; }\n'
        }
      }
    );

    expect(groups).toEqual([
      {
        id: 'src',
        label: 'src',
        files: [
          {
            id: 'main.c',
            label: 'main.c',
            tabId: 'main.c',
            path: 'src/main.c',
            type: 'c',
            role: 'main',
            includedHeaders: [
              {
                id: 'hk64s8x.h',
                label: 'hk64s8x.h',
                tabId: 'hk64s8x.h',
                path: 'include/hk64s8x.h',
                type: 'header',
                role: 'include'
              }
            ]
          }
        ]
      },
      {
        id: 'root',
        label: 'Demo',
        files: [
          {
            id: 'startup.asm',
            label: 'startup.asm',
            tabId: 'startup.asm',
            path: 'startup.asm',
            type: 'asm',
            role: 'startup'
          }
        ]
      }
    ]);
  });

  it('prefers same-folder headers when include paths would guess a missing include file', () => {
    const groups = getProjectTreeGroups(
      'Demo',
      [
        { path: 'src/main.c', type: 'c', role: 'main' },
        { path: 'src/hk8s8110x.h', type: 'header', role: 'include' }
      ],
      {
        includePaths: ['include'],
        sourceContents: {
          'src/main.c': '#include "hk8s8110x.h"\n\nvoid main(void) {}\n',
          'src/hk8s8110x.h': '#define PA_PIO (*(volatile unsigned char*)0x10)\n'
        }
      }
    );

    const mainFile = groups.flatMap((group) => group.files).find((file) => file.path === 'src/main.c');

    expect(mainFile?.includedHeaders).toEqual([
      {
        id: 'hk8s8110x.h',
        label: 'hk8s8110x.h',
        tabId: 'hk8s8110x.h',
        path: 'src/hk8s8110x.h',
        type: 'header',
        role: 'include'
      }
    ]);
  });

  it('keeps nested project folders visible and disambiguates duplicate tab labels', () => {
    const groups = getProjectTreeGroups(
      'Demo',
      [
        { path: 'src/main.c', type: 'c', role: 'main' },
        { path: 'src/drivers/main.c', type: 'c', role: 'source' }
      ],
      {
        folders: ['src/drivers/empty']
      }
    );

    expect(groups.map((group) => group.id)).toEqual(['src/drivers/empty', 'src', 'src/drivers']);
    expect(groups.find((group) => group.id === 'src/drivers/empty')?.files).toEqual([]);
    expect(groups.find((group) => group.id === 'src')?.files[0]).toMatchObject({
      path: 'src/main.c',
      tabId: 'src/main.c'
    });
    expect(groups.find((group) => group.id === 'src/drivers')?.files[0]).toMatchObject({
      path: 'src/drivers/main.c',
      tabId: 'src/drivers/main.c'
    });
  });

  it('formats C/ASM/MTP source mappings as Keil listing rows', () => {
    const rows = getSourceMapListingRows([
      {
        address: 0,
        sourceName: 'src/main.c',
        line: 10,
        text: 'MOV A, #0x01',
        machineBytes: [0x40, 0x01],
        asmSourceName: 'build/main.asm',
        asmLine: 22,
        asmText: 'MOV A,#0x01',
        diagnosticRefs: [],
        symbolRefs: [
          {
            name: 'led',
            kind: 'variable',
            sourceName: 'src/main.c',
            line: 10
          }
        ]
      },
      {
        address: 2,
        sourceName: 'build/main.asm',
        line: 23,
        text: 'RET',
        machineBytes: [0xa0, 0x00],
        diagnosticRefs: [
          {
            severity: 'warning',
            code: 'ASM_SYMBOL_UNUSED',
            message: 'Symbol RESET is not referenced.',
            sourceName: 'build/main.asm',
            line: 23
          }
        ],
        symbolRefs: []
      }
    ]);

    expect(rows).toEqual([
      {
        id: '0000:src/main.c:10:0',
        address: '0x0000',
        machineCode: '40 01',
        cLocation: 'src/main.c:10',
        asmLocation: 'build/main.asm:22',
        sourceText: 'MOV A, #0x01',
        asmText: 'MOV A,#0x01',
        diagnosticRefs: '-',
        symbolRefs: 'led:variable@src/main.c:10',
        kind: 'c-mapped'
      },
      {
        id: '0002:build/main.asm:23:1',
        address: '0x0002',
        machineCode: 'A0 00',
        cLocation: '-',
        asmLocation: 'build/main.asm:23',
        sourceText: 'RET',
        asmText: 'RET',
        diagnosticRefs: 'ASM_SYMBOL_UNUSED@build/main.asm:23',
        symbolRefs: '-',
        kind: 'asm-only'
      }
    ]);
  });

  it('summarizes source map coverage for the listing header', () => {
    expect(
      getSourceMapSummary([
        {
          address: 0,
          sourceName: 'src/main.c',
          line: 10,
          text: 'MOV A, #0x01',
          machineBytes: [0x40, 0x01],
          asmSourceName: 'build/main.asm',
          asmLine: 22,
          asmText: 'MOV A,#0x01'
        },
        {
          address: 2,
          sourceName: 'build/main.asm',
          line: 23,
          text: 'RET',
          machineBytes: [0xa0, 0x00]
        }
      ])
    ).toEqual({
      totalRows: 2,
      cMappedRows: 1,
      asmOnlyRows: 1,
      machineBytes: 4
    });
  });

  it('disables command buttons when their real prerequisites are missing', () => {
    expect(
      getToolbarCommandState('build-project', {
        projectPath: '',
        buildArtifacts: [],
        debugStatus: 'Stopped'
      })
    ).toEqual({ enabled: true });

    expect(
      getToolbarCommandState('flash-download', {
        projectPath: '',
        buildArtifacts: [],
        debugStatus: 'Stopped',
        project: { flash: { comPort: 'COM7' } }
      })
    ).toEqual({
      enabled: false,
      reason: 'Open or create a project before downloading.'
    });

    expect(
      getToolbarCommandState('flash-download', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildArtifacts: [],
        debugStatus: 'Stopped',
        project: { flash: { comPort: '' } }
      })
    ).toEqual({ enabled: true });

    expect(
      getToolbarCommandState('flash-download', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'FAILED',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        debugStatus: 'Stopped',
        flashPorts: [{ path: 'COM7' }],
        project: { flash: { comPort: '' } }
      })
    ).toEqual({ enabled: true });

    expect(
      getToolbarCommandState('flash-download', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'SUCCESS',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        debugStatus: 'Stopped',
        flashPortsReady: true,
        flashPorts: [{ path: 'COM7' }],
        project: { flash: { comPort: '' } }
      })
    ).toEqual({ enabled: true });

    expect(
      getToolbarCommandState('flash-download', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'SUCCESS',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        debugStatus: 'Stopped',
        flashPortsReady: true,
        flashPorts: [{ path: 'COM3' }],
        project: { flash: { comPort: 'COM7' } }
      })
    ).toEqual({ enabled: true });

    expect(
      getToolbarCommandState('flash-download', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'SUCCESS',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        debugStatus: 'Stopped',
        flashPortsReady: true,
        flashPorts: [{ path: 'COM7' }],
        editorFiles: {
          'main.c': {
            tabId: 'main.c',
            path: 'src/main.c',
            language: 'c',
            value: 'int main(void) { PA = 1; }',
            dirty: true
          }
        },
        project: { flash: { comPort: '' } }
      })
    ).toEqual({
      enabled: true
    });

    expect(
      getToolbarCommandState('flash-download', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        debugStatus: 'Stopped',
        project: { flash: { comPort: 'COM7', requireHandshake: true } }
      })
    ).toEqual({
      enabled: false,
      reason: 'Run Connection Test before downloading.'
    });

    expect(
      getToolbarCommandState('flash-download', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        debugStatus: 'Stopped',
        flashDeviceInfo: { chipLabel: 'HK64S8x' },
        project: { flash: { comPort: 'COM7', requireHandshake: true } }
      })
    ).toEqual({ enabled: true });

    expect(
      getToolbarCommandState('open-ai', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildArtifacts: [],
        debugStatus: 'Stopped',
        kunStatus: 'Opening native Kun AI window'
      })
    ).toEqual({
      enabled: false,
      busy: true,
      reason: 'Kun AI is starting...'
    });

    expect(
      getToolbarCommandState('start-debug', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'Idle',
        buildArtifacts: [],
        buildSourceMap: [],
        debugStatus: 'Stopped'
      })
    ).toEqual({
      enabled: false,
      reason: 'Build the project successfully before debugging.'
    });

    expect(
      getToolbarCommandState('start-debug', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'FAILED',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        buildSourceMap: [
          {
            address: 0x0000,
            sourceName: 'src/main.c',
            line: 1,
            text: 'NOP',
            machineBytes: [0x00]
          }
        ],
        debugStatus: 'Stopped'
      })
    ).toEqual({
      enabled: false,
      reason: 'Build the project successfully before debugging.'
    });

    expect(
      getToolbarCommandState('start-debug', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'SUCCESS',
        buildArtifacts: [],
        buildSourceMap: [
          {
            address: 0x0000,
            sourceName: 'src/main.c',
            line: 1,
            text: 'NOP',
            machineBytes: [0x00]
          }
        ],
        debugStatus: 'Stopped'
      })
    ).toEqual({
      enabled: false,
      reason: 'Build successfully to generate a BIN file first.'
    });

    expect(
      getToolbarCommandState('start-debug', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'SUCCESS',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        buildSourceMap: [],
        debugStatus: 'Stopped'
      })
    ).toEqual({
      enabled: false,
      reason: 'Build successfully to generate debug source mappings first.'
    });

    expect(
      getToolbarCommandState('start-debug', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'SUCCESS',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        buildSourceMap: [
          {
            address: 0x0000,
            sourceName: 'src/main.c',
            line: 1,
            text: 'NOP',
            machineBytes: [0x00]
          }
        ],
        debugStatus: 'Stopped',
        project: {
          debug: { simulator: 'software' },
          flash: { comPort: '' }
        }
      })
    ).toEqual({ enabled: true });

    expect(
      getToolbarCommandState('start-debug', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'SUCCESS',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        buildSourceMap: [
          {
            address: 0x0000,
            sourceName: 'src/main.c',
            line: 1,
            text: 'NOP',
            machineBytes: [0x00]
          }
        ],
        debugStatus: 'Stopped',
        editorFiles: {
          'main.c': {
            tabId: 'main.c',
            path: 'src/main.c',
            language: 'c',
            value: 'void main(void) { PA = 1; }',
            dirty: true
          }
        }
      })
    ).toEqual({
      enabled: false,
      reason: 'Save and rebuild modified source files before debugging.'
    });

    expect(
      getToolbarCommandState('start-debug', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'SUCCESS',
        buildArtifacts: [{ kind: 'bin', path: 'D:/demo/build/main.bin' }],
        buildSourceMap: [
          {
            address: 0x0000,
            sourceName: 'src/main.c',
            line: 1,
            text: 'NOP',
            machineBytes: [0x00]
          }
        ],
        debugStatus: 'Stopped',
        flashPortsReady: true,
        flashPorts: [],
        project: {
          debug: { simulator: 'hardware' },
          flash: { comPort: '' }
        }
      })
    ).toEqual({
      enabled: false,
      reason: 'Select a COM port before hardware debugging.'
    });

    expect(
      getToolbarCommandState('start-debug', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'Idle',
        buildArtifacts: [],
        buildSourceMap: [],
        debugStatus: 'Stopped',
        debugSessionActive: true
      })
    ).toEqual({ enabled: true });

    expect(
      getToolbarCommandState('start-debug', {
        projectPath: 'D:/demo/Demo.hkproj',
        buildStatus: 'Idle',
        buildArtifacts: [],
        buildSourceMap: [],
        debugStatus: 'Running',
        debugSessionActive: true
      })
    ).toEqual({ enabled: true });
  });
});
