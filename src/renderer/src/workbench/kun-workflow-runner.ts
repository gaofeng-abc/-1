import type { HkProjectV2 } from '../../../shared/project-schema';
import type { KunWorkspaceMode } from './workbench-state';

type IpcResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string } };

export interface KunWorkflowProjectTargetApi {
  createProjectWithDialog?: (projectName: string) => Promise<IpcResult<{
    projectPath: string;
    project: HkProjectV2;
    diagnostics: unknown[];
  }>>;
}

export interface KunWorkflowProjectTargetRequest {
  mode: KunWorkspaceMode;
  currentProjectPath: string;
  currentProjectName: string;
  prompt: string;
  api: KunWorkflowProjectTargetApi;
}

export type KunWorkflowProjectTargetResult =
  | {
      ok: true;
      created: boolean;
      projectPath: string;
      projectName: string;
      project?: HkProjectV2;
      projectFiles?: HkProjectV2['files'];
    }
  | {
      ok: false;
      code: 'KUN_PROJECT_REQUIRED' | 'KUN_PROJECT_CREATE_UNAVAILABLE' | 'KUN_PROJECT_CREATE_FAILED';
      message: string;
    };

export async function resolveKunWorkflowProjectTarget(
  request: KunWorkflowProjectTargetRequest
): Promise<KunWorkflowProjectTargetResult> {
  if (request.mode === 'modify-project') {
    if (!request.currentProjectPath) {
      return {
        ok: false,
        code: 'KUN_PROJECT_REQUIRED',
        message: 'Open or create a .hkproj project before running Kun AI workflow.'
      };
    }

    return {
      ok: true,
      created: false,
      projectPath: request.currentProjectPath,
      projectName: request.currentProjectName
    };
  }

  if (!request.api.createProjectWithDialog) {
    return {
      ok: false,
      code: 'KUN_PROJECT_CREATE_UNAVAILABLE',
      message: 'Kun new-project workflow cannot create an IDE project in this runtime.'
    };
  }

  const projectName = inferKunProjectName(request.prompt);
  const result = await request.api.createProjectWithDialog(projectName);
  if (!result.ok) {
    return {
      ok: false,
      code: 'KUN_PROJECT_CREATE_FAILED',
      message: `${result.error.code}: ${result.error.message}`
    };
  }

  return {
    ok: true,
    created: true,
    projectPath: result.value.projectPath,
    projectName: result.value.project.name,
    project: result.value.project,
    projectFiles: result.value.project.files
  };
}

function inferKunProjectName(prompt: string): string {
  const words = prompt
    .split(/[^A-Za-z0-9]+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 3)
    .slice(0, 3);
  if (words.length === 0) return 'KunGeneratedProject';

  const name = words.map((word) => `${word[0].toUpperCase()}${word.slice(1)}`).join('');
  return /^[A-Za-z]/.test(name) ? name : `Kun${name}`;
}
