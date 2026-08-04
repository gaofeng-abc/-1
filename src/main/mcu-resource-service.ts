import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface McuCodeRange {
  start: number;
  end: number;
}

export interface McuCodeRangeLoadResult {
  codeRange: McuCodeRange;
  descriptorPath: string | null;
  source: 'descriptor' | 'target-profile-fallback';
  warning?: string;
}

export interface McuResourceLoadOptions {
  /** Test hook and explicit override for an unpacked MCU descriptor directory. */
  resourceDirectory?: string;
}

/** Resolve descriptors from installed Electron resources before the development tree. */
export function resolveMcuResourceDirectory(options: McuResourceLoadOptions = {}): string | null {
  const candidates = [
    options.resourceDirectory,
    process.env.HK64S8X_MCU_RESOURCE_DIR,
    process.resourcesPath ? join(process.resourcesPath, 'mcu') : '',
    resolve(process.cwd(), 'mcu')
  ].filter((candidate): candidate is string => Boolean(candidate));

  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

export function loadMcuCodeRange(
  mcu: string,
  fallbackMtpBytes: number,
  options: McuResourceLoadOptions = {}
): McuCodeRangeLoadResult {
  const fallback = codeRangeFromMtpBytes(fallbackMtpBytes);
  const directory = resolveMcuResourceDirectory(options);
  const descriptorPath = directory ? join(directory, `${mcu}.json`) : null;
  if (!descriptorPath || !existsSync(descriptorPath)) {
    return {
      codeRange: fallback,
      descriptorPath,
      source: 'target-profile-fallback',
      warning: `MCU descriptor for ${mcu} is unavailable; using the project MTP capacity profile.`
    };
  }

  try {
    const parsed = JSON.parse(readFileSync(descriptorPath, 'utf8')) as {
      memory?: { code_range?: { start?: unknown; end?: unknown } };
    };
    const start = parseMcuAddress(parsed.memory?.code_range?.start);
    const end = parseMcuAddress(parsed.memory?.code_range?.end);
    if (typeof start === 'number' && typeof end === 'number' && end >= start) {
      return { codeRange: { start, end }, descriptorPath, source: 'descriptor' };
    }
  } catch {
    // The fallback below turns damaged optional metadata into an explicit build warning.
  }

  return {
    codeRange: fallback,
    descriptorPath,
    source: 'target-profile-fallback',
    warning: `MCU descriptor for ${mcu} is invalid; using the project MTP capacity profile.`
  };
}

export function codeRangeFromMtpBytes(mtpBytes: number): McuCodeRange {
  const words = Math.max(1, Math.floor(mtpBytes / 2));
  return { start: 0, end: words - 1 };
}

function parseMcuAddress(value: unknown): number | undefined {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return undefined;
  const normalizedValue = value.trim().replace(/H$/i, '');
  if (normalizedValue.startsWith('0x') || normalizedValue.startsWith('0X')) {
    return Number.parseInt(normalizedValue.slice(2), 16);
  }
  if (/^[0-9a-f]+$/i.test(normalizedValue)) {
    return Number.parseInt(normalizedValue, 16);
  }
  return undefined;
}
