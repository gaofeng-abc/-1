import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDefaultProject } from '../shared/project-schema';
import { buildProject } from './build-service';
import {
  createBundledExampleProjectOnDisk,
  createProjectOnDisk,
  getBundledExampleProjects,
  loadProjectFromFile,
  saveProjectToFile
} from './project-service';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-project-'));
});

afterEach(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('project service', () => {
  it('saves a versioned .hkproj JSON file with stable formatting', async () => {
    const project = createDefaultProject('Blink');
    const projectPath = join(tempRoot, 'Blink.hkproj');

    const result = await saveProjectToFile(projectPath, project);
    const content = await readFile(projectPath, 'utf8');

    expect(result.projectPath).toBe(projectPath);
    expect(content).toContain('"version": 2');
    expect(content).toContain('"name": "Blink"');
    expect(content.endsWith('\n')).toBe(true);
  });

  it('loads and normalizes legacy project JSON from disk', async () => {
    const projectPath = join(tempRoot, 'Legacy.hkproj');
    await writeFile(
      projectPath,
      JSON.stringify({
        name: 'Legacy',
        files: ['main.asm', 'driver.c'],
        settings: {
          mcu_type: 'HK64S8102',
          macros: 'DEBUG=1;TRACE',
          simulator: 'hardware'
        }
      }),
      'utf8'
    );

    const result = await loadProjectFromFile(projectPath);

    expect(result.project.name).toBe('Legacy');
    expect(result.project.version).toBe(2);
    expect(result.project.target.mcu).toBe('HK64S8102');
    expect(result.project.files).toContainEqual({ path: 'driver.c', type: 'c', role: 'source' });
    expect(result.project.defines).toEqual({ DEBUG: '1', TRACE: '1' });
    expect(result.diagnostics).toContainEqual({
      level: 'info',
      code: 'PROJECT_MIGRATED',
      message: 'Legacy project was normalized to HK project schema version 2.'
    });
  });

  it('loads UTF-8 BOM project JSON written by Windows tools', async () => {
    const projectPath = join(tempRoot, 'Bom.hkproj');
    await writeFile(
      projectPath,
      `\uFEFF${JSON.stringify(createDefaultProject('BomProject'), null, 2)}`,
      'utf8'
    );

    const result = await loadProjectFromFile(projectPath);

    expect(result.project.name).toBe('BomProject');
    expect(result.project.version).toBe(2);
  });

  it('reports a structured diagnostic for invalid JSON', async () => {
    const projectPath = join(tempRoot, 'Broken.hkproj');
    await writeFile(projectPath, '{bad json', 'utf8');

    await expect(loadProjectFromFile(projectPath)).rejects.toMatchObject({
      code: 'PROJECT_JSON_INVALID',
      diagnostics: [
        {
          level: 'error',
          code: 'PROJECT_JSON_INVALID'
        }
      ]
    });
  });

  it('creates a minimal project folder that builds through the IDE SDK header', async () => {
    const result = await createProjectOnDisk(tempRoot, 'Blink');

    await expect(readFile(result.projectPath, 'utf8')).resolves.toContain('"name": "Blink"');
    const mainSource = await readFile(join(tempRoot, 'src', 'main.c'), 'utf8');
    expect(mainSource).toContain('void main(void)');
    expect(mainSource).not.toContain('return 0');
    expect(mainSource).toContain('PA_POE = 0x6C;');
    expect(mainSource).toContain('PB_POE = 0xFF;');
    expect(mainSource).toContain('PA_PIO = 0x64;');
    expect(mainSource).toContain('PA_PIO = 0x20;');
    await expect(readFile(join(tempRoot, 'include', 'hk64s8x.h'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT'
    });
    await expect(buildProject(result.projectPath)).resolves.toMatchObject({
      success: true,
      diagnostics: []
    });
  });

  it('persists the selected target chip for a new empty project', async () => {
    const result = await createProjectOnDisk(tempRoot, 'Target8102', 'HK64S8102');

    expect(result.project.target).toMatchObject({
      mcu: 'HK64S8102',
      package: 'QFN20',
      sramBytes: 512,
      mtpBytes: 2048
    });
  });

  it('exposes bundled C example projects for UI project-management tests', async () => {
    const examples = getBundledExampleProjects(process.cwd());

    expect(examples.map((example) => example.id)).toEqual([
      'blink-c',
      'struct_config_c',
      'hk64s103-t0-polling',
      'hk64s103-t0-interrupt',
      'hk64s103-seven-segment-scan'
    ]);
    await expect(loadProjectFromFile(examples[0].projectPath)).resolves.toMatchObject({
      project: {
        name: 'HK64S8x_Blink_C',
        files: expect.arrayContaining([
          { path: 'src/main.c', type: 'c', role: 'main' },
          { path: 'include/hk64s8x.h', type: 'header', role: 'include' }
        ])
      }
    });
    await expect(buildProject(examples[0].projectPath)).resolves.toMatchObject({
      success: true,
      diagnostics: []
    });
    for (const example of examples.slice(1)) {
      await expect(buildProject(example.projectPath)).resolves.toMatchObject({
        success: true,
        diagnostics: []
      });
    }
  });

  it('creates HK64S103 hardware acceptance examples through the project-open IPC service', async () => {
    for (const exampleId of [
      'hk64s103-t0-polling',
      'hk64s103-t0-interrupt',
      'hk64s103-seven-segment-scan'
    ]) {
      const created = await createBundledExampleProjectOnDisk(tempRoot, exampleId);

      expect(created.project.target.mcu).toBe('HK64S103');
      await expect(buildProject(created.projectPath)).resolves.toMatchObject({
        success: true,
        diagnostics: []
      });
    }
  });
});
