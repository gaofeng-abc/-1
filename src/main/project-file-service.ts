import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import { stripUtf8Bom } from '../shared/text-encoding';

export interface ProjectTextFileResult {
  projectPath: string;
  filePath: string;
  absolutePath: string;
  content: string;
}

export class ProjectFileAccessError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ProjectFileAccessError';
    this.code = code;
  }
}

export async function readProjectTextFile(
  projectPath: string,
  filePath: string
): Promise<ProjectTextFileResult> {
  const absolutePath = resolveProjectFile(projectPath, filePath);
  return {
    projectPath,
    filePath: normalizeProjectPath(filePath),
    absolutePath,
    content: stripUtf8Bom(await readFile(absolutePath, 'utf8'))
  };
}

export async function writeProjectTextFile(
  projectPath: string,
  filePath: string,
  content: string
): Promise<ProjectTextFileResult> {
  const absolutePath = resolveProjectFile(projectPath, filePath);
  await mkdir(dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, content, 'utf8');

  return {
    projectPath,
    filePath: normalizeProjectPath(filePath),
    absolutePath,
    content
  };
}

export async function createProjectFolder(projectPath: string, folderPath: string): Promise<{ folderPath: string }> {
  const normalizedFolderPath = normalizeProjectPath(folderPath).replace(/\/+$/, '');
  await mkdir(resolveProjectEntry(projectPath, normalizedFolderPath), { recursive: true });
  return { folderPath: normalizedFolderPath };
}

export async function deleteProjectEntry(projectPath: string, entryPath: string): Promise<{ entryPath: string }> {
  const normalizedEntryPath = normalizeProjectPath(entryPath);
  await rm(resolveProjectEntry(projectPath, normalizedEntryPath), { recursive: true, force: true });
  return { entryPath: normalizedEntryPath };
}

function resolveProjectFile(projectPath: string, filePath: string): string {
  return resolveProjectEntry(projectPath, filePath);
}

function resolveProjectEntry(projectPath: string, entryPath: string): string {
  if (isAbsolute(entryPath)) {
    throw new ProjectFileAccessError(
      'PROJECT_FILE_ABSOLUTE_PATH',
      'Project file path must be relative to the project root.'
    );
  }

  const projectRoot = dirname(resolve(projectPath));
  const absolutePath = resolve(projectRoot, entryPath);
  const rootWithSeparator = projectRoot.endsWith(sep) ? projectRoot : `${projectRoot}${sep}`;

  if (absolutePath !== projectRoot && !absolutePath.startsWith(rootWithSeparator)) {
    throw new ProjectFileAccessError(
      'PROJECT_FILE_OUTSIDE_ROOT',
      `Project file path is outside the project root: ${entryPath}`
    );
  }

  return absolutePath;
}

function normalizeProjectPath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}
