import type { HkProjectV2 } from '../../../shared/project-schema';

interface ProjectBuildEditorFile {
  tabId: string;
  path: string;
  value: string;
  dirty: boolean;
}

interface WorkflowError {
  code: string;
  message: string;
}

type WorkflowIpcResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: WorkflowError };

interface ProjectBuildResult {
  success: boolean;
  transcript: string[];
  artifacts: Array<{ kind: string; path: string }>;
  diagnostics: Array<{
    severity: string;
    code: string;
    message: string;
    sourceName: string;
    line: number;
    column?: number;
  }>;
  sourceMap: Array<{
    address: number;
    sourceName: string;
    line: number;
    text: string;
    machineBytes: number[];
  }>;
}

interface ProjectBuildWorkflowApi {
  writeProjectFile: (
    projectPath: string,
    filePath: string,
    content: string
  ) => Promise<WorkflowIpcResult<unknown>>;
  saveProject: (
    projectPath: string,
    project: HkProjectV2
  ) => Promise<WorkflowIpcResult<unknown>>;
  buildProject: (
    projectPath: string,
    options?: { onlySourcePaths?: string[] }
  ) => Promise<WorkflowIpcResult<ProjectBuildResult>>;
}

export type ProjectBuildWorkflowResult =
  | {
      ok: true;
      savedTabIds: string[];
      build: ProjectBuildResult;
    }
  | {
      ok: false;
      stage: 'save-file' | 'save-project' | 'build';
      code: string;
      message: string;
      savedTabIds: string[];
    };

export async function runProjectBuildWorkflow(
  input: {
    projectPath: string;
    project: HkProjectV2;
    editorFiles: ProjectBuildEditorFile[];
    onlySourcePaths?: string[];
  },
  api: ProjectBuildWorkflowApi
): Promise<ProjectBuildWorkflowResult> {
  const savedTabIds: string[] = [];
  const dirtyFiles = input.onlySourcePaths
    ? input.editorFiles.filter(
        (candidate) =>
          candidate.dirty &&
          input.onlySourcePaths?.some(
            (path) => path.replace(/\\/g, '/') === candidate.path.replace(/\\/g, '/')
          )
      )
    : input.editorFiles.filter((candidate) => candidate.dirty);

  for (const file of dirtyFiles) {
    const saveResult = await api.writeProjectFile(input.projectPath, file.path, file.value);
    if (!saveResult.ok) {
      return {
        ok: false,
        stage: 'save-file',
        code: saveResult.error.code,
        message: saveResult.error.message,
        savedTabIds
      };
    }
    savedTabIds.push(file.tabId);
  }

  const projectSaveResult = await api.saveProject(input.projectPath, input.project);
  if (!projectSaveResult.ok) {
    return {
      ok: false,
      stage: 'save-project',
      code: projectSaveResult.error.code,
      message: projectSaveResult.error.message,
      savedTabIds
    };
  }

  const buildResult = await api.buildProject(
    input.projectPath,
    input.onlySourcePaths ? { onlySourcePaths: input.onlySourcePaths } : undefined
  );
  if (!buildResult.ok) {
    return {
      ok: false,
      stage: 'build',
      code: buildResult.error.code,
      message: buildResult.error.message,
      savedTabIds
    };
  }

  return {
    ok: true,
    savedTabIds,
    build: buildResult.value
  };
}
