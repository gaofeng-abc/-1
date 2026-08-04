import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('package electron entry', () => {
  it('keeps the package, lock file, and release directory on one public version', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')
    ) as {
      version?: string;
      build?: {
        directories?: { output?: string };
        win?: { target?: string | string[] };
      };
    };
    const lock = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package-lock.json'), 'utf8')
    ) as { version?: string; packages?: Record<string, { version?: string }> };

    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages?.['']?.version).toBe(pkg.version);
    expect(pkg.build?.directories?.output).toBe(`release/${pkg.version}`);
    expect(pkg.build?.win?.target).toEqual(['nsis', 'portable']);
  });

  it('points Electron at the electron-vite main output', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { main?: string };

    expect(pkg.main).toBe('out/main/index.js');
  });

  it('defines Windows installer packaging through electron-builder', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')
    ) as {
      version?: string;
      scripts?: Record<string, string>;
      build?: {
        directories?: { output?: string };
        win?: { target?: string | string[]; signAndEditExecutable?: boolean };
        extraResources?: Array<{ from?: string; to?: string }>;
        compression?: string;
        afterPack?: string;
        nsis?: { allowElevation?: boolean; include?: string; perMachine?: boolean };
      };
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    expect(pkg.scripts?.build).toBe(
      'node scripts/run-utf8.cjs npm run check:encoding && node scripts/run-utf8.cjs tsc --noEmit && node scripts/run-utf8.cjs electron-vite build'
    );
    expect(pkg.scripts?.['build:kun-runtime']).toBe('node scripts/build-kun-runtime.cjs');
    expect(pkg.scripts?.dist).toBe(
      'node scripts/run-utf8.cjs npm run build && node scripts/run-utf8.cjs npm run build:kun-runtime && node scripts/run-utf8.cjs electron-builder --win --x64 --publish never'
    );
    expect(pkg.scripts?.cli).toBe('node out/main/cli.js');
    expect(pkg.build?.directories?.output).toBe(`release/${pkg.version}`);
    expect(pkg.build?.compression).toBe('maximum');
    expect(pkg.build?.afterPack).toBe('scripts/after-pack.cjs');
    expect(pkg.build?.win?.target).toEqual(['nsis', 'portable']);
    expect(pkg.build?.win?.signAndEditExecutable).toBe(false);
    expect(pkg.build?.extraResources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          from: 'mcu',
          to: 'mcu'
        }),
        expect.objectContaining({
          from: 'build/Kun-0.2.23-runtime.zip',
          to: 'Kun-0.2.23-runtime.zip'
        })
      ])
    );
    expect(pkg.build?.nsis?.perMachine).toBe(true);
    expect(pkg.build?.nsis?.allowElevation).toBe(true);
    expect(pkg.build?.nsis?.include).toBe('build/installer.nsh');
    expect(readFileSync(resolve(process.cwd(), 'build/installer.nsh'), 'utf8')).toContain(
      'InstallDir "C:\\Program Files\\HK_C_Compiler"'
    );
    expect(readFileSync(resolve(process.cwd(), 'build/installer.nsh'), 'utf8')).toContain(
      'WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "C:\\Program Files\\HK_C_Compiler"'
    );
    expect(readFileSync(resolve(process.cwd(), 'scripts/build-kun-runtime.cjs'), 'utf8')).toContain(
      'kun-runtime-stage-v10'
    );
    expect(readFileSync(resolve(process.cwd(), 'scripts/build-kun-runtime.cjs'), 'utf8')).toContain(
      'Kun-0.2.23-runtime.zip'
    );
    expect(readFileSync(resolve(process.cwd(), 'scripts/build-kun-runtime.cjs'), 'utf8')).toContain(
      'without nested Electron runtime'
    );
    expect(readFileSync(resolve(process.cwd(), 'scripts/build-kun-runtime.cjs'), 'utf8')).toContain(
      'out/main/ide-host.js'
    );
    expect(readFileSync(resolve(process.cwd(), 'scripts/build-kun-runtime.cjs'), 'utf8')).toContain(
      'pruneClaudeAgentSdkBinaries'
    );
    expect(readFileSync(resolve(process.cwd(), 'scripts/after-pack.cjs'), 'utf8')).toContain('zh-CN.pak');
    expect(readFileSync(resolve(process.cwd(), 'scripts/after-pack.cjs'), 'utf8')).toContain('en-US.pak');
    expect(Object.keys(pkg.dependencies ?? {})).toEqual(['serialport']);
    for (const rendererDependency of ['@monaco-editor/react', 'monaco-editor', 'react', 'react-dom', 'lucide-react']) {
      expect(pkg.devDependencies?.[rendererDependency]).toBeTruthy();
      expect(pkg.dependencies?.[rendererDependency]).toBeUndefined();
    }
  });

  it('exposes the encoding guard as a standalone script', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { scripts?: Record<string, string> };

    expect(pkg.scripts?.['check:encoding']).toBe('node scripts/check-encoding.cjs');
    expect(readFileSync(resolve(process.cwd(), 'scripts/check-encoding.cjs'), 'utf8')).toContain(
      'checkEncoding'
    );
  });

  it('exposes the deterministic Electron runtime smoke check', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { scripts?: Record<string, string> };

    expect(pkg.scripts?.['smoke:runtime']).toBe(
      'node scripts/run-utf8.cjs electron .codex-run/keil-mdk-runtime-check.cjs'
    );
    expect(readFileSync(resolve(process.cwd(), '.codex-run/keil-mdk-runtime-check.cjs'), 'utf8')).toContain(
      'keil-mdk-current.png'
    );
  });

  it('routes terminal-facing commands through the UTF-8 console wrapper', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { scripts?: Record<string, string> };

    expect(pkg.scripts?.test).toBe('node scripts/run-utf8.cjs vitest run');
    expect(pkg.scripts?.typecheck).toBe('node scripts/run-utf8.cjs tsc --noEmit');
    expect(readFileSync(resolve(process.cwd(), 'scripts/run-utf8.cjs'), 'utf8')).toContain('chcp 65001');
  });

  it('externalizes native serialport modules from the Electron main bundle', () => {
    const config = readFileSync(resolve(process.cwd(), 'electron.vite.config.ts'), 'utf8');

    expect(config).toContain('external');
    expect(config).toContain('serialport');
    expect(config).toContain('@serialport/bindings-cpp');
  });

  it('builds the standalone CLI entry with electron-vite main outputs', () => {
    const config = readFileSync(resolve(process.cwd(), 'electron.vite.config.ts'), 'utf8');

    expect(config).toContain('index: resolve(__dirname,');
    expect(config).toContain('cli: resolve(__dirname,');
    expect(config).toContain('src/main/cli.ts');
  });
});
