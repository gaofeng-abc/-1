import { describe, expect, it } from 'vitest';
import {
  createEditorTabId,
  findEditorTabIdByPath,
  getEditorTabLabel
} from './editor-file-identity';

describe('editor file identity', () => {
  it('uses path-based tab ids only when project files share the same basename', () => {
    const paths = ['src/main.c', 'drivers/main.c', 'include/hk64s8x.h'];

    expect(createEditorTabId('src/main.c', paths)).toBe('src/main.c');
    expect(createEditorTabId('drivers/main.c', paths)).toBe('drivers/main.c');
    expect(createEditorTabId('include/hk64s8x.h', paths)).toBe('hk64s8x.h');
  });

  it('finds an editor tab by its exact project path instead of basename guessing', () => {
    const editorFiles = {
      'src/main.c': {
        tabId: 'src/main.c',
        path: 'src/main.c'
      },
      'drivers/main.c': {
        tabId: 'drivers/main.c',
        path: 'drivers/main.c'
      }
    };

    expect(findEditorTabIdByPath(editorFiles, 'drivers\\main.c')).toBe('drivers/main.c');
    expect(findEditorTabIdByPath(editorFiles, 'build/main.asm')).toBeNull();
    expect(getEditorTabLabel('drivers/main.c')).toBe('main.c');
  });
});
