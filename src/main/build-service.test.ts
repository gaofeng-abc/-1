import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProjectOnDisk, loadProjectFromFile, saveProjectToFile } from './project-service';
import { buildProject } from './build-service';
import { configureSdkHeaderService, saveSdkHeaderPath } from './sdk-header-service';

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-build-'));
  configureSdkHeaderService({ userDataPath: '' });
});

afterEach(async () => {
  configureSdkHeaderService({ userDataPath: '' });
  await rm(tempRoot, { recursive: true, force: true });
});

describe('build service', () => {
  it('resolves the configured hk64s8x.h path for every C source before project copies', async () => {
    configureSdkHeaderService({ userDataPath: tempRoot });
    const sharedHeaderPath = join(tempRoot, 'hk64s8x.h');
    await writeFile(sharedHeaderPath, '#define BOARD_LEVEL 0x2A\n', 'utf8');
    await saveSdkHeaderPath(sharedHeaderPath);

    const created = await createProjectOnDisk(tempRoot, 'ExternalHeader');
    await mkdir(join(tempRoot, 'include'), { recursive: true });
    await writeFile(join(tempRoot, 'include', 'hk64s8x.h'), '#define BOARD_LEVEL 0x11\n', 'utf8');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      '#include "hk64s8x.h"\nvoid main(void) { PA = BOARD_LEVEL; }\n',
      'utf8'
    );
    await writeFile(
      join(tempRoot, 'src', 'helper.c'),
      '#include "hk64s8x.h"\nvoid helper(void) { PA = BOARD_LEVEL; }\n',
      'utf8'
    );
    const loaded = await loadProjectFromFile(created.projectPath);
    loaded.project.files.push({ path: 'src/helper.c', type: 'c', role: 'source' });
    await saveProjectToFile(created.projectPath, loaded.project);

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    expect(result.diagnostics.filter((diagnostic) => diagnostic.code === 'C_INCLUDE_NOT_FOUND')).toEqual([]);
    await expect(readFile(join(tempRoot, 'build', 'main.asm'), 'utf8')).resolves.toContain('MOV A, #0x2A');
    await expect(readFile(join(tempRoot, 'build', 'helper.asm'), 'utf8')).resolves.toContain('MOV A, #0x2A');
  });

  it('rejects non-SDK files as the shared header selection', async () => {
    configureSdkHeaderService({ userDataPath: tempRoot });

    await expect(saveSdkHeaderPath(join(tempRoot, 'board.h'))).rejects.toThrow('hk64s8x.h');
  });

  it('fails the build instead of silently falling back when the configured shared header disappears', async () => {
    configureSdkHeaderService({ userDataPath: tempRoot });
    const sharedHeaderPath = join(tempRoot, 'hk64s8x.h');
    await writeFile(sharedHeaderPath, '#define BOARD_LEVEL 0x2A\n', 'utf8');
    await saveSdkHeaderPath(sharedHeaderPath);
    await rm(sharedHeaderPath);

    const created = await createProjectOnDisk(tempRoot, 'MissingExternalHeader');
    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(false);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({
      code: 'SDK_HEADER_INVALID',
      sourceName: 'hk64s8x.h'
    }));
    expect(result.transcript).toContain('Build failed: 1 error(s), 0 warning(s)');
  });

  it('provides a target-specific macro through the built-in shared header', async () => {
    const created = await createProjectOnDisk(tempRoot, 'TargetHeader', 'HK64S8101');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      '#include "hk64s8x.h"\nint main(void) { uint8_t value = HK_BIT0; PA = value; PA = HK64S8X_TARGET_HK64S8101; while (1) { PA = 0; } }\n',
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    await expect(readFile(join(tempRoot, 'build', 'main.asm'), 'utf8')).resolves.toContain('MOV A, #0x01');
  });

  it('builds C sources into HK ASM and text artifacts', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Blink');

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    expect(result.transcript.some((line) => /^Program Size: Code=\d+ RO-data=\d+ RW-data=\d+ ZI-data=\d+$/.test(line))).toBe(
      true
    );
    const sizeLine = result.transcript.find((line) => line.startsWith('Program Size:')) ?? '';
    expect(sizeLine).not.toContain('Code=27024');
    const codeMatch = /Code=(\d+)/.exec(sizeLine);
    expect(Number(codeMatch?.[1] ?? 0)).toBeGreaterThan(0);
    expect(result.artifacts.map((artifact) => artifact.kind)).toEqual([
      'asm',
      'bin',
      'hex',
      'map',
      'lst',
      'sym',
      'sourcemap',
      'asm',
      'bin',
      'hex',
      'map',
      'lst',
      'sym',
      'sourcemap',
      'manifest'
    ]);
    await expect(readFile(join(tempRoot, 'build', 'main.asm'), 'utf8')).resolves.toContain(
      '; HK64S8x C frontend stage 1'
    );
    await expect(readFile(join(tempRoot, 'build', 'main.hex'), 'utf8')).resolves.toContain(':00000001FF');
    await expect(readFile(join(tempRoot, 'build', 'main.bin'))).resolves.toBeInstanceOf(Buffer);
    const mapText = await readFile(join(tempRoot, 'build', 'main.map'), 'utf8');
    expect(mapText).toContain('[Variables]');
    expect(mapText).toContain('[Registers]');
    expect(mapText).toContain('[Labels]');
    expect(mapText).toContain('[Code Range]');
    expect(mapText).toContain('[Data Range]');
    expect(mapText).toContain('[Overflow Notes]');
    expect(mapText).toContain('PA SFR 0x0032 size=1');
    expect(mapText).toContain('main LABEL 0x0000');
    const listText = await readFile(join(tempRoot, 'build', 'main.lst'), 'utf8');
    expect(listText).toContain('Generated from src/main.c');
    expect(listText).toContain('Source Line');
    expect(listText).toContain('addr=0x');
    expect(listText).toContain('bytes=');
    await expect(readFile(join(tempRoot, 'build', 'main.sym'), 'utf8')).resolves.toContain(
      'main=0x0000'
    );
    await expect(readFile(join(tempRoot, 'build', 'main.sourcemap.json'), 'utf8')).resolves.toContain(
      '"asmSourceName": "build/main.asm"'
    );
    await expect(readFile(join(tempRoot, 'build', 'Blink.sourcemap.json'), 'utf8')).resolves.toContain(
      '"symbolRefs"'
    );
    await expect(readFile(join(tempRoot, 'build', 'Blink.build-manifest.json'), 'utf8')).resolves.toContain(
      '"inputFingerprint"'
    );
  });

  it('applies generated C optimization and distinguishes strict warning levels', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Optimization');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `#include "hk64s8x.h"
unsigned char value;

int main(void) {
    value = 0;
    while (1) {
        value = value;
        value = 0;
    }
}
`,
      'utf8'
    );

    const baseline = await buildProject(created.projectPath);
    const baselineBinary = await readFile(join(tempRoot, 'build', 'main.bin'));
    expect(baseline.success).toBe(true);
    expect(baseline.diagnostics.some((diagnostic) => diagnostic.code === 'C_SELF_ASSIGNMENT')).toBe(false);

    const project = (await loadProjectFromFile(created.projectPath)).project;
    project.build.optimization = 'size';
    project.build.warningLevel = 'all';
    await saveProjectToFile(created.projectPath, project);
    const optimized = await buildProject(created.projectPath);
    const optimizedBinary = await readFile(join(tempRoot, 'build', 'main.bin'));
    const optimizedAsm = await readFile(join(tempRoot, 'build', 'main.asm'), 'utf8');

    expect(optimized.success).toBe(true);
    expect(optimizedBinary.byteLength).toBeLessThan(baselineBinary.byteLength);
    expect(optimizedAsm).toContain('CLR value');
    expect(optimized.transcript.some((line) =>
      line.startsWith('Optimization (size):') && line.includes('folded zero store to CLR')
    )).toBe(true);
    expect(optimized.diagnostics).toContainEqual(expect.objectContaining({ code: 'C_SELF_ASSIGNMENT' }));

    project.build.warningLevel = 'none';
    await saveProjectToFile(created.projectPath, project);
    const warningsHidden = await buildProject(created.projectPath);
    expect(warningsHidden.diagnostics.some((diagnostic) => diagnostic.code === 'C_SELF_ASSIGNMENT')).toBe(false);
  });

  it('uses project output settings to select generated artifacts', async () => {
    const created = await createProjectOnDisk(tempRoot, 'MinimalOutput');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          build: {
            ...created.project.build,
            outputFormat: 'BIN',
            generateListFile: false,
            generateSymbolTable: false,
            outputFiles: {
              ...created.project.build.outputFiles,
              asm: false,
              hex: false,
              map: false,
              lst: false
            }
          }
        },
        null,
        2
      ),
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    expect(result.artifacts.map((artifact) => artifact.kind)).toEqual([
      'bin',
      'sourcemap',
      'bin',
      'sourcemap',
      'manifest'
    ]);
    await expect(readFile(join(tempRoot, 'build', 'main.bin'))).resolves.toBeInstanceOf(Buffer);
    await expect(readFile(join(tempRoot, 'build', 'main.hex'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('separates initialized RW-data from zero-initialized ZI-data in Program Size', async () => {
    const created = await createProjectOnDisk(tempRoot, 'DataSizes');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `unsigned char seeded = 1;
unsigned char zero = 0;
unsigned char pending;
unsigned char table[3] = { 1, 2 };

int main(void) {
    PA = seeded;
    return 0;
}
`,
      'utf8'
    );

    const result = await buildProject(created.projectPath);
    const sizeLine = result.transcript.find((line) => line.startsWith('Program Size:')) ?? '';

    expect(result.success).toBe(true);
    expect(sizeLine).toMatch(/RW-data=3\b/);
    expect(sizeLine).toMatch(/ZI-data=3\b/);
  });

  it('reports target MTP SRAM and SFR capacity overflow before treating output as successful', async () => {
    const created = await createProjectOnDisk(tempRoot, 'CapacityOverflow');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          target: {
            ...created.project.target,
            mtpBytes: 1,
            sramBytes: 1,
            sfrBytes: 0x11
          }
        },
        null,
        2
      ),
      'utf8'
    );
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `unsigned char first;
unsigned char second;

int main(void) {
    PA_POE = 1;
    PA = first;
    return 0;
}
`,
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(false);
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: 'BUILD_MTP_CAPACITY' }));
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: 'BUILD_SRAM_CAPACITY' }));
    expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: 'BUILD_SFR_CAPACITY' }));
  });

  it('writes C source to ASM to MTP mappings for C builds', async () => {
    const created = await createProjectOnDisk(tempRoot, 'MappedBlink');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `struct LedConfig {
    unsigned char port;
    unsigned char pin;
    unsigned int period;
};

struct LedConfig led;

int main(void) {
    led.port = 1;
    led.pin = 3;
    PA = led.pin;
}
`,
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    expect(result.sourceMap).toContainEqual(
      expect.objectContaining({
        sourceName: 'src/main.c',
        line: 10,
        text: 'MOV A, #0x01',
        asmSourceName: 'build/main.asm',
        asmText: 'MOV A,#0x01',
        machineBytes: [0x72, 0x01],
        diagnosticRefs: [],
        symbolRefs: [
          {
            name: 'led',
            kind: 'variable',
            sourceName: 'src/main.c',
            line: 10,
            address: 0x80,
            size: 4,
            typeName: 'LedConfig'
          }
        ]
      })
    );
    const sourceMap = JSON.parse(await readFile(join(tempRoot, 'build', 'main.sourcemap.json'), 'utf8')) as Array<{
      address: number;
      sourceName: string;
      line: number;
      text: string;
      asmSourceName: string;
      asmLine: number;
      asmText: string;
    }>;
    expect(sourceMap).toContainEqual(
      expect.objectContaining({
        address: expect.any(Number),
        sourceName: 'src/main.c',
        line: 10,
        text: 'MOV A, #0x01',
        asmSourceName: 'build/main.asm',
        asmLine: expect.any(Number),
        asmText: 'MOV A,#0x01',
        machineBytes: [0x72, 0x01],
        diagnosticRefs: [],
        symbolRefs: [
          {
            name: 'led',
            kind: 'variable',
            sourceName: 'src/main.c',
            line: 10,
            address: 0x80,
            size: 4,
            typeName: 'LedConfig'
          }
        ]
      })
    );
    expect(sourceMap).toContainEqual(
      expect.objectContaining({
        address: expect.any(Number),
        sourceName: 'build/main.asm',
        line: expect.any(Number),
        text: 'JMP __c_main_exit',
        machineBytes: [0xc0, expect.any(Number)],
        diagnosticRefs: [],
        symbolRefs: []
      })
    );
    const projectSourceMap = JSON.parse(await readFile(join(tempRoot, 'build', 'MappedBlink.sourcemap.json'), 'utf8')) as Array<{
      sourceName: string;
      line: number;
      symbolRefs: Array<{ name: string }>;
    }>;
    expect(projectSourceMap).toEqual(result.sourceMap);
    expect(result.artifacts).toContainEqual({
      kind: 'sourcemap',
      path: join(tempRoot, 'build', 'MappedBlink.sourcemap.json')
    });
  });

  it('maps C source lines through generated ASM lines to machine addresses', async () => {
    const created = await createProjectOnDisk(tempRoot, 'MappedAddress');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `int main(void) {
    PA = 0x55;
    return 0;
}
`,
      'utf8'
    );

    const result = await buildProject(created.projectPath);
    const mappedWrite = result.sourceMap.find((entry) => entry.sourceName === 'src/main.c' && entry.line === 2);

    expect(result.success).toBe(true);
    expect(mappedWrite).toEqual(
      expect.objectContaining({
        sourceName: 'src/main.c',
        line: 2,
        text: 'MOV A, #0x55',
        asmSourceName: 'build/main.asm',
        asmLine: expect.any(Number),
        asmText: 'MOV A,#0x55',
        address: expect.any(Number),
        machineBytes: [0x72, 0x55]
      })
    );
  });

  it('assembles ASM-only sources into BIN and HEX artifacts', async () => {
    const created = await createProjectOnDisk(tempRoot, 'AsmOnly');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          files: [{ path: 'src/startup.asm', type: 'asm', role: 'startup' }]
        },
        null,
        2
      ),
      'utf8'
    );
    await writeFile(join(tempRoot, 'src', 'startup.asm'), 'ORG 0\nNOP\nRET\nEND\n', 'utf8');

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    expect(result.artifacts.map((artifact) => artifact.kind)).toContain('sourcemap');
    await expect(readFile(join(tempRoot, 'build', 'startup.bin'))).resolves.toEqual(
      Buffer.from([0x00, 0x00, 0x00, 0xa0])
    );
    await expect(readFile(join(tempRoot, 'build', 'startup.hex'), 'utf8')).resolves.toContain(
      ':01000300A05C'
    );
    await expect(readFile(join(tempRoot, 'build', 'startup.sourcemap.json'), 'utf8')).resolves.toContain(
      '"sourceName": "src/startup.asm"'
    );
  });

  it('attaches ASM label and EQU symbol references to matching mapping rows', async () => {
    const created = await createProjectOnDisk(tempRoot, 'AsmSymbols');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          files: [{ path: 'src/startup.asm', type: 'asm', role: 'startup' }]
        },
        null,
        2
      ),
      'utf8'
    );
    await writeFile(
      join(tempRoot, 'src', 'startup.asm'),
      'VALUE EQU 0x12\nORG 0\nstart:\nOR A,#VALUE\nJMP start\nEND\n',
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    expect(result.sourceMap).toContainEqual(
      expect.objectContaining({
        sourceName: 'src/startup.asm',
        line: 4,
        symbolRefs: [
          {
            name: 'VALUE',
            kind: 'equ',
            sourceName: 'src/startup.asm',
            line: 1
          }
        ]
      })
    );
    expect(result.sourceMap).toContainEqual(
      expect.objectContaining({
        sourceName: 'src/startup.asm',
        line: 5,
        symbolRefs: [
          {
            name: 'start',
            kind: 'label',
            sourceName: 'src/startup.asm',
            line: 3
          }
        ]
      })
    );
  });

  it('resolves ASM INCLUDE files relative to the source file during build', async () => {
    const created = await createProjectOnDisk(tempRoot, 'AsmInclude');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          files: [{ path: 'src/startup.asm', type: 'asm', role: 'startup' }]
        },
        null,
        2
      ),
      'utf8'
    );
    await writeFile(join(tempRoot, 'src', 'defs.inc'), 'VALUE EQU 0x12\nNOP\nOR A,#VALUE\n', 'utf8');
    await writeFile(join(tempRoot, 'src', 'startup.asm'), 'ORG 0\nINCLUDE "defs.inc"\nRET\nEND\n', 'utf8');

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    await expect(readFile(join(tempRoot, 'build', 'startup.bin'))).resolves.toEqual(
      Buffer.from([0x00, 0x00, 0x12, 0x40, 0x00, 0xa0])
    );
    await expect(readFile(join(tempRoot, 'build', 'startup.sourcemap.json'), 'utf8')).resolves.toContain(
      '"sourceName": "src/defs.inc"'
    );
  });

  it('attaches ASM symbol references to definitions from INCLUDE files', async () => {
    const created = await createProjectOnDisk(tempRoot, 'AsmIncludeSymbols');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          files: [{ path: 'src/startup.asm', type: 'asm', role: 'startup' }]
        },
        null,
        2
      ),
      'utf8'
    );
    await writeFile(join(tempRoot, 'src', 'defs.inc'), 'VALUE EQU 0x12\n', 'utf8');
    await writeFile(join(tempRoot, 'src', 'startup.asm'), 'ORG 0\nINCLUDE "defs.inc"\nOR A,#VALUE\nEND\n', 'utf8');

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    expect(result.sourceMap).toContainEqual(
      expect.objectContaining({
        sourceName: 'src/startup.asm',
        line: 3,
        symbolRefs: [
          {
            name: 'VALUE',
            kind: 'equ',
            sourceName: 'src/defs.inc',
            line: 1
          }
        ]
      })
    );
  });

  it('resolves ASM INCLUDE files from project include paths during build', async () => {
    const created = await createProjectOnDisk(tempRoot, 'AsmIncludePath');
    await mkdir(join(tempRoot, 'include'), { recursive: true });
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          files: [{ path: 'src/startup.asm', type: 'asm', role: 'startup' }],
          includePaths: ['include']
        },
        null,
        2
      ),
      'utf8'
    );
    await writeFile(join(tempRoot, 'include', 'defs.inc'), 'VALUE EQU 0x34\nOR A,#VALUE\n', 'utf8');
    await writeFile(join(tempRoot, 'src', 'startup.asm'), 'ORG 0\nINCLUDE "defs.inc"\nRET\nEND\n', 'utf8');

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    await expect(readFile(join(tempRoot, 'build', 'startup.bin'))).resolves.toEqual(
      Buffer.from([0x34, 0x40, 0x00, 0xa0])
    );
  });

  it('fails ASM builds that exceed the selected MCU code range', async () => {
    const created = await createProjectOnDisk(tempRoot, 'AsmOverflow');
    await writeFile(
      created.projectPath,
      JSON.stringify(
        {
          ...created.project,
          target: { series: 'HK64S8', mcu: 'HK64S8101' },
          files: [{ path: 'src/startup.asm', type: 'asm', role: 'startup' }]
        },
        null,
        2
      ),
      'utf8'
    );
    await writeFile(join(tempRoot, 'src', 'startup.asm'), 'ORG 0x03FF\nNOP\nRET\nEND\n', 'utf8');

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(false);
    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'ASM_CODE_ADDRESS_RANGE',
      message: 'Instruction at MTP word address 0x0400 is outside code range 0x0000..0x03FF.',
      sourceName: 'src/startup.asm',
      line: 3,
      column: 1
    });
  });

  it('fails the build when the C frontend reports errors', async () => {
    const created = await createProjectOnDisk(tempRoot, 'Broken');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `struct LedConfig { unsigned char pin; };
       struct LedConfig led;
       int main(void) { led.mode = 1; }`,
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(false);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'C_STRUCT_MEMBER_UNKNOWN',
        sourceName: 'src/main.c'
      })
    );
    await expect(readFile(join(tempRoot, 'build', 'Broken.build-manifest.json'), 'utf8')).rejects.toThrow();
  });

  it('clears generated outputs after a failed full rebuild', async () => {
    const created = await createProjectOnDisk(tempRoot, 'FailedRebuild');
    const firstBuild = await buildProject(created.projectPath);

    expect(firstBuild.success).toBe(true);
    await expect(readFile(join(tempRoot, 'build', 'FailedRebuild.bin'))).resolves.toBeInstanceOf(Buffer);
    await expect(readFile(join(tempRoot, 'build', 'FailedRebuild.build-manifest.json'), 'utf8')).resolves.toContain(
      'inputFingerprint'
    );

    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `struct LedConfig { unsigned char pin; };
struct LedConfig led;
int main(void) {
    led.mode = 1;
}
`,
      'utf8'
    );

    const failedBuild = await buildProject(created.projectPath);

    expect(failedBuild.success).toBe(false);
    expect(failedBuild.artifacts).toEqual([]);
    expect(failedBuild.transcript).toContain('Generated build outputs were cleared because the build failed.');
    await expect(readFile(join(tempRoot, 'build', 'FailedRebuild.bin'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(join(tempRoot, 'build', 'main.bin'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(join(tempRoot, 'build', 'FailedRebuild.build-manifest.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT'
    });
  });

  it('keeps the verified project image during a failed partial compile', async () => {
    const created = await createProjectOnDisk(tempRoot, 'FailedPartial');
    const firstBuild = await buildProject(created.projectPath);
    const verifiedImage = await readFile(join(tempRoot, 'build', 'FailedPartial.bin'));

    expect(firstBuild.success).toBe(true);
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `int main(void) {
    missing_symbol = 1;
}
`,
      'utf8'
    );

    const failedBuild = await buildProject(created.projectPath, { onlySourcePaths: ['src/main.c'] });

    expect(failedBuild.success).toBe(false);
    await expect(readFile(join(tempRoot, 'build', 'FailedPartial.bin'))).resolves.toEqual(verifiedImage);
    await expect(readFile(join(tempRoot, 'build', 'main.bin'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(join(tempRoot, 'build', 'FailedPartial.build-manifest.json'), 'utf8')).resolves.toContain(
      'inputFingerprint'
    );
  });

  it('builds C sources that start with a UTF-8 BOM', async () => {
    const created = await createProjectOnDisk(tempRoot, 'BomSource');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `\uFEFF#include "hk64s8x.h"
int main(void) {
    PA = 1;
    return 0;
}
`,
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    expect(result.diagnostics).toEqual([]);
  });

  it('compiles only the selected source when onlySourcePaths is provided', async () => {
    const created = await createProjectOnDisk(tempRoot, 'PartialCompile');
    await writeFile(
      join(tempRoot, 'src', 'helper.c'),
      'void helper(void) { PA = 2; }',
      'utf8'
    );
    const loaded = await loadProjectFromFile(created.projectPath);
    loaded.project.files.push({ path: 'src/helper.c', type: 'c', role: 'source' });
    await saveProjectToFile(created.projectPath, loaded.project);
    await buildProject(created.projectPath);
    const verifiedProjectImage = await readFile(join(tempRoot, 'build', 'PartialCompile.bin'));

    const result = await buildProject(created.projectPath, {
      onlySourcePaths: ['src/main.c']
    });

    expect(result.success).toBe(true);
    expect(result.transcript[0]).toContain('Compiling selected file(s)');
    expect(result.artifacts.some((artifact) => artifact.path.includes('main'))).toBe(true);
    await expect(readFile(join(tempRoot, 'build', 'PartialCompile.bin'))).resolves.toEqual(verifiedProjectImage);
  });

  it('links multiple C/ASM sources into one project image and allocates separate data ranges', async () => {
    const created = await createProjectOnDisk(tempRoot, 'MultiUnit');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `unsigned char mainValue = 1;
void main(void) {
    PA = mainValue;
    while (1) {
    }
}
`,
      'utf8'
    );
    await writeFile(
      join(tempRoot, 'src', 'helper.c'),
      `unsigned char helperValue = 2;
void helper(void) {
    PA = helperValue;
}
`,
      'utf8'
    );
    await writeFile(join(tempRoot, 'src', 'tail.asm'), 'ORG 0\nNOP\nRET\nEND\n', 'utf8');
    const loaded = await loadProjectFromFile(created.projectPath);
    loaded.project.files.push(
      { path: 'src/helper.c', type: 'c', role: 'source' },
      { path: 'src/tail.asm', type: 'asm', role: 'source' }
    );
    await saveProjectToFile(created.projectPath, loaded.project);

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    const finalBin = await readFile(join(tempRoot, 'build', 'MultiUnit.bin'));
    const mainBin = await readFile(join(tempRoot, 'build', 'main.bin'));
    const helperAsm = await readFile(join(tempRoot, 'build', 'helper.asm'), 'utf8');
    const finalAsm = await readFile(join(tempRoot, 'build', 'MultiUnit.asm'), 'utf8');
    const manifest = JSON.parse(await readFile(join(tempRoot, 'build', 'MultiUnit.build-manifest.json'), 'utf8')) as {
      finalBinPath?: string;
    };

    expect(finalBin.length).toBeGreaterThan(mainBin.length);
    expect(finalAsm).toContain('Linked source: src/main.c');
    expect(finalAsm).toContain('Linked source: src/helper.c');
    expect(helperAsm).toContain('helperValue EQU 0x0081');
    expect(manifest.finalBinPath).toBe('build/MultiUnit.bin');
    expect(result.sourceMap.some((entry) => entry.sourceName === 'src/helper.c' && entry.address > 0)).toBe(true);
  });

  it('resolves a C call into a helper function from another C source', async () => {
    const created = await createProjectOnDisk(tempRoot, 'MultiCall');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `void main(void) {
    helper(0x22);
    while (1) {
    }
}
`,
      'utf8'
    );
    await writeFile(
      join(tempRoot, 'src', 'helper.c'),
      `void helper(unsigned char value) {
    PA = value;
}
`,
      'utf8'
    );
    const loaded = await loadProjectFromFile(created.projectPath);
    loaded.project.files.push({ path: 'src/helper.c', type: 'c', role: 'source' });
    await saveProjectToFile(created.projectPath, loaded.project);

    const result = await buildProject(created.projectPath);
    const symbols = await readFile(join(tempRoot, 'build', 'MultiCall.sym'), 'utf8');
    const callEntry = result.sourceMap.find((entry) =>
      entry.sourceName === 'src/main.c' && entry.text.includes('CALL helper')
    );

    expect(result.success).toBe(true);
    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(symbols).toMatch(/helper=0x[0-9A-F]{4}/);
    expect(callEntry?.text).toContain('CALL helper');
    expect(callEntry?.machineBytes[0]).toBeGreaterThanOrEqual(0);
  });

  it('resolves a startup ASM jump into the relocated C main entry', async () => {
    const created = await createProjectOnDisk(tempRoot, 'StartupLink');
    await writeFile(join(tempRoot, 'src', 'startup.asm'), 'ORG 0\nJMP main\nEND\n', 'utf8');
    const loaded = await loadProjectFromFile(created.projectPath);
    loaded.project.files.unshift({ path: 'src/startup.asm', type: 'asm', role: 'startup' });
    await saveProjectToFile(created.projectPath, loaded.project);

    const result = await buildProject(created.projectPath);
    const startupEntry = result.sourceMap.find((entry) => entry.sourceName === 'src/startup.asm');

    expect(result.success).toBe(true);
    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    expect(startupEntry?.text).toBe('JMP main');
    expect(startupEntry?.address).toBe(0);
  });

  it('fails the build when C include files are missing', async () => {
    const created = await createProjectOnDisk(tempRoot, 'MissingInclude');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `#include "missing.h"
       int main(void) { PA = 1; }`,
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(false);
    expect(result.diagnostics).toContainEqual({
      severity: 'error',
      code: 'C_INCLUDE_NOT_FOUND',
      message: 'Include file missing.h was not found.',
      sourceName: 'src/main.c',
      line: 1
    });
    expect(result.sourceMap).toContainEqual(
      expect.objectContaining({
        sourceName: 'src/main.c',
        line: 2,
        diagnosticRefs: []
      })
    );
    expect(result.transcript).toContain('Build failed: 1 error(s), 0 warning(s)');
  });

  it('compiles calls to static T0 helper functions implemented in the SDK C header', async () => {
    const created = await createProjectOnDisk(tempRoot, 'HeaderHelpers');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `#include "hk64s8x.h"
void main(void) {
    PA_POE = 0x3F;
    t0_init();
    delay_200ms();
    while (1) {
    }
}
`,
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    expect(result.diagnostics).toEqual([]);
    const asm = await readFile(join(tempRoot, 'build', 'main.asm'), 'utf8');
    expect(asm).toContain('    CALL t0_init');
    expect(asm).toContain('    CALL delay_200ms');
    expect(asm).toContain('t0_init:');
    expect(asm).toContain('delay_200ms:');
    expect(result.sourceMap).toContainEqual(expect.objectContaining({
      sourceName: 'src/main.c',
      line: 5
    }));
  });

  it('does not emit unused static T0 helpers from the SDK C header', async () => {
    const created = await createProjectOnDisk(tempRoot, 'UnusedHeaderHelpers');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `#include "hk64s8x.h"
void main(void) {
    PA_POE = 0x08;
    PA_PIO = 0x00;
    while (1) {
    }
}
`,
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    const asm = await readFile(join(tempRoot, 'build', 'main.asm'), 'utf8');
    expect(asm).not.toContain('t0_init:');
    expect(asm).not.toContain('delay_200ms:');
  });

  it('compiles common SDK types, masks, and GPIO helpers from the shared header', async () => {
    const created = await createProjectOnDisk(tempRoot, 'HeaderConvenience');
    await writeFile(
      join(tempRoot, 'src', 'main.c'),
      `#include "hk64s8x.h"
bool ready;
uint8_t level;
void main(void) {
    ready = false;
    level = HK_T0_FLAG_MASK;
    hk_gpio_a_output(HK_PORT_ALL_BITS);
    hk_gpio_a_write(level);
    hk_t0_clear_flag();
    while (ready == false) {
        ready = true;
    }
}
`,
      'utf8'
    );

    const result = await buildProject(created.projectPath);

    expect(result.success).toBe(true);
    expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
    const asm = await readFile(join(tempRoot, 'build', 'main.asm'), 'utf8');
    expect(asm).toContain('CALL hk_gpio_a_output');
    expect(asm).toContain('CALL hk_gpio_a_write');
    expect(asm).toContain('CALL hk_t0_clear_flag');
  });
});
