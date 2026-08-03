import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProjectOnDisk } from './project-service';
import {
  createProjectFolder,
  deleteProjectEntry,
  ProjectFileAccessError,
  readProjectTextFile,
  writeProjectTextFile
} from './project-file-service';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-file-'));
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('project file service', () => {
  it('reads a UTF-8 text file inside the project root', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Blink');

    const result = await readProjectTextFile(created.projectPath, 'src/main.c');

    expect(result.projectPath).toBe(created.projectPath);
    expect(result.filePath).toBe('src/main.c');
    expect(result.content).toContain('#include "hk64s8x.h"');
    expect(result.content).toContain('void main(void)');
    expect(result.content).not.toContain('LedConfig');
  });

  it('strips a UTF-8 BOM when reading project text files for the editor', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Blink');
    await writeFile(join(tempRoot, 'src', 'bom.c'), '\uFEFFint main(void) { return 0; }\n', 'utf8');

    const result = await readProjectTextFile(created.projectPath, 'src/bom.c');

    expect(result.content.startsWith('\uFEFF')).toBe(false);
    expect(result.content).toBe('int main(void) { return 0; }\n');
  });

  it('writes a UTF-8 text file inside the project root', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Blink');

    await writeProjectTextFile(created.projectPath, 'src/main.c', 'int main(void) { return 0; }\n');

    await expect(readFile(join(tempRoot, 'src', 'main.c'), 'utf8')).resolves.toBe(
      'int main(void) { return 0; }\n'
    );
  });

  it('creates missing parent directories for project-relative writes', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Blink');

    await writeProjectTextFile(created.projectPath, 'src/generated/init.c', 'void init(void) {}\n');

    await expect(readFile(join(tempRoot, 'src', 'generated', 'init.c'), 'utf8')).resolves.toContain('init');
  });

  it('rejects path traversal outside the project root', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Blink');
    await writeFile(join(tempRoot, '..', 'outside.txt'), 'outside', 'utf8');

    await expect(readProjectTextFile(created.projectPath, '../outside.txt')).rejects.toBeInstanceOf(
      ProjectFileAccessError
    );
    await expect(writeProjectTextFile(created.projectPath, '../outside.txt', 'bad')).rejects.toMatchObject({
      code: 'PROJECT_FILE_OUTSIDE_ROOT'
    });
  });

  it('creates and deletes project folders inside the project root', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Blink');

    await expect(createProjectFolder(created.projectPath, 'src/generated')).resolves.toEqual({
      folderPath: 'src/generated'
    });
    await writeProjectTextFile(created.projectPath, 'src/generated/module.c', 'void module_init(void) {}\n');

    await expect(deleteProjectEntry(created.projectPath, 'src/generated')).resolves.toEqual({
      entryPath: 'src/generated'
    });
    await expect(readProjectTextFile(created.projectPath, 'src/generated/module.c')).rejects.toThrow();
  });
});
