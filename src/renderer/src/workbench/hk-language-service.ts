import instructionSetData from '../../../../docs/instruction_set.json';
import registerSetData from '../../../../docs/register_set.json';

export interface HkCompletionItem {
  label: string;
  kind: 'Keyword' | 'Function' | 'Variable' | 'Snippet';
  insertText: string;
  documentation: string;
}

export interface HkSignatureHelpItem {
  label: string;
  documentation: string;
  parameters: string[];
}

export interface HkMonarchLanguage {
  ignoreCase: boolean;
  tokenizer: Record<string, HkMonarchTokenRule[]>;
}

export type HkMonarchTokenRule = [RegExp, string] | [RegExp, string, string];

export interface HkCCompletionContext {
  defines?: Record<string, string>;
  includeFiles?: string[];
  projectSymbols?: string[];
  structMembers?: Record<string, HkStructMember[]>;
  structVariables?: Record<string, string>;
  memberAccess?: string;
}

export interface HkStructMember {
  name: string;
  type: string;
}

export interface HkHoverContext {
  defines?: Record<string, string>;
  projectSymbols?: string[];
}

interface InstructionDoc {
  mnemonic: string;
  variants: InstructionVariantDoc[];
}

interface InstructionVariantDoc {
  mnemonic: string;
  syntax: string;
  cycles: string;
  flags: string;
  opcodePattern: string;
  maskHex: string;
  valueHex: string;
  notes: string;
}

interface RegisterDoc {
  name: string;
  address: string;
  addressInt: number;
  kind: string;
  description: string;
  aliasOf?: string;
}

interface RawInstructionSet {
  instructions?: Record<string, RawInstruction>;
  instruction_variants?: Record<string, RawInstruction[]>;
}

interface RawInstruction {
  mnemonic?: unknown;
  asm_syntax?: unknown;
  cycles?: unknown;
  flags_affected?: unknown;
  opcode_pattern?: unknown;
  mask_hex?: unknown;
  value_hex?: unknown;
  notes?: unknown;
}

interface RawRegisterSet {
  registers?: Record<string, RawRegister>;
  aliases?: Record<string, unknown>;
}

interface RawRegister {
  name?: unknown;
  address?: unknown;
  address_int?: unknown;
  kind?: unknown;
  description?: unknown;
}

const asmDirectives = ['EQU', 'ORG', 'INCLUDE', 'DB', 'DW', 'END'];
const asmDirectiveSnippets: Record<string, string> = {
  EQU: '${1:NAME} EQU ${2:0x00}',
  ORG: 'ORG ${1:0x0000}',
  INCLUDE: 'INCLUDE "${1:file.inc}"',
  DB: 'DB ${1:0x00}',
  DW: 'DW ${1:0x0000}',
  END: 'END'
};
const asmOperandRegisters = ['A', 'R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'F', 'PC'];
const hkCPreprocessorDirectives = ['define', 'elif', 'else', 'endif', 'error', 'if', 'ifdef', 'ifndef', 'include', 'pragma', 'undef'];
/** Recognized interrupt attribute (optional); preferred entry is *_ISR naming. */
const hkCExtensionKeywords = ['__interrupt', 'interrupt'];
const hkCSdkMacroDocs: Record<string, string> = {
  HK_TRUE: 'HK SDK boolean value 1.',
  HK_FALSE: 'HK SDK boolean value 0.',
  HK_PORT_ALL_BITS: 'All eight GPIO bits: 0xFF.',
  HK_PORT_LOW_NIBBLE: 'Low four GPIO bits: 0x0F.',
  HK_PORT_HIGH_NIBBLE: 'High four GPIO bits: 0xF0.',
  IW1F_T0IF: 'Timer 0 overflow flag mask for IW1F: 0x01.',
  IW1E_T0IE: 'Timer 0 interrupt enable mask for IW1E: 0x01.',
  HK_T0_FLAG_MASK: 'Timer 0 overflow flag mask: 0x01.',
  HK_T0_INTERRUPT_ENABLE_MASK: 'Timer 0 interrupt enable mask: 0x01.',
  HK_T0_PRESCALER_128: 'Timer 0 /128 prescaler setting: 0x1F.',
  HK_T0_OVERFLOW_DEFAULT: 'Timer 0 default overflow value: 0xFF.',
  HK_T0_ISR_VECTOR: 'Timer 0 interrupt vector number: 1.'
};
const hkCSdkFunctionDocs: Record<string, string> = {
  hk_t0_clear_flag: 'Clear the Timer 0 overflow flag.',
  hk_t0_wait_overflow: 'Wait for and clear the next Timer 0 overflow.',
  hk_gpio_a_output: 'Set the Port A output-enable mask.',
  hk_gpio_a_write: 'Write an 8-bit value to Port A.',
  hk_gpio_b_output: 'Set the Port B output-enable mask.',
  hk_gpio_b_write: 'Write an 8-bit value to Port B.'
};
const mojibakeNoteCodePoints = new Set([0x922b, 0xfffd, 0x951b, 0x20ac]);
const instructionDocs = createInstructionDocs(instructionSetData as RawInstructionSet);
const registerDocs = createRegisterDocs(registerSetData as RawRegisterSet);
const instructionByMnemonic = new Map(instructionDocs.map((instruction) => [instruction.mnemonic, instruction]));
const registerByName = new Map(registerDocs.map((register) => [register.name, register]));

export function getAsmCompletionItems(): HkCompletionItem[] {
  return [
    ...instructionDocs.map((instruction) => ({
      label: instruction.mnemonic,
      kind: instruction.variants.some((variant) => hasOperands(variant.syntax)) ? 'Function' as const : 'Keyword' as const,
      insertText: createInstructionSnippet(instruction.variants[0]?.syntax ?? instruction.mnemonic),
      documentation: formatInstructionCompletionDocumentation(instruction)
    })),
    ...asmDirectives.map((directive) => ({
      label: directive,
      kind: 'Keyword' as const,
      insertText: asmDirectiveSnippets[directive] ?? directive,
      documentation: `ASM directive ${directive}`
    })),
    ...asmOperandRegisters.map((register) => ({
      label: register,
      kind: 'Variable' as const,
      insertText: register,
      documentation: `ASM operand register ${register}`
    }))
  ];
}

export function getHkCCompletionItems(context: HkCCompletionContext = {}): HkCompletionItem[] {
  if (context.memberAccess) {
    const structType = context.structVariables?.[context.memberAccess] ?? context.memberAccess;
    const members = findStructMembers(context.structMembers ?? {}, structType);
    return members.map((member) => ({
      label: member.name,
      kind: 'Variable' as const,
      insertText: member.name,
      documentation: `Struct member ${member.name}: ${member.type}`
    }));
  }

  return [
    ...getHkCKeywords().map((keyword) => ({
      label: keyword,
      kind: 'Keyword' as const,
      insertText: keyword,
      documentation: `C keyword ${keyword}`
    })),
    ...Object.entries(context.defines ?? {}).map(([name, value]) => ({
      label: name,
      kind: 'Variable' as const,
      insertText: name,
      documentation: formatProjectDefineDocumentation(name, value)
    })),
    ...getUniqueIncludeFiles(context.includeFiles ?? []).map((includeFile) => ({
      label: includeFile,
      kind: 'Snippet' as const,
      insertText: includeFile,
      documentation: `Project include file ${includeFile}`
    })),
    ...getUniqueProjectSymbols(context.projectSymbols ?? []).map((symbol) => ({
      label: symbol,
      kind: 'Function' as const,
      insertText: symbol,
      documentation: `Project symbol ${symbol}`
    })),
    ...registerDocs.map((register) => ({
      label: register.name,
      kind: 'Variable' as const,
      insertText: register.name,
      documentation: formatRegisterCompletionDocumentation(register)
    })),
    ...Object.entries(hkCSdkMacroDocs).map(([name, documentation]) => ({
      label: name,
      kind: 'Variable' as const,
      insertText: name,
      documentation
    })),
    ...Object.entries(hkCSdkFunctionDocs).map(([name, documentation]) => ({
      label: name,
      kind: 'Function' as const,
      insertText: `${name}($0)`,
      documentation
    })),
    ...getHkCSnippetCompletionItems()
  ];
}

export function getHoverMarkdown(symbol: string, context: HkHoverContext = {}): string | null {
  const define = Object.entries(context.defines ?? {}).find(([name]) => name === symbol);
  if (define) return formatProjectDefineHover(define[0], define[1]);

  if (getUniqueProjectSymbols(context.projectSymbols ?? []).includes(symbol)) {
    return formatProjectSymbolHover(symbol);
  }

  const normalized = symbol.toUpperCase();
  const instruction = instructionByMnemonic.get(normalized);
  if (instruction) return formatInstructionHover(instruction);

  const register = registerByName.get(normalized);
  if (register) return formatRegisterHover(register);

  return null;
}

export function getHkCSignatureHelpItems(): HkSignatureHelpItem[] {
  return [
    {
      label: 'main(void)',
      documentation: 'HK C application entry point.',
      parameters: []
    },
    {
      label: 'T0_ISR(void)',
      documentation:
        'Shared interrupt entry at ORG 0x0008. Name must be ISR, interrupt, or end with _ISR. Optional __interrupt(n) is accepted; n is ignored (one hardware vector).',
      parameters: []
    }
  ];
}

export function getHkAsmMonarchLanguage(): HkMonarchLanguage {
  return {
    ignoreCase: true,
    tokenizer: {
      root: [
        [/;.*/, 'comment'],
        [/[A-Za-z_]\w*:/, 'type.identifier'],
        [new RegExp(`\\b(?:${asmDirectives.join('|')})\\b`, 'i'), 'keyword'],
        [new RegExp(`\\b(?:${instructionDocs.map((instruction) => escapeRegExp(instruction.mnemonic)).join('|')})\\b`, 'i'), 'keyword.control'],
        [new RegExp(`\\b(?:${asmOperandRegisters.map(escapeRegExp).join('|')})\\b`, 'i'), 'variable.predefined'],
        [/(?:0x[0-9a-fA-F]+|[0-9A-Fa-f]+H|\d+)/, 'number']
      ]
    }
  };
}

export function getHkCMonarchLanguage(): HkMonarchLanguage {
  return {
    ignoreCase: false,
    tokenizer: {
      root: [
        [/\/\/.*/, 'comment'],
        [/\/\*/, 'comment', '@comment'],
        [/"([^"\\]|\\.)*$/, 'string.invalid'],
        [/"([^"\\]|\\.)*"/, 'string'],
        [new RegExp(`^\\s*#\\s*(?:${hkCPreprocessorDirectives.join('|')})\\b`), 'keyword.directive'],
        [new RegExp(`\\b(?:${hkCExtensionKeywords.map(escapeRegExp).join('|')})\\b`), 'keyword.control'],
        [new RegExp(`\\b(?:${getHkCKeywords().map(escapeRegExp).join('|')})\\b`), 'keyword'],
        [new RegExp(`\\b(?:${registerDocs.map((register) => escapeRegExp(register.name)).join('|')})\\b`), 'variable.predefined'],
        [/(?:0x[0-9a-fA-F]+|0b[01]+|[01]+b|\d+)/, 'number'],
        [/[A-Za-z_]\w*/, 'identifier']
      ],
      comment: [
        [/[^\/*]+/, 'comment'],
        [/\*\//, 'comment', '@pop'],
        [/[\/*]/, 'comment']
      ]
    }
  };
}

export function getHkCKeywords(): string[] {
  return [
    'struct',
    'enum',
    'typedef',
    'unsigned',
    'char',
    'int',
    'uint8_t',
    'int8_t',
    'uint16_t',
    'int16_t',
    'hk_bool',
    'bool',
    'void',
    'const',
    'volatile',
    'static',
    'return',
    'while',
    'do',
    'for',
    'if',
    'else',
    'switch',
    'case',
    'default',
    'break',
    'continue',
    'true',
    'false'
  ];
}

export function parseHkCStructContext(sources: string[]): {
  structMembers: Record<string, HkStructMember[]>;
  structVariables: Record<string, string>;
} {
  const structMembers: Record<string, HkStructMember[]> = {};
  const structVariables: Record<string, string> = {};

  for (const source of sources) {
    for (const match of source.matchAll(/\bstruct\s+([A-Za-z_]\w*)\s*\{([\s\S]*?)\}/g)) {
      const [, structName, body] = match;
      const members = parseStructMembers(body);
      if (members.length === 0) continue;
      const existing = structMembers[structName] ?? [];
      structMembers[structName] = mergeStructMembers(existing, members);
    }

    for (const match of source.matchAll(/\bstruct\s+([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*(?:[=;,)]|$)/g)) {
      structVariables[match[2]] = match[1];
    }
  }

  return { structMembers, structVariables };
}

function parseStructMembers(body: string): HkStructMember[] {
  const members: HkStructMember[] = [];

  for (const declaration of body.split(';')) {
    const normalized = declaration.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (!normalized) continue;

    const match = /^(.*?)\s+([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?$/.exec(normalized);
    if (!match) continue;

    const [, type, name] = match;
    members.push({ name, type: type.trim() });
  }

  return mergeStructMembers([], members);
}

function mergeStructMembers(existing: HkStructMember[], additions: HkStructMember[]): HkStructMember[] {
  const byName = new Map(existing.map((member) => [member.name, member]));
  for (const member of additions) byName.set(member.name, member);
  return [...byName.values()];
}

function findStructMembers(
  structMembers: Record<string, HkStructMember[]>,
  structType: string
): HkStructMember[] {
  const exact = structMembers[structType];
  if (exact) return exact;
  const key = Object.keys(structMembers).find((candidate) => candidate.toLowerCase() === structType.toLowerCase());
  return key ? structMembers[key] : [];
}

function createInstructionDocs(input: RawInstructionSet): InstructionDoc[] {
  const variantsByMnemonic = input.instruction_variants ?? {};
  const fallbackInstructions = input.instructions ?? {};
  const mnemonics = new Set([
    ...Object.keys(fallbackInstructions),
    ...Object.keys(variantsByMnemonic)
  ]);

  return [...mnemonics]
    .map((mnemonic) => {
      const rawVariants = variantsByMnemonic[mnemonic] ?? [fallbackInstructions[mnemonic]].filter(Boolean);
      return {
        mnemonic: mnemonic.toUpperCase(),
        variants: rawVariants.map((variant) => normalizeInstructionVariant(variant, mnemonic))
      };
    })
    .filter((instruction) => instruction.variants.length > 0)
    .sort((left, right) => left.mnemonic.localeCompare(right.mnemonic));
}

function normalizeInstructionVariant(raw: RawInstruction, fallbackMnemonic: string): InstructionVariantDoc {
  const mnemonic = readString(raw.mnemonic, fallbackMnemonic).toUpperCase();
  return {
    mnemonic,
    syntax: readString(raw.asm_syntax, mnemonic),
    cycles: readString(raw.cycles),
    flags: readString(raw.flags_affected),
    opcodePattern: readString(raw.opcode_pattern),
    maskHex: readString(raw.mask_hex),
    valueHex: readString(raw.value_hex),
    notes: sanitizeNotes(readString(raw.notes))
  };
}

function createRegisterDocs(input: RawRegisterSet): RegisterDoc[] {
  const registers = Object.entries(input.registers ?? {}).map(([_key, raw]) => normalizeRegister(raw));
  const aliases: RegisterDoc[] = Object.entries(input.aliases ?? {})
    .flatMap(([alias, target]) => {
      const targetName = readString(target).toUpperCase();
      const targetRegister = registers.find((register) => register.name === targetName);
      if (!targetRegister) return [];
      return [{
        ...targetRegister,
        name: alias.toUpperCase(),
        aliasOf: targetRegister.name,
        description: `Alias of ${targetRegister.name}. ${targetRegister.description}`
      }];
    });

  return [...registers, ...aliases].sort((left, right) => {
    if (left.addressInt !== right.addressInt) return left.addressInt - right.addressInt;
    return left.name.localeCompare(right.name);
  });
}

function normalizeRegister(raw: RawRegister): RegisterDoc {
  return {
    name: readString(raw.name).toUpperCase(),
    address: readString(raw.address),
    addressInt: readNumber(raw.address_int),
    kind: readString(raw.kind, 'SFR').toUpperCase(),
    description: readString(raw.description)
  };
}

function formatInstructionCompletionDocumentation(instruction: InstructionDoc): string {
  return instruction.variants.map(formatInstructionVariantSummary).join('\n');
}

function formatInstructionHover(instruction: InstructionDoc): string {
  return [
    `**${instruction.mnemonic}**`,
    '',
    ...instruction.variants.flatMap((variant) => [
      `Syntax: \`${variant.syntax}\``,
      variant.cycles ? `Cycles: ${variant.cycles}` : '',
      variant.flags ? `Flags: ${variant.flags}` : '',
      variant.valueHex || variant.maskHex ? `Opcode: ${variant.valueHex || 'unknown'} mask ${variant.maskHex || 'unknown'}` : '',
      variant.opcodePattern ? `Pattern: \`${variant.opcodePattern.trim()}\`` : '',
      variant.notes,
      ''
    ])
  ].filter(Boolean).join('\n');
}

function formatInstructionVariantSummary(variant: InstructionVariantDoc): string {
  const flags = variant.flags ? ` Flags: ${variant.flags}.` : '';
  const opcode = variant.valueHex ? ` Opcode: ${variant.valueHex}.` : '';
  return `${variant.syntax}.${flags} Cycles: ${variant.cycles || 'unknown'}.${opcode}`;
}

function formatRegisterCompletionDocumentation(register: RegisterDoc): string {
  const alias = register.aliasOf ? ` Alias of ${register.aliasOf}.` : '';
  return `${register.kind} ${register.name} @ ${register.address}.${alias} ${register.description}`.trim();
}

function formatProjectDefineDocumentation(name: string, value: string): string {
  return value === '1' ? `Project define ${name}` : `Project define ${name} = ${value}`;
}

function getUniqueProjectSymbols(symbols: string[]): string[] {
  return [...new Set(symbols.filter((symbol) => /^[A-Za-z_]\w*$/.test(symbol)))];
}

function getUniqueIncludeFiles(includeFiles: string[]): string[] {
  return [...new Set(includeFiles
    .map((includeFile) => includeFile.replace(/\\/g, '/').trim())
    .filter((includeFile) => /\.(h|inc)$/i.test(includeFile)))];
}

function formatProjectDefineHover(name: string, value: string): string {
  return [
    `**${name}**`,
    '',
    value === '1' ? 'Project define enabled.' : `Project define: \`${value}\``
  ].join('\n');
}

function formatProjectSymbolHover(symbol: string): string {
  return [
    `**${symbol}**`,
    '',
    'Project symbol.'
  ].join('\n');
}

function getHkCSnippetCompletionItems(): HkCompletionItem[] {
  return [
    {
      label: 'hk-main',
      kind: 'Snippet',
      insertText: '#include "hk64s8x.h"\n\nvoid main(void) {\n    ${1:// init}\n    while (1) {\n        ${2:// loop}\n    }\n}\n',
      documentation: 'HK64S8x C main file skeleton.'
    },
    {
      label: 'hk-gpio-output',
      kind: 'Snippet',
      insertText: 'PA_POE |= ${1:0x01};\nPA_PIO |= ${1:0x01};',
      documentation: 'Enable PA output and drive a GPIO bit high.'
    },
    {
      label: 'hk-delay-loop',
      kind: 'Snippet',
      insertText:
        'unsigned char ${1:i};\nunsigned char ${2:j};\nfor (${1:i} = 0; ${1:i} < ${3:200}; ${1:i}++) {\n    for (${2:j} = 0; ${2:j} < ${3:200}; ${2:j}++) {\n        ;\n    }\n}',
      documentation: 'Busy-wait delay using 8-bit nested loops (HK C subset).'
    },
    {
      label: 'hk-interrupt-handler',
      kind: 'Snippet',
      insertText:
        '/* Shared hardware vector ORG 0x0008 - name must be ISR / interrupt / *_ISR */\nvoid ${1:T0_ISR}(void) {\n    ${2:// clear flag}\n}',
      documentation: 'HK C interrupt handler (hooks ORG 0x0008 via ISR naming).'
    },
    {
      label: 'hk-option-read',
      kind: 'Snippet',
      insertText: 'unsigned char ${1:value} = ${2:OPT_LVR};',
      documentation: 'Read an OPTION register macro.'
    }
  ];
}

function formatRegisterHover(register: RegisterDoc): string {
  return [
    `**${register.name}**`,
    '',
    register.aliasOf ? `Alias of ${register.aliasOf}` : '',
    `${register.kind} address: \`${register.address}\``,
    register.description
  ].filter(Boolean).join('\n');
}

function createInstructionSnippet(syntax: string): string {
  const trimmed = syntax.trim();
  const [mnemonic = '', ...rest] = trimmed.split(/\s+/);
  const operands = rest.join(' ').trim();
  if (!operands) return mnemonic;

  return `${mnemonic} ${operands
    .split(',')
    .map((operand, index) => `\${${index + 1}:${operand.trim()}}`)
    .join(',')}`;
}

function hasOperands(syntax: string): boolean {
  return /\s+\S+/.test(syntax.trim());
}

function sanitizeNotes(value: string): string {
  if (!value) return '';
  if ([...value].some((character) => mojibakeNoteCodePoints.has(character.codePointAt(0) ?? 0))) return '';
  return value.trim();
}

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function readNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
