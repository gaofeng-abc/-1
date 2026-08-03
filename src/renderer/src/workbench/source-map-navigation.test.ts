import { describe, expect, it } from 'vitest';
import { resolveSourceMapEditorTarget } from './source-map-navigation';

describe('source map navigation', () => {
  it('uses an already open source file without loading it again', async () => {
    const readCalls: string[] = [];
    const result = await resolveSourceMapEditorTarget(
      {
        projectPath: 'D:/Projects/Blink/Blink.hkproj',
        sourceName: 'src/main.c',
        editorFiles: {
          'main.c': {
            tabId: 'main.c',
            path: 'src/main.c'
          }
        },
        projectPaths: ['src/main.c']
      },
      async (_projectPath, sourceName) => {
        readCalls.push(sourceName);
        return { ok: true, content: '' };
      }
    );

    expect(result).toEqual({ ok: true, tabId: 'main.c' });
    expect(readCalls).toEqual([]);
  });

  it('loads a generated ASM artifact from the project when it is not open', async () => {
    const result = await resolveSourceMapEditorTarget(
      {
        projectPath: 'D:/Projects/Blink/Blink.hkproj',
        sourceName: 'build/main.asm',
        editorFiles: {},
        projectPaths: ['src/main.c']
      },
      async (_projectPath, sourceName) => ({
        ok: true,
        content: sourceName === 'build/main.asm' ? 'ORG 0\nRET\nEND\n' : ''
      })
    );

    expect(result).toEqual({
      ok: true,
      tabId: 'main.asm',
      file: {
        tabId: 'main.asm',
        path: 'build/main.asm',
        language: 'asm',
        value: 'ORG 0\nRET\nEND\n'
      }
    });
  });

  it('returns the file-service error when an included source cannot be loaded', async () => {
    const result = await resolveSourceMapEditorTarget(
      {
        projectPath: 'D:/Projects/Blink/Blink.hkproj',
        sourceName: 'include/defs.inc',
        editorFiles: {},
        projectPaths: ['src/main.c']
      },
      async () => ({
        ok: false,
        code: 'PROJECT_FILE_NOT_FOUND',
        message: 'File was not found.'
      })
    );

    expect(result).toEqual({
      ok: false,
      code: 'PROJECT_FILE_NOT_FOUND',
      message: 'File was not found.'
    });
  });
});
