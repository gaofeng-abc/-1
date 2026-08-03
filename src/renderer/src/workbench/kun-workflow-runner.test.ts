import { describe, expect, it, vi } from 'vitest';
import { createDefaultProject } from '../../../shared/project-schema';
import { resolveKunWorkflowProjectTarget } from './kun-workflow-runner';

describe('Kun workflow runner', () => {
  it('uses the current project for modify-project mode', async () => {
    const result = await resolveKunWorkflowProjectTarget({
      mode: 'modify-project',
      currentProjectPath: 'D:/Project/Demo/Demo.hkproj',
      currentProjectName: 'Demo',
      prompt: 'Change timer code.',
      api: {}
    });

    expect(result).toMatchObject({
      ok: true,
      created: false,
      projectPath: 'D:/Project/Demo/Demo.hkproj',
      projectName: 'Demo'
    });
  });

  it('requires an open project for modify-project mode', async () => {
    const result = await resolveKunWorkflowProjectTarget({
      mode: 'modify-project',
      currentProjectPath: '',
      currentProjectName: 'Demo',
      prompt: 'Change timer code.',
      api: {}
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_PROJECT_REQUIRED'
    });
  });

  it('creates a new IDE project for new-project mode before Kun runs', async () => {
    const project = createDefaultProject('KunGeneratedProject');
    const createProjectWithDialog = vi.fn(async () => ({
      ok: true as const,
      value: {
        projectPath: 'D:/Project/KunGeneratedProject/KunGeneratedProject.hkproj',
        project,
        diagnostics: []
      }
    }));

    const result = await resolveKunWorkflowProjectTarget({
      mode: 'new-project',
      currentProjectPath: 'D:/Project/Old/Old.hkproj',
      currentProjectName: 'Old',
      prompt: 'Create a UART logger firmware.',
      api: { createProjectWithDialog }
    });

    expect(createProjectWithDialog).toHaveBeenCalledWith('CreateUARTLogger');
    expect(result).toMatchObject({
      ok: true,
      created: true,
      projectPath: 'D:/Project/KunGeneratedProject/KunGeneratedProject.hkproj',
      projectName: 'KunGeneratedProject'
    });
  });

  it('returns a workflow failure when new-project creation is unavailable', async () => {
    const result = await resolveKunWorkflowProjectTarget({
      mode: 'new-project',
      currentProjectPath: '',
      currentProjectName: 'Demo',
      prompt: 'Create firmware.',
      api: {}
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'KUN_PROJECT_CREATE_UNAVAILABLE'
    });
  });
});
