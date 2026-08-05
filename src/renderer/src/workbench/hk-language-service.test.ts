import { describe, expect, it } from 'vitest';
import {
  getAsmCompletionItems,
  getHkAsmMonarchLanguage,
  getHkCMonarchLanguage,
  getHkCCompletionItems,
  getHkCSignatureHelpItems,
  getHoverMarkdown,
  parseHkCStructContext
} from './hk-language-service';

describe('HK Monaco language service helpers', () => {
  it('provides ASM instruction completion from the HK instruction set data', () => {
    const completions = getAsmCompletionItems();
    const labels = completions.map((item) => item.label);

    expect(labels.length).toBeGreaterThanOrEqual(55);
    expect(labels).toEqual(expect.arrayContaining(['NOP', 'ADD', 'MOV', 'TABL', 'BTSNZ', 'CALL']));
    expect(completions.find((item) => item.label === 'MOV')?.insertText).toBe('MOV ${1:A},${2:R}');
    expect(completions.find((item) => item.label === 'ADD')?.documentation).toContain('ADD A,#K');
    expect(completions.find((item) => item.label === 'ADD')?.documentation).toContain('Flags: C,DC,Z,OV');
  });

  it('provides ASM directive and register operand completion alongside instructions', () => {
    const completions = getAsmCompletionItems();
    const labels = completions.map((item) => item.label);

    expect(labels).toEqual(expect.arrayContaining(['ORG', 'INCLUDE', 'DB', 'DW', 'A', 'R0', 'R1', 'PC']));
    expect(completions.find((item) => item.label === 'ORG')).toMatchObject({
      kind: 'Keyword',
      insertText: 'ORG ${1:0x0000}'
    });
    expect(completions.find((item) => item.label === 'A')).toMatchObject({
      kind: 'Variable',
      insertText: 'A',
      documentation: 'ASM operand register A'
    });
  });

  it('provides C register macro completion for SFR, OPTION, and compatibility alias symbols', () => {
    const labels = getHkCCompletionItems().map((item) => item.label);

    expect(labels.length).toBeGreaterThanOrEqual(110);
    expect(labels).toEqual(expect.arrayContaining(['SCK_PS', 'PA_PPU', 'OPT_LVR', 'P0_PPU']));
    expect(getHkCCompletionItems().find((item) => item.label === 'P0_PPU')?.documentation).toContain('Alias of PA_PPU');
  });

  it('provides HK C keyword and project define completion alongside register macros', () => {
    const completions = getHkCCompletionItems({
      defines: {
        F_CPU: '16000000',
        USE_UART0: '1'
      },
      projectSymbols: ['initClock', 'delay_loop']
    });
    const labels = completions.map((item) => item.label);

    expect(labels).toEqual(expect.arrayContaining([
      'struct',
      'enum',
      'for',
      'switch',
      'typedef',
      'uint8_t',
      'hk_bool',
      'bool',
      'true',
      'false',
      'volatile',
      'return',
      'F_CPU',
      'USE_UART0',
      'PA_PPU',
      'initClock',
      'delay_loop'
    ]));
    expect(completions.find((item) => item.label === 'struct')).toMatchObject({
      kind: 'Keyword',
      insertText: 'struct'
    });
    expect(completions.find((item) => item.label === 'F_CPU')).toMatchObject({
      kind: 'Variable',
      insertText: 'F_CPU',
      documentation: 'Project define F_CPU = 16000000'
    });
    expect(completions.find((item) => item.label === 'USE_UART0')?.documentation).toBe(
      'Project define USE_UART0'
    );
    expect(completions.find((item) => item.label === 'initClock')).toMatchObject({
      kind: 'Function',
      insertText: 'initClock',
      documentation: 'Project symbol initClock'
    });
  });

  it('provides common SDK masks and helper functions from hk64s8x.h', () => {
    const completions = getHkCCompletionItems();

    expect(completions.find((item) => item.label === 'HK_T0_FLAG_MASK')).toMatchObject({
      kind: 'Variable',
      insertText: 'HK_T0_FLAG_MASK'
    });
    expect(completions.find((item) => item.label === 'hk_gpio_a_write')).toMatchObject({
      kind: 'Function',
      insertText: 'hk_gpio_a_write($0)'
    });
  });

  it('parses struct declarations and offers members after a variable access', () => {
    const context = parseHkCStructContext([`
      struct GpioConfig {
        unsigned char mode;
        unsigned char pull;
        unsigned int period;
      };
      struct GpioConfig cfg;
    `]);

    expect(context.structVariables).toEqual({ cfg: 'GpioConfig' });
    expect(context.structMembers.GpioConfig).toEqual([
      { name: 'mode', type: 'unsigned char' },
      { name: 'pull', type: 'unsigned char' },
      { name: 'period', type: 'unsigned int' }
    ]);

    const completions = getHkCCompletionItems({ ...context, memberAccess: 'cfg' });
    expect(completions.map((item) => item.label)).toEqual(['mode', 'pull', 'period']);
    expect(completions[2].documentation).toContain('unsigned int');
  });

  it('provides include file completion from project include paths and headers', () => {
    const completions = getHkCCompletionItems({
      includeFiles: ['HK64S8101.h', 'drivers/led.h', 'drivers/led.h', 'notes.txt']
    });
    const includeLabels = completions
      .filter((item) => item.documentation.startsWith('Project include file'))
      .map((item) => item.label);

    expect(includeLabels).toEqual(['HK64S8101.h', 'drivers/led.h']);
    expect(completions.find((item) => item.label === 'HK64S8101.h')).toMatchObject({
      kind: 'Snippet',
      insertText: 'HK64S8101.h',
      documentation: 'Project include file HK64S8101.h'
    });
  });

  it('provides HK C snippets for embedded startup, GPIO, delay, interrupt, and OPTION patterns', () => {
    const completions = getHkCCompletionItems();
    const snippets = completions.filter((item) => item.kind === 'Snippet');
    const labels = snippets.map((item) => item.label);

    expect(labels).toEqual(expect.arrayContaining([
      'hk-main',
      'hk-gpio-output',
      'hk-delay-loop',
      'hk-interrupt-handler',
      'hk-option-read'
    ]));
    expect(labels).not.toContain('hk-mtp-read');
    expect(snippets.find((item) => item.label === 'hk-main')?.insertText).toContain('void main(void)');
    expect(snippets.find((item) => item.label === 'hk-gpio-output')?.insertText).toContain('PA_POE');
    expect(snippets.find((item) => item.label === 'hk-delay-loop')?.insertText).toContain('unsigned char');
    expect(snippets.find((item) => item.label === 'hk-interrupt-handler')?.insertText).toContain('T0_ISR');
    expect(snippets.find((item) => item.label === 'hk-interrupt-handler')?.insertText).not.toContain('__interrupt');
    expect(snippets.find((item) => item.label === 'hk-option-read')?.documentation).toContain('OPTION');
  });

  it('returns hover markdown for known instructions, variants, registers, and aliases', () => {
    expect(getHoverMarkdown('ADD')).toContain('**ADD**');
    expect(getHoverMarkdown('ADD')).toContain('ADD A,#K');
    expect(getHoverMarkdown('ADD')).toContain('Opcode:');
    expect(getHoverMarkdown('MOV')).toContain('MOV A,R');
    expect(getHoverMarkdown('SCK_PS')).toContain('SFR');
    expect(getHoverMarkdown('P0_PPU')).toContain('Alias of PA_PPU');
    expect(getHoverMarkdown('UNKNOWN_SYMBOL')).toBeNull();
  });

  it('returns hover markdown for project defines when HK C context is provided', () => {
    expect(getHoverMarkdown('F_CPU', { defines: { F_CPU: '16000000' } })).toBe(
      '**F_CPU**\n\nProject define: `16000000`'
    );
    expect(getHoverMarkdown('USE_UART0', { defines: { USE_UART0: '1' } })).toBe(
      '**USE_UART0**\n\nProject define enabled.'
    );
  });

  it('returns hover markdown for project symbols when HK C context is provided', () => {
    expect(getHoverMarkdown('initClock', { projectSymbols: ['initClock', 'delay_loop'] })).toBe(
      '**initClock**\n\nProject symbol.'
    );
    expect(getHoverMarkdown('delay_loop', { projectSymbols: ['initClock', 'delay_loop'] })).toBe(
      '**delay_loop**\n\nProject symbol.'
    );
  });

  it('provides HK C signature help for main and shared ISR entry', () => {
    const signatures = getHkCSignatureHelpItems();
    const labels = signatures.map((item) => item.label);

    expect(labels).toEqual(expect.arrayContaining(['main(void)', 'T0_ISR(void)']));
    expect(labels).not.toContain('__interrupt(vector)');
    expect(labels).not.toContain('HK_MTP_READ(address)');
    expect(signatures.find((item) => item.label === 'T0_ISR(void)')?.documentation).toContain('0x0008');
  });

  it('defines tokenizer rules for HK ASM comments, numbers, labels, directives, and all data instructions', () => {
    const language = getHkAsmMonarchLanguage();

    expect(language.ignoreCase).toBe(true);
    expect(language.tokenizer.root[0]).toEqual([/;.*/, 'comment']);
    expect(language.tokenizer.root[1]).toEqual([/[A-Za-z_]\w*:/, 'type.identifier']);
    const directiveRule = language.tokenizer.root.find(([_pattern, token]) => token === 'keyword')?.[0];
    const instructionRule = language.tokenizer.root.find(([_pattern, token]) => token === 'keyword.control')?.[0];
    const registerRule = language.tokenizer.root.find(([_pattern, token]) => token === 'variable.predefined')?.[0];
    const numberRule = language.tokenizer.root.find(([_pattern, token]) => token === 'number')?.[0];

    expect(directiveRule?.test('ORG')).toBe(true);
    expect(directiveRule?.test('include')).toBe(true);
    expect(instructionRule?.test('MOV')).toBe(true);
    expect(instructionRule?.test('TABL')).toBe(true);
    expect(instructionRule?.test('BTSNZ')).toBe(true);
    expect(registerRule?.test('A')).toBe(true);
    expect(registerRule?.test('R0')).toBe(true);
    expect(registerRule?.test('PC')).toBe(true);
    expect(numberRule?.test('0x12')).toBe(true);
    expect(numberRule?.test('12H')).toBe(true);
  });

  it('defines tokenizer rules for HK C comments, directives, HK keywords, registers, strings, and numbers', () => {
    const language = getHkCMonarchLanguage();

    expect(language.ignoreCase).toBe(false);
    expect(language.tokenizer.root[0]).toEqual([/\/\/.*/, 'comment']);
    expect(language.tokenizer.root[1]).toEqual([/\/\*/, 'comment', '@comment']);
    expect(language.tokenizer.root[2]).toEqual([/"([^"\\]|\\.)*$/, 'string.invalid']);
    expect(language.tokenizer.comment).toEqual([
      [/[^\/*]+/, 'comment'],
      [/\*\//, 'comment', '@pop'],
      [/[\/*]/, 'comment']
    ]);

    const preprocessorRule = language.tokenizer.root.find(([_pattern, token]) => token === 'keyword.directive')?.[0];
    const hkKeywordRule = language.tokenizer.root.find(([_pattern, token]) => token === 'keyword.control')?.[0];
    const registerRule = language.tokenizer.root.find(([_pattern, token]) => token === 'variable.predefined')?.[0];
    const numberRule = language.tokenizer.root.find(([_pattern, token]) => token === 'number')?.[0];
    const stringRule = language.tokenizer.root.find(([_pattern, token]) => token === 'string')?.[0];

    expect(preprocessorRule?.test('#include')).toBe(true);
    expect(preprocessorRule?.test('#pragma')).toBe(true);
    expect(hkKeywordRule?.test('__interrupt')).toBe(true);
    expect(hkKeywordRule?.test('interrupt')).toBe(true);
    expect(hkKeywordRule?.test('__sfr')).toBe(false);
    expect(registerRule?.test('PA_PPU')).toBe(true);
    expect(registerRule?.test('OPT_LVR')).toBe(true);
    expect(numberRule?.test('0x12')).toBe(true);
    expect(numberRule?.test('1010b')).toBe(true);
    expect(stringRule?.test('"HK64S8x"')).toBe(true);
  });
});
