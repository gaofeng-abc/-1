import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '../../../shared/project-schema';
import { runProjectBuildWorkflow } from './project-build-workflow';

describe('project build workflow', () => {
  it('saves dirty editor contents and project settings before invoking the build', async () => {
    const events: string[] = [];
    const project = createDefaultProject('Blink');

    const result = await runProjectBuildWorkflow(
      {
        projectPath: 'D:/Projects/Blink/Blink.hkproj',
        project,
        editorFiles: [
          {
            tabId: 'main.c',
            path: 'src/main.c',
            value: 'int main(void) { broken = ; }',
            dirty: true
          },
          {
            tabId: 'hk64s8x.h',
            path: 'include/hk64s8x.h',
            value: '#define PA 0x10',
            dirty: false
          }
        ]
      },
      {
        writeProjectFile: async (_projectPath, filePath) => {
          events.push(`write:${filePath}`);
          return { ok: true, value: {} };
        },
        saveProject: async () => {
          events.push('save-project');
          return { ok: true, value: {} };
        },
        buildProject: async () => {
          events.push('build');
          return {
            ok: true,
            value: {
              success: false,
              transcript: ['Build failed'],
              artifacts: [],
              diagnostics: [],
              sourceMap: []
            }
          };
        }
      }
    );

    expect(events).toEqual(['write:src/main.c', 'save-project', 'build']);
    expect(result).toMatchObject({
      ok: true,
      savedTabIds: ['main.c'],
      build: {
        success: false
      }
    });
  });

  it('does not invoke the build when saving a dirty editor file fails', async () => {
    const events: string[] = [];
    const project = createDefaultProject('Blink');

    const result = await runProjectBuildWorkflow(
      {
        projectPath: 'D:/Projects/Blink/Blink.hkproj',
        project,
        editorFiles: [
          {
            tabId: 'main.c',
            path: 'src/main.c',
            value: 'int main(void) { return 0; }',
            dirty: true
          }
        ]
      },
      {
        writeProjectFile: async () => {
          events.push('write');
          return {
            ok: false,
            error: {
              code: 'PROJECT_FILE_WRITE_FAILED',
              message: 'Disk is read-only.'
            }
          };
        },
        saveProject: async () => {
          events.push('save-project');
          return { ok: true, value: {} };
        },
        buildProject: async () => {
          events.push('build');
          return {
            ok: true,
            value: {
              success: true,
              transcript: [],
              artifacts: [],
              diagnostics: [],
              sourceMap: []
            }
          };
        }
      }
    );

    expect(events).toEqual(['write']);
    expect(result).toEqual({
      ok: false,
      stage: 'save-file',
      code: 'PROJECT_FILE_WRITE_FAILED',
      message: 'Disk is read-only.',
      savedTabIds: []
    });
  });
});
