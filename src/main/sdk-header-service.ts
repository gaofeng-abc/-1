import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';
import { createHk64s8xTargetHeaderCode, HK64S8X_HEADER_CODE } from '../shared/hk64s8x-definitions';
import { stripUtf8Bom } from '../shared/text-encoding';

export interface SdkHeaderServiceOptions {
  userDataPath: string;
}

export interface SdkHeaderConfig {
  configuredHeaderPath: string;
  defaultHeaderPath: string;
  effectiveHeaderPath: string;
  includePath: string;
  exists: boolean;
  source: 'configured' | 'default' | 'virtual' | 'invalid';
  error?: string;
}

export interface SdkHeaderInclude {
  roots: string[];
  /** The configured SDK header always wins for #include "hk64s8x.h". */
  sharedHeader: { includeName: string; sourceName: string; source: string } | null;
  virtualHeaders: Array<{ includeName: string; sourceName: string; source: string }>;
  fingerprintInputs: Array<{ sourceName: string; source: string }>;
  configurationError?: string;
}

interface IdeSettingsFile {
  sdkHeaderPath?: unknown;
}

let configuredUserDataPath = process.env.HK64S8X_IDE_USER_DATA ?? '';

export function configureSdkHeaderService(options: SdkHeaderServiceOptions): void {
  configuredUserDataPath = options.userDataPath;
}

export function getDefaultSdkHeaderPath(): string {
  if (!configuredUserDataPath) return '';
  return join(configuredUserDataPath, 'sdk', 'generated', 'hk64s8x.h');
}

export async function ensureDefaultSdkHeader(): Promise<string> {
  const headerPath = getDefaultSdkHeaderPath();
  if (!headerPath) return '';

  try {
    const current = stripUtf8Bom(await readFile(headerPath, 'utf8'));
    if (current === HK64S8X_HEADER_CODE) return headerPath;
  } catch {
    // Missing or unreadable file falls through to refresh.
  }

  await mkdir(dirname(headerPath), { recursive: true });
  await writeFile(headerPath, HK64S8X_HEADER_CODE, 'utf8');

  return headerPath;
}

export async function getSdkHeaderConfig(): Promise<SdkHeaderConfig> {
  const defaultHeaderPath = await ensureDefaultSdkHeader();
  const configuredHeaderPath = normalizeHeaderPath((await readIdeSettings()).sdkHeaderPath);
  const configuredExists = configuredHeaderPath ? await exists(configuredHeaderPath) : false;
  const defaultExists = defaultHeaderPath ? await exists(defaultHeaderPath) : false;
  const configuredButUnavailable = Boolean(configuredHeaderPath && !configuredExists);
  const effectiveHeaderPath =
    configuredButUnavailable
      ? ''
      : configuredHeaderPath && configuredExists
      ? configuredHeaderPath
      : defaultExists
        ? defaultHeaderPath
        : '';
  const source: SdkHeaderConfig['source'] =
    configuredButUnavailable
      ? 'invalid'
      : configuredHeaderPath && configuredExists
      ? 'configured'
      : defaultExists
        ? 'default'
        : 'virtual';

  return {
    configuredHeaderPath,
    defaultHeaderPath,
    effectiveHeaderPath,
    includePath: effectiveHeaderPath ? dirname(effectiveHeaderPath) : '',
    exists: Boolean(effectiveHeaderPath),
    source,
    error: configuredButUnavailable
      ? `Configured shared SDK header is unavailable: ${configuredHeaderPath}. Choose an existing hk64s8x.h or reset to the IDE default.`
      : undefined
  };
}

export async function saveSdkHeaderPath(headerPath: string): Promise<SdkHeaderConfig> {
  const normalizedPath = normalizeHeaderPath(headerPath);
  if (normalizedPath && basename(normalizedPath).toLowerCase() !== 'hk64s8x.h') {
    throw new Error('Please select the shared SDK header named hk64s8x.h.');
  }

  await writeIdeSettings({
    ...(await readIdeSettings()),
    sdkHeaderPath: normalizedPath
  });
  return getSdkHeaderConfig();
}

export async function loadSdkHeaderInclude(targetMcu = 'HK64S103'): Promise<SdkHeaderInclude> {
  const config = await getSdkHeaderConfig();
  if (config.source === 'invalid') {
    return {
      roots: [],
      sharedHeader: null,
      virtualHeaders: [],
      fingerprintInputs: [],
      configurationError: config.error ?? 'Configured shared SDK header is unavailable.'
    };
  }
  const diskHeader = config.source === 'configured' && config.effectiveHeaderPath
    ? await readHeaderFile(config.effectiveHeaderPath, `sdk/${basename(config.effectiveHeaderPath)}`)
    : null;
  const source = diskHeader?.source ?? createHk64s8xTargetHeaderCode(targetMcu);
  const sourceName = diskHeader?.sourceName ?? `sdk/${targetMcu}/hk64s8x.h`;
  const sharedHeader = diskHeader
    ? { includeName: 'hk64s8x.h', sourceName, source }
    : null;

  return {
    // The configured file is a single shared SDK header, not another broad
    // project include directory. Other module headers remain project-owned.
    roots: [],
    sharedHeader,
    virtualHeaders: [
      { includeName: 'hk64s8x.h', sourceName, source },
      { includeName: 'hk8s8110x.h', sourceName, source }
    ],
    fingerprintInputs: [
      {
        sourceName: config.effectiveHeaderPath
          ? normalize(config.effectiveHeaderPath).replace(/\\/g, '/')
          : 'virtual:sdk/hk64s8x.h',
        source
      }
    ]
  };
}

function getSettingsPath(): string {
  if (!configuredUserDataPath) return '';
  return join(configuredUserDataPath, 'ide-settings.json');
}

async function readIdeSettings(): Promise<IdeSettingsFile> {
  const settingsPath = getSettingsPath();
  if (!settingsPath) return {};

  try {
    const raw = await readFile(settingsPath, 'utf8');
    const parsed = JSON.parse(stripUtf8Bom(raw)) as IdeSettingsFile;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeIdeSettings(settings: IdeSettingsFile): Promise<void> {
  const settingsPath = getSettingsPath();
  if (!settingsPath) return;

  await mkdir(dirname(settingsPath), { recursive: true });
  await writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
}

async function readHeaderFile(
  headerPath: string,
  sourceName: string
): Promise<{ sourceName: string; source: string } | null> {
  try {
    return {
      sourceName,
      source: stripUtf8Bom(await readFile(headerPath, 'utf8'))
    };
  } catch {
    return null;
  }
}

function normalizeHeaderPath(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return trimmed ? normalize(trimmed) : '';
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export function tryReadSdkRootFile(rootPath: string, includePath: string): { sourceName: string; source: string } | null {
  try {
    const sourceName = normalize(join('sdk', includePath)).replace(/\\/g, '/');
    return {
      sourceName,
      source: stripUtf8Bom(readFileSync(join(rootPath, includePath), 'utf8'))
    };
  } catch {
    return null;
  }
}
