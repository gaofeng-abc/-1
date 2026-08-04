import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadMcuCodeRange, resolveMcuResourceDirectory } from './mcu-resource-service';

let tempDirectory = '';

afterEach(async () => {
  if (tempDirectory) await rm(tempDirectory, { recursive: true, force: true });
  tempDirectory = '';
});

describe('MCU resource service', () => {
  it('loads a valid descriptor from an explicit installed-resource directory', async () => {
    tempDirectory = await mkdtemp(join(tmpdir(), 'hk64s8x-mcu-'));
    await writeFile(
      join(tempDirectory, 'HK64S103.json'),
      JSON.stringify({ memory: { code_range: { start: '0x0000H', end: '0x03FFH' } } }),
      'utf8'
    );

    expect(resolveMcuResourceDirectory({ resourceDirectory: tempDirectory })).toBe(tempDirectory);
    expect(loadMcuCodeRange('HK64S103', 2048, { resourceDirectory: tempDirectory })).toMatchObject({
      codeRange: { start: 0, end: 0x3ff },
      source: 'descriptor'
    });
  });

  it('keeps capacity protection active when a descriptor is missing or invalid', async () => {
    tempDirectory = await mkdtemp(join(tmpdir(), 'hk64s8x-mcu-'));
    await writeFile(join(tempDirectory, 'Broken.json'), '{ bad json', 'utf8');

    expect(loadMcuCodeRange('Broken', 2048, { resourceDirectory: tempDirectory })).toMatchObject({
      codeRange: { start: 0, end: 0x3ff },
      source: 'target-profile-fallback'
    });
  });
});
