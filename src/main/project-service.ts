import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  createDefaultProject,
  getHkMcuProfile,
  normalizeProject,
  type HkProjectV2
} from '../shared/project-schema';
import { STARTUP_EXAMPLE_MAIN_CODE } from '../shared/starter-code';
import { stripUtf8Bom } from '../shared/text-encoding';

export type ProjectDiagnosticLevel = 'info' | 'warning' | 'error';

export interface ProjectDiagnostic {
  level: ProjectDiagnosticLevel;
  code: string;
  message: string;
}

export interface ProjectFileResult {
  projectPath: string;
  project: HkProjectV2;
  diagnostics: ProjectDiagnostic[];
}

export interface BundledExampleProject {
  id: string;
  label: string;
  description: string;
  projectPath: string;
}

export class ProjectServiceError extends Error {
  readonly code: string;
  readonly diagnostics: ProjectDiagnostic[];

  constructor(code: string, message: string, diagnostics: ProjectDiagnostic[]) {
    super(message);
    this.name = 'ProjectServiceError';
    this.code = code;
    this.diagnostics = diagnostics;
  }
}

export async function saveProjectToFile(
  projectPath: string,
  project: HkProjectV2
): Promise<ProjectFileResult> {
  await mkdir(dirname(projectPath), { recursive: true });
  await writeFile(projectPath, `${JSON.stringify(project, null, 2)}\n`, 'utf8');

  return {
    projectPath,
    project,
    diagnostics: [
      {
        level: 'info',
        code: 'PROJECT_SAVED',
        message: `Project saved to ${projectPath}.`
      }
    ]
  };
}

export async function loadProjectFromFile(projectPath: string): Promise<ProjectFileResult> {
  const raw = stripUtf8Bom(await readFile(projectPath, 'utf8'));
  const parsed = parseProjectJson(projectPath, raw);
  const wasVersion2 = isVersion2Project(parsed);
  const project = normalizeProject(parsed);

  return {
    projectPath,
    project,
    diagnostics: [
      ...(wasVersion2
        ? []
        : [
            {
              level: 'info' as const,
              code: 'PROJECT_MIGRATED',
              message: 'Legacy project was normalized to HK project schema version 2.'
            }
          ]),
      ...validateProject(project)
    ]
  };
}

export async function createProjectOnDisk(
  projectDirectory: string,
  projectName: string,
  targetMcu = 'HK64S103'
): Promise<ProjectFileResult> {
  const normalizedProjectName = normalizeNewProjectName(projectName);
  const project = createDefaultProject(normalizedProjectName);
  project.target = { ...getHkMcuProfile(targetMcu) };
  const projectPath = join(projectDirectory, `${normalizedProjectName}.hkproj`);

  try {
    await access(projectPath);
    throw new ProjectServiceError('PROJECT_ALREADY_EXISTS', `Project already exists: ${projectPath}`, [
      { level: 'error', code: 'PROJECT_ALREADY_EXISTS', message: `Project already exists: ${projectPath}` }
    ]);
  } catch (error) {
    if (error instanceof ProjectServiceError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') throw error;
  }

  await mkdir(join(projectDirectory, 'src'), { recursive: true });
  await mkdir(join(projectDirectory, 'include'), { recursive: true });
  await mkdir(join(projectDirectory, project.build.buildPath), { recursive: true });
  await writeFile(join(projectDirectory, 'src', 'main.c'), createStarterMainSource(), 'utf8');

  return saveProjectToFile(projectPath, project);
}

function normalizeNewProjectName(projectName: string): string {
  const normalized = projectName.trim();
  if (!normalized) {
    throw new ProjectServiceError('PROJECT_NAME_MISSING', 'Project name is required.', [
      { level: 'error', code: 'PROJECT_NAME_MISSING', message: 'Project name is required.' }
    ]);
  }
  if (/[/\\:*?"<>|]/.test(normalized) || normalized === '.' || normalized === '..') {
    throw new ProjectServiceError('PROJECT_NAME_INVALID', 'Project name contains invalid characters.', [
      { level: 'error', code: 'PROJECT_NAME_INVALID', message: 'Project name contains invalid characters.' }
    ]);
  }
  return normalized;
}

export function getBundledExampleProjects(projectRoot: string): BundledExampleProject[] {
  return [
    {
      id: 'blink-c',
      label: 'HK64S8x Blink C',
      description: 'C GPIO blink project for editor, build, flash, and debug checks',
      projectPath: join(projectRoot, 'examples', 'blink-c', 'HK64S8x_Blink_C.hkproj')
    },
    {
      id: 'struct_config_c',
      label: 'HK64S8x Struct Config C',
      description: 'Struct member read/write sample required by IDE design V2.0',
      projectPath: join(projectRoot, 'examples', 'struct_config_c', 'HK64S8x_Struct_Config_C.hkproj')
    },
    {
      id: 'hk64s103-t0-polling',
      label: 'HK64S103 T0 Polling C',
      description: 'PA0-PA5 running LED using T0 overflow polling; requires hardware acceptance.',
      projectPath: join(projectRoot, 'examples', 'hk64s103_t0_polling', 'HK64S103_T0_Polling_C.hkproj')
    },
    {
      id: 'hk64s103-t0-interrupt',
      label: 'HK64S103 T0 Interrupt C',
      description: 'PA0-PA5 running LED using the shared T0 interrupt entry; requires hardware acceptance.',
      projectPath: join(projectRoot, 'examples', 'hk64s103_t0_interrupt', 'HK64S103_T0_Interrupt_C.hkproj')
    },
    {
      id: 'hk64s103-seven-segment-scan',
      label: 'HK64S103 Seven Segment Scan C',
      description: 'Four-digit mixed-polarity scan for the documented reference schematic; requires hardware acceptance.',
      projectPath: join(projectRoot, 'examples', 'hk64s103_seven_segment_scan', 'HK64S103_Seven_Segment_Scan_C.hkproj')
    }
  ];
}

export async function createBundledExampleProjectOnDisk(
  examplesRoot: string,
  exampleId: string
): Promise<ProjectFileResult> {
  if (exampleId === 'blink-c') {
    const projectDirectory = join(examplesRoot, 'blink-c');
    const projectPath = join(projectDirectory, 'HK64S8x_Blink_C.hkproj');
    const project = createDefaultProject('HK64S8x_Blink_C');
    project.defines = {
      F_CPU: '16000000',
      USE_GPIO_BLINK: '1'
    };
    project.build.optimization = 'size';

    await mkdir(join(projectDirectory, 'src'), { recursive: true });
    await mkdir(join(projectDirectory, 'include'), { recursive: true });
    await mkdir(join(projectDirectory, project.build.buildPath), { recursive: true });
    await writeFile(join(projectDirectory, 'src', 'main.c'), createBlinkExampleMainSource(), 'utf8');
    return saveProjectToFile(projectPath, project);
  }

  if (exampleId === 'struct_config_c') {
    const projectDirectory = join(examplesRoot, 'struct_config_c');
    const projectPath = join(projectDirectory, 'HK64S8x_Struct_Config_C.hkproj');
    const project = createDefaultProject('HK64S8x_Struct_Config_C');

    await mkdir(join(projectDirectory, 'src'), { recursive: true });
    await mkdir(join(projectDirectory, 'include'), { recursive: true });
    await mkdir(join(projectDirectory, project.build.buildPath), { recursive: true });
    await writeFile(join(projectDirectory, 'src', 'main.c'), createStructConfigExampleMainSource(), 'utf8');
    return saveProjectToFile(projectPath, project);
  }

  const hk64s103Example = getHk64s103ExampleDefinition(exampleId);
  if (hk64s103Example) {
    const projectDirectory = join(examplesRoot, hk64s103Example.directoryName);
    const projectPath = join(projectDirectory, `${hk64s103Example.projectName}.hkproj`);
    const project = createDefaultProject(hk64s103Example.projectName);
    project.target.mcu = 'HK64S103';

    await mkdir(join(projectDirectory, 'src'), { recursive: true });
    await mkdir(join(projectDirectory, project.build.buildPath), { recursive: true });
    await writeFile(join(projectDirectory, 'src', 'main.c'), hk64s103Example.mainSource, 'utf8');
    return saveProjectToFile(projectPath, project);
  }

  throw new ProjectServiceError('PROJECT_EXAMPLE_NOT_FOUND', `Unknown example project: ${exampleId}`, [
    {
      level: 'error',
      code: 'PROJECT_EXAMPLE_NOT_FOUND',
      message: `Unknown example project: ${exampleId}`
    }
  ]);
}

export function validateProject(project: HkProjectV2): ProjectDiagnostic[] {
  const diagnostics: ProjectDiagnostic[] = [];

  if (!project.name.trim()) {
    diagnostics.push({
      level: 'error',
      code: 'PROJECT_NAME_MISSING',
      message: 'Project name is required.'
    });
  }

  if (!project.target.mcu.trim()) {
    diagnostics.push({
      level: 'error',
      code: 'PROJECT_MCU_MISSING',
      message: 'Target MCU is required.'
    });
  }

  if (project.files.length === 0) {
    diagnostics.push({
      level: 'warning',
      code: 'PROJECT_FILES_EMPTY',
      message: 'Project has no source files.'
    });
  }

  if (project.flash.baudRate !== 115200) {
    diagnostics.push({
      level: 'warning',
      code: 'FLASH_BAUD_NON_DEFAULT',
      message: 'Default HK64S8x burner baud rate is 115200.'
    });
  }

  return diagnostics;
}

function parseProjectJson(projectPath: string, raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown JSON parse error.';
    const diagnostic = {
      level: 'error' as const,
      code: 'PROJECT_JSON_INVALID',
      message: `${projectPath} is not valid JSON: ${message}`
    };
    throw new ProjectServiceError('PROJECT_JSON_INVALID', diagnostic.message, [diagnostic]);
  }
}

function isVersion2Project(input: unknown): boolean {
  return Boolean(input && typeof input === 'object' && (input as { version?: unknown }).version === 2);
}

function createStarterMainSource(): string {
  return STARTUP_EXAMPLE_MAIN_CODE;
}

function createBlinkExampleMainSource(): string {
  return STARTUP_EXAMPLE_MAIN_CODE;
}

function createStructConfigExampleMainSource(): string {
  return `#include "hk64s8x.h"

struct GpioConfig {
    unsigned char mode;
    unsigned char pull;
    unsigned int period;
};

struct GpioConfig cfg;

void init(void) {
    cfg.mode = 1;
    cfg.pull = 0;
    cfg.period = 1000;
    PA_POE = cfg.mode;
    PA = cfg.pull;
}
 
int main(void) {
    init();

    while (1) {
        PA = cfg.pull;
    }
}
`;
}

function getHk64s103ExampleDefinition(exampleId: string): {
  directoryName: string;
  projectName: string;
  mainSource: string;
} | null {
  const definitions = {
    'hk64s103-t0-polling': {
      directoryName: 'hk64s103_t0_polling',
      projectName: 'HK64S103_T0_Polling_C',
      mainSource: createHk64s103T0PollingSource()
    },
    'hk64s103-t0-interrupt': {
      directoryName: 'hk64s103_t0_interrupt',
      projectName: 'HK64S103_T0_Interrupt_C',
      mainSource: createHk64s103T0InterruptSource()
    },
    'hk64s103-seven-segment-scan': {
      directoryName: 'hk64s103_seven_segment_scan',
      projectName: 'HK64S103_Seven_Segment_Scan_C',
      mainSource: createHk64s103SevenSegmentScanSource()
    }
  } as const;

  return definitions[exampleId as keyof typeof definitions] ?? null;
}

function createHk64s103T0PollingSource(): string {
  return `#include "hk64s8x.h"

unsigned char index;
unsigned char tick;

void main(void)
{
    PA_POE = 0x3F;
    PA_PIO = 0x01;

    T0_OVR = 0xFF;
    IW1F = IW1F & 0xFE;
    T0_PS = 0x1F;

    while (1) {
        if ((IW1F & 0x01) != 0) {
            IW1F = IW1F & 0xFE;
            tick++;

            if (tick >= 12) {
                tick = 0;
                index++;
                if (index >= 6) {
                    index = 0;
                }
                PA_PIO = 0x01 << index;
            }
        }
    }
}
`;
}

function createHk64s103T0InterruptSource(): string {
  return `#include "hk64s8x.h"

volatile unsigned char tick;
volatile unsigned char updateLed;
unsigned char index;

void HK_ISR(void) interrupt 1
{
    if ((IW1F & 0x01) != 0) {
        IW1F = IW1F & 0xFE;
        tick++;

        if (tick >= 12) {
            tick = 0;
            updateLed = 1;
        }
    }
}

void main(void)
{
    PA_POE = 0x3F;
    PA_PIO = 0x01;

    T0_OVR = 0xFF;
    IW1F = IW1F & 0xFE;
    IW1E = IW1E | 0x01;
    T2_PS = T2_PS | 0x08;
    T0_PS = 0x1F;

    while (1) {
        if (updateLed != 0) {
            updateLed = 0;
            index++;
            if (index >= 6) {
                index = 0;
            }
            PA_PIO = 0x01 << index;
        }
    }
}
`;
}

function createHk64s103SevenSegmentScanSource(): string {
  return `#include "hk64s8x.h"

unsigned char scanIndex;

void main(void)
{
    PA_POE = 0x6C;
    PB_POE = 0xFF;

    T0_OVR = 0xFF;
    IW1F = IW1F & 0xFE;
    T0_PS = 0x1F;

    while (1) {
        if ((IW1F & 0x01) != 0) {
            IW1F = IW1F & 0xFE;

            if (scanIndex == 0) {
                PB_PIO = 0x00;
                PA_PIO = 0x64;
            } else if (scanIndex == 1) {
                PB_PIO = 0x00;
                PA_PIO = 0x68;
            } else if (scanIndex == 2) {
                PB_PIO = 0xFF;
                PA_PIO = 0x40;
            } else {
                PB_PIO = 0xFF;
                PA_PIO = 0x20;
            }

            scanIndex++;
            if (scanIndex >= 4) {
                scanIndex = 0;
            }
        }
    }
}
`;
}
