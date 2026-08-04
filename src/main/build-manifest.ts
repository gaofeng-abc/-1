import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, normalize, relative } from 'node:path';
import type { HkProjectV2 } from '../shared/project-schema';
import { loadSdkHeaderInclude } from './sdk-header-service';

export interface ProjectBuildManifest {
  version: 1;
  projectName: string;
  targetMcu: string;
  inputFingerprint: string;
  builtAt: string;
  /** Relative path to the single project-level image used for download. */
  finalBinPath?: string;
}

export function getProjectBuildManifestPath(projectPath: string, project: HkProjectV2): string {
  return join(dirname(projectPath), project.build.buildPath, `${project.name}.build-manifest.json`);
}

export async function createProjectInputFingerprint(
  projectPath: string,
  project: HkProjectV2
): Promise<string> {
  const projectRoot = dirname(projectPath);
  const hash = createHash('sha256');
  const buildInputs = {
    version: project.version,
    name: project.name,
    target: project.target,
    files: project.files,
    includePaths: project.includePaths,
    defines: project.defines,
    build: project.build
  };

  hash.update(JSON.stringify(buildInputs));

  const inputPaths = new Set(
    project.files
      .filter((file) => file.type === 'c' || file.type === 'asm' || file.type === 'header')
      .map((file) => normalizeProjectPath(file.path))
  );

  for (const includePath of project.includePaths) {
    for (const filePath of await listFilesRecursively(join(projectRoot, includePath))) {
      inputPaths.add(normalizeProjectPath(relative(projectRoot, filePath)));
    }
  }

  const sdkHeaderInclude = await loadSdkHeaderInclude(project.target.mcu);
  for (const input of sdkHeaderInclude.fingerprintInputs) {
    hash.update(`\0sdk\0${input.sourceName}\0`);
    hash.update(input.source);
  }

  for (const inputPath of [...inputPaths].sort()) {
    hash.update(`\0${inputPath}\0`);
    try {
      hash.update(await readFile(join(projectRoot, inputPath)));
    } catch {
      hash.update('<missing>');
    }
  }

  return hash.digest('hex');
}

export async function readProjectBuildManifest(
  projectPath: string,
  project: HkProjectV2
): Promise<ProjectBuildManifest | null> {
  try {
    const raw = await readFile(getProjectBuildManifestPath(projectPath, project), 'utf8');
    const manifest = JSON.parse(raw) as Partial<ProjectBuildManifest>;
    if (
      manifest.version !== 1 ||
      typeof manifest.projectName !== 'string' ||
      typeof manifest.targetMcu !== 'string' ||
      typeof manifest.inputFingerprint !== 'string' ||
      typeof manifest.builtAt !== 'string'
    ) {
      return null;
    }
    return manifest as ProjectBuildManifest;
  } catch {
    return null;
  }
}

async function listFilesRecursively(directoryPath: string): Promise<string[]> {
  try {
    const entries = await readdir(directoryPath, { withFileTypes: true });
    const files: string[] = [];

    for (const entry of entries) {
      const entryPath = join(directoryPath, entry.name);
      if (entry.isDirectory()) {
        files.push(...await listFilesRecursively(entryPath));
      } else if (entry.isFile()) {
        files.push(entryPath);
      }
    }

    return files;
  } catch {
    return [];
  }
}

function normalizeProjectPath(value: string): string {
  return normalize(value).replace(/\\/g, '/');
}
