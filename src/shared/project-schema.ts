export type SourceFileType = 'c' | 'asm' | 'header' | 'other';
export type SourceFileRole = 'main' | 'startup' | 'source' | 'include';
export type SimulatorMode = 'software' | 'hardware';
export type OutputFileKey = 'bin' | 'hex' | 'lst' | 'map' | 'lib' | 'asm';

export type ProjectOutputFiles = Record<OutputFileKey, boolean>;

export interface HkMcuProfile {
  series: 'HK64S8';
  mcu: string;
  package: 'SSOP20' | 'QFN20' | 'Unconfirmed';
  clockHz: number;
  sfrBytes: number;
  sramBytes: number;
  mtpBytes: number;
}

export interface ProjectSourceFile {
  path: string;
  type: SourceFileType;
  role: SourceFileRole;
}

export interface HkProjectV2 {
  version: 2;
  name: string;
  target: {
    series: 'HK64S8';
    mcu: string;
    package: string;
    clockHz: number;
    sfrBytes: number;
    sramBytes: number;
    mtpBytes: number;
  };
  files: ProjectSourceFile[];
  includePaths: string[];
  defines: Record<string, string>;
  build: {
    buildPath: string;
    outputFormat: string;
    generateListFile: boolean;
    generateSymbolTable: boolean;
    /** ASM label lookup mode. False permits differently-cased references. */
    labelsCaseSensitive: boolean;
    warningLevel: 'normal' | 'all' | 'none';
    optimization: 'none' | 'size' | 'speed';
    outputFiles: ProjectOutputFiles;
  };
  debug: {
    simulator: SimulatorMode;
    enableBreakpoints: boolean;
    enableRegisterWatch: boolean;
    command: string;
    arguments: string;
  };
  flash: {
    comPort: string;
    baudRate: number;
    stopBits?: 1 | 2;
    parity?: 'none' | 'odd' | 'even';
    portMode?: 'auto' | 'manual';
    /** Base per-command serial response timeout in milliseconds. */
    timeoutMs?: number;
    /** Transport-level retry count after TIMEOUT/CRC errors. */
    retryCount?: number;
    /** When true, Download stays disabled until Connection Test succeeds. */
    requireHandshake?: boolean;
    /** Optional TARGET_POWER_RESET before MTP programming. */
    resetBeforeMtp?: boolean;
    /** Read MTP back after programming and compare every byte. Opt-in; default false. */
    verifyAfterMtp?: boolean;
    /**
     * When sources changed after last build:
     * - `block` (default): refuse Download with FLASH_BUILD_STALE
     * - `warn`: log warning and continue
     */
    staleBuildPolicy?: 'block' | 'warn';
    programOptionAfterMtp: boolean;
  };
}

interface LegacyProject {
  name?: unknown;
  files?: unknown;
  build_path?: unknown;
  settings?: Record<string, unknown>;
}

export const hkMcuProfiles: HkMcuProfile[] = [
  {
    // Core limits are taken from the HK8S8110X SDK target for the HK64S10X family.
    // The HK64S103 package must be confirmed from the production datasheet.
    series: 'HK64S8',
    mcu: 'HK64S103',
    package: 'Unconfirmed',
    clockHz: 16000000,
    sfrBytes: 128,
    sramBytes: 64,
    mtpBytes: 2048
  },
  {
    series: 'HK64S8',
    mcu: 'HK64S8101',
    package: 'SSOP20',
    clockHz: 16000000,
    sfrBytes: 128,
    sramBytes: 256,
    mtpBytes: 2048
  },
  {
    series: 'HK64S8',
    mcu: 'HK64S8102',
    package: 'QFN20',
    clockHz: 16000000,
    sfrBytes: 128,
    sramBytes: 512,
    mtpBytes: 2048
  }
];

export function getHkMcuProfile(mcu: string): HkMcuProfile {
  return hkMcuProfiles.find((profile) => profile.mcu === mcu) ?? hkMcuProfiles[0];
}

export function createDefaultProject(name: string): HkProjectV2 {
  const target = getHkMcuProfile('HK64S103');

  return {
    version: 2,
    name,
    target: { ...target },
    files: [
      {
        path: 'src/main.c',
        type: 'c',
        role: 'main'
      }
    ],
    // Projects do not need to copy hk64s8x.h. Optional module headers can be
    // added later through Target Options when a project actually uses them.
    includePaths: [],
    defines: {},
    build: {
      buildPath: 'build',
      outputFormat: 'BIN + HEX + MAP',
      generateListFile: true,
      generateSymbolTable: true,
      labelsCaseSensitive: true,
      warningLevel: 'normal',
      optimization: 'none',
      outputFiles: {
        bin: true,
        hex: true,
        lst: true,
        map: true,
        lib: false,
        asm: true
      }
    },
    debug: {
      simulator: 'software',
      enableBreakpoints: true,
      enableRegisterWatch: true,
      command: 'software-sim',
      arguments: '--mode software'
    },
    flash: {
      comPort: '',
      baudRate: 115200,
      stopBits: 1,
      parity: 'none',
      portMode: 'auto',
      timeoutMs: 300,
      retryCount: 3,
      requireHandshake: false,
      resetBeforeMtp: false,
      // MTP read-back is opt-in until CMD_MTP_READ is validated on the target
      // chip. A successful write ACK remains the default programming result.
      verifyAfterMtp: false,
      staleBuildPolicy: 'block',
      programOptionAfterMtp: false
    }
  };
}

export function normalizeProject(input: unknown): HkProjectV2 {
  if (isProjectV2(input)) {
    return normalizeV2Project(input);
  }

  const legacy = input as LegacyProject;
  const settings = legacy.settings ?? {};
  const project = createDefaultProject(readString(legacy.name, 'HK64S8x_Project'));

  project.target.mcu = readString(settings.mcu_type, project.target.mcu);
  project.target = {
    ...getHkMcuProfile(project.target.mcu),
    clockHz: readNumber(settings.clock_hz, getHkMcuProfile(project.target.mcu).clockHz),
    sfrBytes: readNumber(settings.sfr_bytes, getHkMcuProfile(project.target.mcu).sfrBytes),
    sramBytes: readNumber(settings.sram_bytes, getHkMcuProfile(project.target.mcu).sramBytes),
    mtpBytes: readNumber(settings.mtp_bytes, getHkMcuProfile(project.target.mcu).mtpBytes)
  };
  project.files = normalizeFiles(legacy.files);
  project.includePaths = normalizeIncludePath(settings.inc_path);
  project.defines = parseMacroString(readString(settings.macros, ''));
  project.build.buildPath = readString(legacy.build_path, project.build.buildPath);
  project.build.outputFormat = readString(settings.output_format, project.build.outputFormat);
  project.build.generateListFile = readBoolean(settings.generate_list_file, project.build.generateListFile);
  project.build.generateSymbolTable = readBoolean(
    settings.generate_symbol_table,
    project.build.generateSymbolTable
  );
  project.build.labelsCaseSensitive = readBoolean(
    settings.labels_case_sensitive,
    project.build.labelsCaseSensitive
  );
  project.build.outputFiles = normalizeOutputFiles(settings.output_files, project.build.outputFiles);
  project.debug.simulator = normalizeSimulator(readString(settings.simulator, ''));
  project.debug.command = readString(settings.debug_command, project.debug.command);
  project.debug.arguments = readString(settings.debug_arguments, project.debug.arguments);
  project.debug.enableBreakpoints = readBoolean(settings.enable_breakpoints, true);
  project.debug.enableRegisterWatch = readBoolean(settings.enable_register_watch, true);

  return project;
}

function normalizeV2Project(input: HkProjectV2): HkProjectV2 {
  const fallback = createDefaultProject(input.name || 'HK64S8x_Project');
  const profile = getHkMcuProfile(input.target?.mcu ?? fallback.target.mcu);

  return {
    ...fallback,
    ...input,
    target: {
      ...profile,
      ...input.target,
      series: 'HK64S8'
    },
    files: normalizeFiles(input.files),
    includePaths: normalizeIncludePath(input.includePaths),
    defines: input.defines ?? fallback.defines,
    build: {
      ...fallback.build,
      ...input.build,
      outputFiles: normalizeOutputFiles(input.build?.outputFiles, fallback.build.outputFiles)
    },
    debug: {
      ...fallback.debug,
      ...input.debug,
      simulator: normalizeSimulator(input.debug?.simulator ?? fallback.debug.simulator)
    },
    flash: {
      ...fallback.flash,
      ...input.flash,
      timeoutMs: normalizeBoundedInt(input.flash?.timeoutMs, fallback.flash.timeoutMs ?? 300, 50, 30000),
      retryCount: normalizeBoundedInt(input.flash?.retryCount, fallback.flash.retryCount ?? 3, 0, 20),
      requireHandshake: Boolean(input.flash?.requireHandshake ?? fallback.flash.requireHandshake),
      resetBeforeMtp: Boolean(input.flash?.resetBeforeMtp ?? fallback.flash.resetBeforeMtp),
      verifyAfterMtp: Boolean(input.flash?.verifyAfterMtp ?? fallback.flash.verifyAfterMtp),
      staleBuildPolicy: normalizeStaleBuildPolicy(
        input.flash?.staleBuildPolicy ?? fallback.flash.staleBuildPolicy
      )
    }
  };
}

function isProjectV2(input: unknown): input is HkProjectV2 {
  return Boolean(
    input &&
      typeof input === 'object' &&
      'version' in input &&
      (input as { version?: unknown }).version === 2
  );
}

function normalizeFiles(files: unknown): ProjectSourceFile[] {
  if (!Array.isArray(files) || files.length === 0) {
    return createDefaultProject('default').files;
  }

  return files.map((file, index) => {
    if (typeof file === 'string') {
      return {
        path: file,
        type: inferFileType(file),
        role: index === 0 && inferFileType(file) === 'c' ? 'main' : 'source'
      };
    }

    if (file && typeof file === 'object') {
      const candidate = file as Partial<ProjectSourceFile>;
      const path = typeof candidate.path === 'string' ? candidate.path : `file-${index}`;
      return {
        path,
        type: candidate.type ?? inferFileType(path),
        role: candidate.role ?? 'source'
      };
    }

    return {
      path: `file-${index}`,
      type: 'other',
      role: 'source'
    };
  });
}

function inferFileType(path: string): SourceFileType {
  const lower = path.toLowerCase();
  if (lower.endsWith('.c')) return 'c';
  if (lower.endsWith('.asm') || lower.endsWith('.s')) return 'asm';
  if (lower.endsWith('.h') || lower.endsWith('.inc')) return 'header';
  return 'other';
}

function normalizeIncludePath(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
  }

  const path = readString(value, '');
  return path ? [path] : [];
}

function parseMacroString(value: string): Record<string, string> {
  if (!value.trim()) return {};

  return value
    .split(/[;, \n\r\t]+/)
    .filter(Boolean)
    .reduce<Record<string, string>>((macros, macro) => {
      const [key, rawValue] = macro.split('=');
      if (key) {
        macros[key] = rawValue ?? '1';
      }
      return macros;
    }, {});
}

function normalizeOutputFiles(value: unknown, fallback: ProjectOutputFiles): ProjectOutputFiles {
  if (!value || typeof value !== 'object') return { ...fallback };
  const candidate = value as Partial<ProjectOutputFiles>;
  return {
    bin: readBoolean(candidate.bin, fallback.bin),
    hex: readBoolean(candidate.hex, fallback.hex),
    lst: readBoolean(candidate.lst, fallback.lst),
    map: readBoolean(candidate.map, fallback.map),
    lib: readBoolean(candidate.lib, fallback.lib),
    asm: readBoolean(candidate.asm, fallback.asm)
  };
}

function normalizeSimulator(value: string): SimulatorMode {
  return value.toLowerCase().includes('hardware') || value.includes('\u786c\u4ef6') ? 'hardware' : 'software';
}

function normalizeStaleBuildPolicy(value: unknown): 'block' | 'warn' {
  return value === 'warn' ? 'warn' : 'block';
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function readNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeBoundedInt(
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const numeric = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
  return Math.min(max, Math.max(min, numeric));
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}
