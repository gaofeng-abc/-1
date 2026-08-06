import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Kun runtime staging script', () => {
  it('runs Windows command shims through cmd.exe without enabling shell mode', () => {
    const script = readFileSync(resolve(process.cwd(), 'scripts/build-kun-runtime.cjs'), 'utf8');

    expect(script).toContain("command.endsWith('.cmd')");
    expect(script).toContain("command: 'cmd.exe'");
    expect(script).toContain("process.platform === 'win32' ? 'npm.cmd' : 'npm'");
    expect(script).not.toContain("shell: process.platform === 'win32'");
  });

  it('can reuse the Kun runtime stage when it is newer than the tracked inputs', () => {
    const script = readFileSync(resolve(process.cwd(), 'scripts/build-kun-runtime.cjs'), 'utf8');

    expect(script).toContain('function isStageCurrent');
    expect(script).toContain('Kun runtime stage is current, reusing');
    expect(script).toContain('.kun-runtime-stage.json');
    expect(script).toContain('trackedInputPaths');
  });

  it('slims the IDE-hosted runtime by dropping the Claude binary and unused GUI deps', () => {
    const script = readFileSync(resolve(process.cwd(), 'scripts/build-kun-runtime.cjs'), 'utf8');

    expect(script).toContain('kun-runtime-stage-v10');
    expect(script).toContain('stageVersion = 12');
    expect(script).toContain('ideHostRootDependencies');
    expect(script).toContain('kunServeDependencies');
    expect(script).toContain('pruneClaudeAgentSdkBinaries');
    expect(script).toContain('postcss.config.js');
    expect(script).toContain('tailwind.config.js');
    expect(script).toContain('assertTailwindRendererStyles');
    expect(script).toContain('Tailwind CSS was not expanded correctly');
    expect(script).toContain('--omit=optional');
    expect(script).not.toContain("copyRequiredEntry('resources')");
  });
});
