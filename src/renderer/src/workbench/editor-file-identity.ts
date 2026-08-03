export interface EditorFileIdentity {
  tabId: string;
  path: string;
}

export function createEditorTabId(filePath: string, projectPaths: string[] = []): string {
  const normalizedPath = normalizeEditorFilePath(filePath);
  const basename = getEditorTabLabel(normalizedPath);
  const matchingBasenames = projectPaths
    .map(normalizeEditorFilePath)
    .filter((candidate) => getEditorTabLabel(candidate).toLowerCase() === basename.toLowerCase());

  return matchingBasenames.length > 1 ? normalizedPath : basename;
}

export function findEditorTabIdByPath<T extends EditorFileIdentity>(
  editorFiles: Record<string, T>,
  filePath: string
): string | null {
  const normalizedPath = normalizeEditorFilePath(filePath).toLowerCase();
  const exactMatch = Object.values(editorFiles).find(
    (file) => normalizeEditorFilePath(file.path).toLowerCase() === normalizedPath
  );
  if (exactMatch) return exactMatch.tabId;

  const basename = getEditorTabLabel(normalizedPath).toLowerCase();
  const basenameMatches = Object.values(editorFiles).filter(
    (file) => getEditorTabLabel(file.path).toLowerCase() === basename
  );
  return basenameMatches.length === 1 ? basenameMatches[0].tabId : null;
}

export function getEditorTabLabel(filePath: string): string {
  const normalizedPath = normalizeEditorFilePath(filePath);
  return normalizedPath.split('/').at(-1) ?? normalizedPath;
}

export function normalizeEditorFilePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}
