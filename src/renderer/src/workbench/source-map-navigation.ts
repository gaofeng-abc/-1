import {
  createEditorTabId,
  findEditorTabIdByPath,
  normalizeEditorFilePath,
  type EditorFileIdentity
} from './editor-file-identity';

interface SourceMapNavigationInput<T extends EditorFileIdentity> {
  projectPath: string;
  sourceName: string;
  editorFiles: Record<string, T>;
  projectPaths: string[];
}

type SourceMapFileReadResult =
  | { ok: true; content: string }
  | { ok: false; code: string; message: string };

export type SourceMapEditorTargetResult =
  | {
      ok: true;
      tabId: string;
      file?: {
        tabId: string;
        path: string;
        language: 'c' | 'asm';
        value: string;
      };
    }
  | { ok: false; code: string; message: string };

export async function resolveSourceMapEditorTarget<T extends EditorFileIdentity>(
  input: SourceMapNavigationInput<T>,
  readProjectFile: (projectPath: string, sourceName: string) => Promise<SourceMapFileReadResult>
): Promise<SourceMapEditorTargetResult> {
  const openTabId = findEditorTabIdByPath(input.editorFiles, input.sourceName);
  if (openTabId) return { ok: true, tabId: openTabId };

  const readResult = await readProjectFile(input.projectPath, input.sourceName);
  if (!readResult.ok) return readResult;

  const normalizedPath = normalizeEditorFilePath(input.sourceName);
  const tabId = createEditorTabId(normalizedPath, [...input.projectPaths, normalizedPath]);

  return {
    ok: true,
    tabId,
    file: {
      tabId,
      path: normalizedPath,
      language: isAsmSource(normalizedPath) ? 'asm' : 'c',
      value: readResult.content
    }
  };
}

function isAsmSource(sourceName: string): boolean {
  const lower = sourceName.toLowerCase();
  return lower.endsWith('.asm') || lower.endsWith('.s') || lower.endsWith('.inc');
}
