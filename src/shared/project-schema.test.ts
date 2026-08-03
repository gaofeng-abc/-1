import { describe, expect, it } from 'vitest';
import { createDefaultProject, normalizeProject } from './project-schema';

describe('project schema', () => {
  it('creates a version 2 HK64S103 project with C main defaults', () => {
    const project = createDefaultProject('demo');

    expect(project.version).toBe(2);
    expect(project.target.mcu).toBe('HK64S103');
    expect(project.target.package).toBe('Unconfirmed');
    expect(project.target.clockHz).toBe(16000000);
    expect(project.target.sfrBytes).toBe(128);
    expect(project.target.sramBytes).toBe(64);
    expect(project.target.mtpBytes).toBe(2048);
    expect(project.files).toContainEqual({
      path: 'src/main.c',
      type: 'c',
      role: 'main'
    });
    expect(project.files.some((file) => file.type === 'header')).toBe(false);
    expect(project.includePaths).toEqual(['include']);
    expect(project.build.outputFormat).toBe('BIN + HEX + MAP');
    expect(project.build.labelsCaseSensitive).toBe(true);
    expect(project.build.outputFiles).toEqual({
      bin: true,
      hex: true,
      lst: true,
      map: true,
      lib: false,
      asm: true
    });
    expect(project.debug).toMatchObject({
      simulator: 'software',
      command: 'software-sim',
      arguments: '--mode software'
    });
    expect(project.flash.baudRate).toBe(115200);
    expect(project.flash.timeoutMs).toBe(300);
    expect(project.flash.retryCount).toBe(3);
    expect(project.flash.requireHandshake).toBe(false);
    expect(project.flash.verifyAfterMtp).toBe(true);
    expect(project.flash.staleBuildPolicy).toBe('block');
  });

  it('normalizes flash timeout and retry bounds from V2 projects', () => {
    const project = normalizeProject({
      ...createDefaultProject('writer-config'),
      flash: {
        ...createDefaultProject('writer-config').flash,
        timeoutMs: 5,
        retryCount: 99
      }
    });

    expect(project.flash.timeoutMs).toBe(50);
    expect(project.flash.retryCount).toBe(20);
    expect(project.flash.verifyAfterMtp).toBe(true);
  });

  it('keeps an explicit MTP read-back verification choice', () => {
    const project = normalizeProject({
      ...createDefaultProject('no-mtp-verify'),
      flash: {
        ...createDefaultProject('no-mtp-verify').flash,
        verifyAfterMtp: false
      }
    });

    expect(project.flash.verifyAfterMtp).toBe(false);
  });

  it('migrates a V1 ASM project into the V2 shape', () => {
    const project = normalizeProject({
      name: 'legacy',
      files: ['main.asm'],
      build_path: 'build',
      settings: {
        mcu_type: 'HK64S8102',
        inc_path: 'include',
        macros: 'DEBUG=1',
        generate_list_file: true,
        generate_symbol_table: true,
        labels_case_sensitive: false,
        output_format: 'BIN + HEX',
        simulator: '\u786c\u4ef6\u4eff\u771f'
      }
    });

    expect(project.version).toBe(2);
    expect(project.target.mcu).toBe('HK64S8102');
    expect(project.files).toContainEqual({
      path: 'main.asm',
      type: 'asm',
      role: 'source'
    });
    expect(project.includePaths).toEqual(['include']);
    expect(project.defines).toEqual({ DEBUG: '1' });
    expect(project.build.generateListFile).toBe(true);
    expect(project.build.generateSymbolTable).toBe(true);
    expect(project.build.labelsCaseSensitive).toBe(false);
    expect(project.debug.simulator).toBe('hardware');
  });
});
