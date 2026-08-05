import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import {
  configureSdkHeaderService,
  ensureDefaultSdkHeader,
  getDefaultSdkHeaderPath,
  getSdkHeaderConfig,
  saveSdkHeaderPath
} from './sdk-header-service';
import { HK64S8X_HEADER_CODE, HK64S8X_SDK_VERSION } from '../shared/hk64s8x-definitions';

let tempRoot: string | undefined;

afterEach(async () => {
  configureSdkHeaderService({ userDataPath: '' });
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
  tempRoot = undefined;
});

describe('versioned SDK header service', () => {
  it('stores the default header below the current IDE version', async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-sdk-'));
    configureSdkHeaderService({ userDataPath: tempRoot });

    expect(getDefaultSdkHeaderPath()).toBe(join(tempRoot, 'sdk', 'versions', HK64S8X_SDK_VERSION, 'generated', 'hk64s8x.h'));
    await expect(ensureDefaultSdkHeader()).resolves.toBe(getDefaultSdkHeaderPath());
    await expect(readFile(getDefaultSdkHeaderPath(), 'utf8')).resolves.toBe(HK64S8X_HEADER_CODE);
  });

  it('refreshes an older generated header but never downgrades a newer one', async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-sdk-'));
    configureSdkHeaderService({ userDataPath: tempRoot });
    const headerPath = getDefaultSdkHeaderPath();

    await ensureDefaultSdkHeader();
    await writeFile(headerPath, HK64S8X_HEADER_CODE.replace('HK64S8X_SDK_VERSION_PATCH 52', 'HK64S8X_SDK_VERSION_PATCH 51'), 'utf8');
    await ensureDefaultSdkHeader();
    await expect(readFile(headerPath, 'utf8')).resolves.toBe(HK64S8X_HEADER_CODE);

    const newer = HK64S8X_HEADER_CODE.replace('HK64S8X_SDK_VERSION_PATCH 52', 'HK64S8X_SDK_VERSION_PATCH 99');
    await writeFile(headerPath, newer, 'utf8');
    await ensureDefaultSdkHeader();
    await expect(readFile(headerPath, 'utf8')).resolves.toBe(newer);
  });

  it('ignores the legacy generated path when it is persisted in settings', async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'hk64s8x-sdk-'));
    configureSdkHeaderService({ userDataPath: tempRoot });
    const legacyPath = join(tempRoot, 'sdk', 'generated', 'hk64s8x.h');
    await mkdir(join(tempRoot, 'sdk', 'generated'), { recursive: true });
    await writeFile(legacyPath, '/* old IDE header */\n', 'utf8');
    await saveSdkHeaderPath(legacyPath);

    const config = await getSdkHeaderConfig();
    expect(config.source).toBe('default');
    expect(config.effectiveHeaderPath).toBe(getDefaultSdkHeaderPath());
  });
});
