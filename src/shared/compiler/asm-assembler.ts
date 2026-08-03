export type AsmDiagnosticSeverity = 'error' | 'warning' | 'info';

export interface AsmDiagnostic {
  severity: AsmDiagnosticSeverity;
  code: string;
  message: string;
  sourceName: string;
  line: number;
  column?: number;
}

export interface AsmSymbol {
  value: number;
  kind: 'label' | 'equ';
  sourceName: string;
  line: number;
  external?: boolean;
}

export interface AsmWord {
  address: number;
  value: number;
  sourceName?: string;
  sourceLine: number;
}

export interface AsmByte {
  address: number;
  value: number;
  sourceName?: string;
  sourceLine: number;
}

export interface AsmSourceMapEntry {
  address: number;
  sourceName: string;
  line: number;
  text: string;
  machineBytes: number[];
}

export interface AsmAssembleResult {
  diagnostics: AsmDiagnostic[];
  symbols: Record<string, AsmSymbol>;
  words: AsmWord[];
  bytes: AsmByte[];
  binary: Uint8Array;
  hex: string;
  map: string;
  lst: string;
  sym: string;
  sourceMap: AsmSourceMapEntry[];
}

export interface AsmAssembleOptions {
  sourceName: string;
  /** Relocate every ORG-based code address by this MTP word offset. */
  baseAddress?: number;
  /** Symbols supplied by the project linker for unresolved cross-unit references. */
  externalSymbols?: Record<string, number>;
  /** Defaults to true. When false, labels and EQU symbols are matched without case sensitivity. */
  labelsCaseSensitive?: boolean;
  resolveInclude?: (
    includePath: string,
    fromSourceName: string
  ) => string | { sourceName: string; source: string } | null;
  codeRange?: {
    start: number;
    end: number;
  };
}

interface ParsedLine {
  sourceName: string;
  line: number;
  /** 1-based column of the first non-whitespace content on the source line. */
  column: number;
  /** 1-based columns for each operand in `args` (points at the operand text). */
  argColumns: number[];
  text: string;
  label?: string;
  op?: string;
  args: string[];
  originalInstruction: string;
}

interface EmitUnit {
  address: number;
  /**
   * Human-readable/listing order for instruction words, e.g. 0x7212 as "72 12".
   * MTP output bytes are generated separately because the programmer expects
   * little-endian word bytes.
   */
  bytes: number[];
  word?: number;
  sourceName: string;
  sourceLine: number;
  sourceColumn?: number;
  listingText: string;
}

type WordOperandKind = 'none' | 'k8' | 'r8' | 'k10' | 'r8bit';

const WORD_INSTRUCTIONS: Record<string, { base: number; operand?: WordOperandKind }> = {
  NOP: { base: 0x0000, operand: 'none' },
  RET: { base: 0xa000, operand: 'none' },
  RETI: { base: 0xa200, operand: 'none' },
  CLRWDT: { base: 0xa300, operand: 'none' },
  STOP: { base: 0xa500, operand: 'none' },
  TABL: { base: 0xa600, operand: 'none' },
  TABH: { base: 0xa700, operand: 'none' },
  ADD: { base: 0x1000, operand: 'k8' },
  SUB: { base: 0x2000, operand: 'k8' },
  AND: { base: 0x3000, operand: 'k8' },
  OR: { base: 0x4000, operand: 'k8' },
  XOR: { base: 0x4300, operand: 'k8' },
  ADDR: { base: 0x1200, operand: 'r8' },
  SUBR: { base: 0x2200, operand: 'r8' },
  ANDR: { base: 0x3200, operand: 'r8' },
  ORR: { base: 0x4200, operand: 'r8' },
  XORR: { base: 0x4500, operand: 'r8' },
  CLR: { base: 0x3300, operand: 'r8' },
  SET: { base: 0x3400, operand: 'r8' },
  CPL: { base: 0x3500, operand: 'r8' },
  CPLR: { base: 0x3600, operand: 'r8' },
  BCLR: { base: 0x4800, operand: 'r8bit' },
  BSET: { base: 0x5800, operand: 'r8bit' },
  BCPL: { base: 0x6800, operand: 'r8bit' },
  INC: { base: 0x5000, operand: 'r8' },
  INCR: { base: 0x5100, operand: 'r8' },
  INCSZ: { base: 0x5200, operand: 'r8' },
  INCSZR: { base: 0x5300, operand: 'r8' },
  DEC: { base: 0x5400, operand: 'r8' },
  DECR: { base: 0x5500, operand: 'r8' },
  DECSZ: { base: 0x5600, operand: 'r8' },
  DECSZR: { base: 0x5700, operand: 'r8' },
  RLC: { base: 0x6000, operand: 'r8' },
  RLCR: { base: 0x6100, operand: 'r8' },
  RL: { base: 0x6200, operand: 'r8' },
  RLR: { base: 0x6300, operand: 'r8' },
  RRC: { base: 0x6400, operand: 'r8' },
  RRCR: { base: 0x6500, operand: 'r8' },
  RR: { base: 0x6600, operand: 'r8' },
  RRR: { base: 0x6700, operand: 'r8' },
  XCH: { base: 0x7400, operand: 'r8' },
  SWAP: { base: 0x7500, operand: 'r8' },
  SWAPR: { base: 0x7600, operand: 'r8' },
  BTSZ: { base: 0x7800, operand: 'r8bit' },
  BTSNZ: { base: 0x9800, operand: 'r8bit' },
  SZ: { base: 0x9300, operand: 'r8' },
  SZR: { base: 0x9200, operand: 'r8' },
  SE: { base: 0x9000, operand: 'r8' },
  CALL: { base: 0xe000, operand: 'k10' },
  JMP: { base: 0xc000, operand: 'k10' }
};

export function assembleAsm(source: string, options: AsmAssembleOptions): AsmAssembleResult {
  const diagnostics: AsmDiagnostic[] = [];
  const baseAddress = options.baseAddress ?? 0;
  const parsedLines = expandIncludes(
    parseLines(source, options.sourceName),
    diagnostics,
    options,
    new Set([options.sourceName])
  );
  const labelsCaseSensitive = options.labelsCaseSensitive !== false;
  const externalSymbols = labelsCaseSensitive
    ? (options.externalSymbols ?? {})
    : Object.fromEntries(
      Object.entries(options.externalSymbols ?? {}).map(([name, value]) => [name.toLowerCase(), value])
    );
  normalizeLabelCasing(parsedLines, labelsCaseSensitive, Object.keys(externalSymbols));
  const symbols = collectSymbols(
    parsedLines,
    diagnostics,
    labelsCaseSensitive,
    baseAddress,
    externalSymbols
  );
  const units = emitUnits(parsedLines, symbols, diagnostics, baseAddress);
  validateCodeRange(units, options.codeRange, diagnostics);
  const words = units
    .filter((unit) => typeof unit.word === 'number')
    .map((unit) => ({
      address: unit.address,
      value: unit.word as number,
      sourceName: unit.sourceName,
      sourceLine: unit.sourceLine
    }));
  const bytes = units.flatMap((unit) =>
    getOutputBytes(unit).map((value, index) => ({
      address: unit.address * 2 + index,
      value,
      sourceName: unit.sourceName,
      sourceLine: unit.sourceLine
    }))
  );
  const binary = createBinary(units);
  const sourceMap = createSourceMap(units);

  return {
    diagnostics,
    symbols,
    words,
    bytes,
    binary,
    hex: createIntelHex(bytes),
    map: createMap(symbols),
    lst: createList(units),
    sym: createSymbols(symbols),
    sourceMap
  };
}

export interface AsmMergeOptions {
  sourceName: string;
  codeRange?: AsmAssembleOptions['codeRange'];
}

/**
 * Merge independently assembled, already-relocated source units into one
 * image. The assembler deliberately keeps unit assembly independent so C
 * frontend diagnostics remain source-local; this step is the project linker.
 */
export function mergeAsmResults(
  results: AsmAssembleResult[],
  options: AsmMergeOptions
): AsmAssembleResult {
  const diagnostics = results.flatMap((result) => result.diagnostics);
  const byteOwners = new Map<number, { value: number; sourceName?: string; sourceLine: number }>();
  const bytes: AsmByte[] = [];

  for (const result of results) {
    for (const byte of result.bytes) {
      const owner = byteOwners.get(byte.address);
      if (owner) {
        diagnostics.push({
          severity: 'error',
          code: 'ASM_CODE_OVERLAP',
          message: `Code at byte address 0x${byte.address.toString(16).toUpperCase().padStart(4, '0')} overlaps ${owner.sourceName ?? 'another source'}:${owner.sourceLine}.`,
          sourceName: byte.sourceName ?? options.sourceName,
          line: byte.sourceLine
        });
        continue;
      }
      byteOwners.set(byte.address, {
        value: byte.value,
        sourceName: byte.sourceName,
        sourceLine: byte.sourceLine
      });
      bytes.push(byte);
    }
  }

  bytes.sort((left, right) => left.address - right.address);
  const words = results
    .flatMap((result) => result.words)
    .sort((left, right) => left.address - right.address);
  const sourceMap = results
    .flatMap((result) => result.sourceMap)
    .sort((left, right) => left.address - right.address);

  const symbols: Record<string, AsmSymbol> = {};
  for (const result of results) {
    for (const [name, symbol] of Object.entries(result.symbols)) {
      if (symbol.external) continue;
      const existing = symbols[name];
      if (!existing) {
        symbols[name] = symbol;
        continue;
      }

      // Repeated register EQU definitions are the same shared symbol. Other
      // duplicates are kept under a qualified name for diagnostics and map
      // visibility instead of silently replacing one source with another.
      if (existing.kind === 'equ' && symbol.kind === 'equ' && existing.value === symbol.value) {
        continue;
      }
      diagnostics.push({
        severity: 'error',
        code: 'ASM_SYMBOL_DUPLICATE',
        message: `Symbol ${name} is defined by ${existing.sourceName}:${existing.line} and ${symbol.sourceName}:${symbol.line}.`,
        sourceName: symbol.sourceName,
        line: symbol.line
      });
      const qualifiedName = `${symbol.sourceName}::${name}`;
      symbols[qualifiedName] = symbol;
    }
  }

  const maxByteAddress = bytes.length === 0
    ? 0
    : Math.max(...bytes.map((byte) => byte.address + 1));
  const binary = new Uint8Array(maxByteAddress);
  for (const byte of bytes) binary[byte.address] = byte.value & 0xff;

  if (options.codeRange) {
    for (const word of words) {
      if (word.address >= options.codeRange.start && word.address <= options.codeRange.end) continue;
      diagnostics.push({
        severity: 'error',
        code: 'ASM_CODE_ADDRESS_RANGE',
        message: `Instruction at MTP word address 0x${word.address.toString(16).toUpperCase().padStart(4, '0')} is outside code range 0x${options.codeRange.start.toString(16).toUpperCase().padStart(4, '0')}..0x${options.codeRange.end.toString(16).toUpperCase().padStart(4, '0')}.`,
        sourceName: word.sourceName ?? options.sourceName,
        line: word.sourceLine
      });
    }
  }

  return {
    diagnostics,
    symbols,
    words,
    bytes,
    binary,
    hex: createIntelHex(bytes),
    map: createMap(symbols),
    lst: createListFromSourceMap(sourceMap),
    sym: createSymbols(symbols),
    sourceMap
  };
}

function parseLines(source: string, sourceName: string): ParsedLine[] {
  return source.split(/\r\n|\n|\r/).map((rawLine, index) => {
    const line = index + 1;
    const withoutComment = stripComment(rawLine);
    const contentOffset = withoutComment.search(/\S/);
    const column = contentOffset >= 0 ? contentOffset + 1 : 1;
    const text = withoutComment.trim();
    const parsed: ParsedLine = {
      sourceName,
      line,
      column,
      argColumns: [],
      text,
      args: [],
      originalInstruction: ''
    };
    if (!text) return parsed;

    let rest = text;
    const labelMatch = /^([A-Za-z_]\w*):\s*(.*)$/.exec(rest);
    if (labelMatch) {
      parsed.label = labelMatch[1];
      rest = labelMatch[2].trim();
      if (rest) {
        // Point diagnostics at the opcode/directive after the label.
        const opOffset = withoutComment.indexOf(rest, contentOffset);
        if (opOffset >= 0) parsed.column = opOffset + 1;
      }
    }

    if (!rest) return parsed;
    parsed.originalInstruction = normalizeInstructionText(rest);
    const [op = '', ...tail] = rest.split(/\s+/);
    parsed.op = op.toUpperCase();
    const argsText = tail.join(' ').trim();
    if (!argsText) return parsed;

    parsed.args = argsText.split(',').map((arg) => arg.trim()).filter(Boolean);
    let searchFrom = Math.max(0, withoutComment.indexOf(argsText, contentOffset >= 0 ? contentOffset : 0));
    parsed.argColumns = parsed.args.map((arg) => {
      const at = withoutComment.indexOf(arg, searchFrom);
      if (at < 0) return parsed.column;
      searchFrom = at + arg.length;
      return at + 1;
    });
    return parsed;
  });
}

function operandColumn(line: ParsedLine, argIndex = 0): number {
  return line.argColumns[argIndex] ?? line.column;
}

function pushAsmDiagnostic(
  diagnostics: AsmDiagnostic[],
  location: { sourceName: string; line: number; column?: number },
  code: string,
  message: string,
  severity: AsmDiagnosticSeverity = 'error'
): void {
  diagnostics.push({
    severity,
    code,
    message,
    sourceName: location.sourceName,
    line: location.line,
    ...(location.column !== undefined ? { column: location.column } : {})
  });
}

function expandIncludes(
  lines: ParsedLine[],
  diagnostics: AsmDiagnostic[],
  options: AsmAssembleOptions,
  includeStack: Set<string>
): ParsedLine[] {
  const expanded: ParsedLine[] = [];

  for (const line of lines) {
    if (line.op !== 'INCLUDE') {
      expanded.push(line);
      continue;
    }

    const includePath = readIncludePath(line.args[0]);
    if (!includePath) {
      diagnostics.push({
        severity: 'error',
        code: 'ASM_INCLUDE_SYNTAX',
        message: 'INCLUDE requires a quoted file path.',
        sourceName: line.sourceName,
        line: line.line,
        column: operandColumn(line, 0)
      });
      continue;
    }

    if (includeStack.has(includePath)) {
      diagnostics.push({
        severity: 'error',
        code: 'ASM_INCLUDE_CYCLE',
        message: `Recursive INCLUDE detected for ${includePath}.`,
        sourceName: line.sourceName,
        line: line.line,
        column: operandColumn(line, 0)
      });
      continue;
    }

    const included = options.resolveInclude?.(includePath, line.sourceName);
    if (included === null || typeof included === 'undefined') {
      diagnostics.push({
        severity: 'error',
        code: 'ASM_INCLUDE_NOT_FOUND',
        message: `Cannot resolve INCLUDE file ${includePath}.`,
        sourceName: line.sourceName,
        line: line.line,
        column: operandColumn(line, 0)
      });
      continue;
    }

    const includedSource = typeof included === 'string' ? included : included.source;
    const includedSourceName = typeof included === 'string' ? includePath : included.sourceName;
    includeStack.add(includedSourceName);
    expanded.push(
      ...expandIncludes(parseLines(includedSource, includedSourceName), diagnostics, options, includeStack)
    );
    includeStack.delete(includedSourceName);
  }

  return expanded;
}

function normalizeLabelCasing(
  lines: ParsedLine[],
  labelsCaseSensitive: boolean,
  externalSymbolNames: string[] = []
): void {
  if (labelsCaseSensitive) return;

  const knownSymbols = new Set<string>();
  for (const line of lines) {
    if (line.label) knownSymbols.add(line.label.toLowerCase());
    const equ = /^([A-Za-z_]\w*)\s+EQU\s+(.+)$/i.exec(line.text);
    if (equ) knownSymbols.add(equ[1].toLowerCase());
  }
  for (const name of externalSymbolNames) knownSymbols.add(name.toLowerCase());

  for (const line of lines) {
    if (line.label) line.label = line.label.toLowerCase();
    line.args = line.args.map((arg) => normalizeSymbolReference(arg, knownSymbols));
  }
}

function normalizeSymbolReference(value: string, knownSymbols: Set<string>): string {
  const prefix = value.startsWith('#') ? '#' : '';
  const name = prefix ? value.slice(1) : value;
  if (name.toUpperCase() === 'A') return `${prefix}A`;
  return /^[A-Za-z_]\w*$/.test(name) && knownSymbols.has(name.toLowerCase())
    ? `${prefix}${name.toLowerCase()}`
    : value;
}

function normalizeSymbolName(value: string, labelsCaseSensitive: boolean): string {
  return labelsCaseSensitive ? value : value.toLowerCase();
}

function collectSymbols(
  lines: ParsedLine[],
  diagnostics: AsmDiagnostic[],
  labelsCaseSensitive: boolean,
  baseAddress: number,
  externalSymbols: Record<string, number> = {}
): Record<string, AsmSymbol> {
  const symbols: Record<string, AsmSymbol> = Object.fromEntries(
    Object.entries(externalSymbols).map(([name, value]) => [name, {
      value,
      kind: 'label' as const,
      sourceName: '<external>',
      line: 0,
      external: true
    }])
  );
  let pc = baseAddress;

  for (const line of lines) {
    if (!line.text) continue;
    if (line.label) {
      symbols[normalizeSymbolName(line.label, labelsCaseSensitive)] = {
        value: pc,
        kind: 'label',
        sourceName: line.sourceName,
        line: line.line
      };
    }

    if (line.op === 'EQU' && line.label) {
      diagnostics.push({
        severity: 'error',
        code: 'ASM_EQU_SYNTAX',
        message: 'Use NAME EQU VALUE instead of label syntax.',
        sourceName: line.sourceName,
        line: line.line,
        column: line.column
      });
      continue;
    }

    const equ = /^([A-Za-z_]\w*)\s+EQU\s+(.+)$/i.exec(line.text);
    if (equ) {
      symbols[normalizeSymbolName(equ[1], labelsCaseSensitive)] = {
        value: parseNumber(
          normalizeSymbolReference(equ[2], new Set(Object.keys(symbols).map((name) => name.toLowerCase()))),
          symbols
        ) ?? 0,
        kind: 'equ',
        sourceName: line.sourceName,
        line: line.line
      };
      continue;
    }

    if (!line.op) continue;
    if (line.op === 'ORG') {
      const org = parseNumber(line.args[0], symbols);
      if (typeof org === 'number') pc = baseAddress + org;
      continue;
    }
    if (line.op === 'END') break;
    if (line.op === 'DB') {
      pc += Math.ceil(countDbBytes(line) / 2);
      continue;
    }
    if (line.op === 'DW' || line.op === 'MOV' || WORD_INSTRUCTIONS[line.op]) {
      pc += 1;
    }
  }

  return symbols;
}

function emitUnits(
  lines: ParsedLine[],
  symbols: Record<string, AsmSymbol>,
  diagnostics: AsmDiagnostic[],
  baseAddress: number
): EmitUnit[] {
  const units: EmitUnit[] = [];
  let pc = baseAddress;

  for (const line of lines) {
    if (!line.op) continue;
    if (line.op === 'END') break;
    if (line.op === 'EQU' || /\s+EQU\s+/i.test(line.text)) continue;

    if (line.op === 'ORG') {
      const org = parseNumber(line.args[0], symbols);
      if (typeof org === 'number') pc = baseAddress + org;
      continue;
    }

    if (line.op === 'DB') {
      const values = expandDbValues(line, symbols, diagnostics);
      for (let index = 0; index < values.length; index += 2) {
        const high = values[index] ?? 0;
        const low = values[index + 1] ?? 0;
        units.push({
          address: pc,
          bytes: [high, low],
          sourceName: line.sourceName,
          sourceLine: line.line,
          sourceColumn: operandColumn(line, index),
          listingText: line.originalInstruction
        });
        pc += 1;
      }
      continue;
    }

    if (line.op === 'DW') {
      const value = parseRequiredWord(
        line.args[0],
        symbols,
        diagnostics,
        line.sourceName,
        line.line,
        operandColumn(line, 0)
      );
      units.push({
        address: pc,
        bytes: [(value >> 8) & 0xff, value & 0xff],
        word: value,
        sourceName: line.sourceName,
        sourceLine: line.line,
        sourceColumn: operandColumn(line, 0),
        listingText: line.originalInstruction
      });
      pc += 1;
      continue;
    }

    const moveWord = encodeMoveInstruction(line, symbols, diagnostics, pc);
    if (typeof moveWord === 'number') {
      units.push({
        address: pc,
        bytes: [(moveWord >> 8) & 0xff, moveWord & 0xff],
        word: moveWord,
        sourceName: line.sourceName,
        sourceLine: line.line,
        sourceColumn: line.column,
        listingText: line.originalInstruction
      });
      pc += 1;
      continue;
    }

    const effectiveLine = line;
    const instruction = WORD_INSTRUCTIONS[effectiveLine.op ?? ''];
    if (!instruction) {
      diagnostics.push({
        severity: 'error',
        code: 'ASM_INSTRUCTION_UNKNOWN',
        message: `Unsupported instruction or directive: ${line.originalInstruction}`,
        sourceName: line.sourceName,
        line: line.line,
        column: line.column
      });
      continue;
    }

    const word = encodeInstruction(effectiveLine, instruction, symbols, diagnostics, line.sourceName, pc);
    units.push({
      address: pc,
      bytes: [(word >> 8) & 0xff, word & 0xff],
      word,
      sourceName: line.sourceName,
      sourceLine: line.line,
      sourceColumn: line.column,
      listingText: line.originalInstruction
    });
    pc += 1;
  }

  return units;
}

function encodeMoveInstruction(
  line: ParsedLine,
  symbols: Record<string, AsmSymbol>,
  diagnostics: AsmDiagnostic[],
  pc: number
): number | null {
  if (line.op !== 'MOV') return null;
  if (line.args.length !== 2) {
    diagnostics.push({
      severity: 'error',
      code: 'ASM_OPERAND_INVALID',
      message: `Cannot resolve operand ${line.args.join(',')}.`,
      sourceName: line.sourceName,
      line: line.line,
      column: operandColumn(line, 0)
    });
    return 0x7000;
  }

  const [target, source] = line.args;
  let base: number | null = null;
  let operand = '';
  let operandArgIndex = 0;

  if (target === 'A' && source.startsWith('#')) {
    base = 0x7200;
    operand = source.slice(1);
    operandArgIndex = 1;
  } else if (target === 'A') {
    base = 0x7000;
    operand = source;
    operandArgIndex = 1;
  } else if (source === 'A') {
    base = 0x7100;
    operand = target;
    operandArgIndex = 0;
  }

  if (base === null) {
    diagnostics.push({
      severity: 'error',
      code: 'ASM_OPERAND_INVALID',
      message: `Cannot resolve operand ${line.args.join(',')}.`,
      sourceName: line.sourceName,
      line: line.line,
      column: operandColumn(line, 0)
    });
    return 0x7000;
  }

  const value = parseNumber(operand, symbols);
  if (typeof value !== 'number') {
    diagnostics.push({
      severity: 'error',
      code: 'ASM_OPERAND_INVALID',
      message: `Cannot resolve operand ${operand}.`,
      sourceName: line.sourceName,
      line: line.line,
      column: operandColumn(line, operandArgIndex)
    });
    return base;
  }
  if (value < 0 || value > 0xff) {
    if (isLowByteSymbolOperand(operand, symbols)) {
      warnIfTableLabelCrossesPage(operand, pc, line, operandArgIndex, symbols, diagnostics);
      return base | (value & 0xff);
    }
    diagnostics.push({
      severity: 'error',
      code: 'ASM_OPERAND_RANGE',
      message: `Operand ${operand} is outside r8 range.`,
      sourceName: line.sourceName,
      line: line.line,
      column: operandColumn(line, operandArgIndex)
    });
    return base;
  }
  return base | value;
}

function encodeInstruction(
  line: ParsedLine,
  instruction: { base: number; operand?: WordOperandKind },
  symbols: Record<string, AsmSymbol>,
  diagnostics: AsmDiagnostic[],
  sourceName: string,
  pc: number
): number {
  if ((line.op ?? '').toUpperCase() === 'SE') {
    const immediateIndex = line.args.findIndex((arg) => arg.startsWith('#'));
    const immediate = immediateIndex >= 0 ? line.args[immediateIndex] : undefined;
    if (immediate) {
      const value = parseNumber(immediate.slice(1), symbols);
      if (typeof value !== 'number' || value < 0 || value > 0xff) {
        diagnostics.push({
          severity: 'error',
          code: 'ASM_OPERAND_INVALID',
          message: `Cannot resolve operand ${immediate}.`,
          sourceName,
          line: line.line,
          column: operandColumn(line, immediateIndex)
        });
        return 0x9100;
      }
      return 0x9100 | value;
    }
  }

  if (!instruction.operand || instruction.operand === 'none') return instruction.base;

  if (instruction.operand === 'r8bit') {
    return encodeBitInstruction(line, instruction.base, symbols, diagnostics, sourceName);
  }

  const { text: operand, column: operandCol, argIndex: operandArgIndex } = selectOperand(line, instruction.operand);
  const value = parseNumber(operand, symbols);
  if (typeof value !== 'number') {
    diagnostics.push({
      severity: 'error',
      code: 'ASM_OPERAND_INVALID',
      message: `Cannot resolve operand ${operand}.`,
      sourceName,
      line: line.line,
      column: operandCol
    });
    return instruction.base;
  }

  const max = instruction.operand === 'k10' ? 0x3ff : 0xff;
  if (value < 0 || value > max) {
    if (instruction.operand === 'k8' && isLowByteSymbolOperand(operand, symbols)) {
      warnIfTableLabelCrossesPage(operand, pc, line, operandArgIndex, symbols, diagnostics);
      return instruction.base | (value & 0xff);
    }
    diagnostics.push({
      severity: 'error',
      code: 'ASM_OPERAND_RANGE',
      message: `Operand ${operand} is outside ${instruction.operand} range.`,
      sourceName,
      line: line.line,
      column: operandCol
    });
    return instruction.base;
  }

  return instruction.base | value;
}

function encodeBitInstruction(
  line: ParsedLine,
  base: number,
  symbols: Record<string, AsmSymbol>,
  diagnostics: AsmDiagnostic[],
  sourceName: string
): number {
  if (line.args.length !== 2) {
    diagnostics.push({
      severity: 'error',
      code: 'ASM_OPERAND_INVALID',
      message: `Cannot resolve operand ${line.args.join(',')}.`,
      sourceName,
      line: line.line,
      column: operandColumn(line, 0)
    });
    return base;
  }

  const registerText = line.args[0];
  const bitText = line.args[1];
  const registerValue = parseNumber(registerText, symbols);
  const bitValue = parseNumber(bitText, symbols);

  if (typeof registerValue !== 'number' || registerValue < 0 || registerValue > 0xff) {
    diagnostics.push({
      severity: 'error',
      code: 'ASM_OPERAND_INVALID',
      message: `Cannot resolve operand ${registerText}.`,
      sourceName,
      line: line.line,
      column: operandColumn(line, 0)
    });
    return base;
  }

  if (typeof bitValue !== 'number' || bitValue < 0 || bitValue > 7) {
    diagnostics.push({
      severity: 'error',
      code: 'ASM_OPERAND_RANGE',
      message: `Bit operand ${bitText} is outside bit range 0..7.`,
      sourceName,
      line: line.line,
      column: operandColumn(line, 1)
    });
    return base | registerValue;
  }

  return base | ((bitValue & 0x07) << 8) | registerValue;
}

function countDbBytes(line: ParsedLine): number {
  return line.args.reduce((sum, arg) => sum + countDbArgBytes(arg), 0);
}

function countDbArgBytes(arg: string): number {
  const stringValue = parseAsmStringLiteral(arg);
  if (stringValue !== null) return stringValue.length;
  return 1;
}

function expandDbValues(
  line: ParsedLine,
  symbols: Record<string, AsmSymbol>,
  diagnostics: AsmDiagnostic[]
): number[] {
  const values: number[] = [];

  for (let argIndex = 0; argIndex < line.args.length; argIndex += 1) {
    const arg = line.args[argIndex];
    const stringValue = parseAsmStringLiteral(arg);
    if (stringValue !== null) {
      values.push(...stringValue);
      continue;
    }
    values.push(
      parseRequiredByte(
        arg,
        symbols,
        diagnostics,
        line.sourceName,
        line.line,
        operandColumn(line, argIndex)
      )
    );
  }

  return values;
}

function parseAsmStringLiteral(raw: string): number[] | null {
  const value = raw.trim();
  const quote = value[0];
  if ((quote !== '"' && quote !== "'") || value[value.length - 1] !== quote) return null;
  const body = value.slice(1, -1);

  if (quote === "'" && decodeAsmString(body).length !== 1) return null;
  return decodeAsmString(body).map((char) => char.charCodeAt(0) & 0xff);
}

function decodeAsmString(body: string): string[] {
  const chars: string[] = [];
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index];
    if (char !== '\\') {
      chars.push(char);
      continue;
    }

    const escaped = body[index + 1];
    if (typeof escaped === 'undefined') {
      chars.push('\\');
      continue;
    }
    index += 1;
    chars.push({
      n: '\n',
      r: '\r',
      t: '\t',
      '0': '\0',
      '\\': '\\',
      '"': '"',
      "'": "'"
    }[escaped] ?? escaped);
  }
  return chars;
}

function isLowByteSymbolOperand(operand: string, symbols: Record<string, AsmSymbol>): boolean {
  const symbol = symbols[operand.trim()];
  return Boolean(symbol && symbol.kind === 'label');
}

function warnIfTableLabelCrossesPage(
  operand: string,
  pc: number,
  line: ParsedLine,
  argIndex: number,
  symbols: Record<string, AsmSymbol>,
  diagnostics: AsmDiagnostic[]
): void {
  const symbol = symbols[operand.trim()];
  if (!symbol || symbol.kind !== 'label') return;

  const instructionPage = pc >> 8;
  const tablePage = symbol.value >> 8;
  if (instructionPage === tablePage) return;

  diagnostics.push({
    severity: 'warning',
    code: 'ASM_TABLE_PAGE_MISMATCH',
    message: `Table label ${operand.trim()} is on page ${formatByte(tablePage)} but the lookup address load is on page ${formatByte(
      instructionPage
    )}; keep TABL/TABH lookup code and DB table in the same page.`,
    sourceName: line.sourceName,
    line: line.line,
    column: operandColumn(line, argIndex)
  });
}

function selectOperand(
  line: ParsedLine,
  kind: 'k8' | 'r8' | 'k10'
): { text: string; column: number; argIndex: number } {
  if (kind === 'k8') {
    const immediateIndex = line.args.findIndex((arg) => arg.startsWith('#'));
    if (immediateIndex >= 0) {
      return {
        text: line.args[immediateIndex].slice(1),
        column: operandColumn(line, immediateIndex),
        argIndex: immediateIndex
      };
    }
    const fallbackIndex = Math.max(0, line.args.length - 1);
    return {
      text: line.args.at(-1) ?? '',
      column: operandColumn(line, fallbackIndex),
      argIndex: fallbackIndex
    };
  }

  const lastIndex = Math.max(0, line.args.length - 1);
  return {
    text: line.args.at(-1) ?? '',
    column: operandColumn(line, lastIndex),
    argIndex: lastIndex
  };
}

function parseRequiredByte(
  value: string,
  symbols: Record<string, AsmSymbol>,
  diagnostics: AsmDiagnostic[],
  sourceName: string,
  line: number,
  column?: number
): number {
  const parsed = parseNumber(value, symbols);
  if (typeof parsed !== 'number' || parsed < 0 || parsed > 0xff) {
    diagnostics.push({
      severity: 'error',
      code: 'ASM_BYTE_INVALID',
      message: `Invalid byte value ${value}.`,
      sourceName,
      line,
      ...(column !== undefined ? { column } : {})
    });
    return 0;
  }
  return parsed;
}

function parseRequiredWord(
  value: string,
  symbols: Record<string, AsmSymbol>,
  diagnostics: AsmDiagnostic[],
  sourceName: string,
  line: number,
  column?: number
): number {
  const parsed = parseNumber(value, symbols);
  if (typeof parsed !== 'number' || parsed < 0 || parsed > 0xffff) {
    diagnostics.push({
      severity: 'error',
      code: 'ASM_WORD_INVALID',
      message: `Invalid word value ${value}.`,
      sourceName,
      line,
      ...(column !== undefined ? { column } : {})
    });
    return 0;
  }
  return parsed;
}

function parseNumber(raw: string | undefined, symbols: Record<string, AsmSymbol>): number | null {
  if (!raw) return null;
  const value = raw.trim();
  if (symbols[value]) return symbols[value].value;
  if (/^0x[0-9a-f]+$/i.test(value)) return Number.parseInt(value.slice(2), 16);
  if (/^[0-9a-f]+h$/i.test(value)) return Number.parseInt(value.slice(0, -1), 16);
  if (/^\d+$/.test(value)) return Number.parseInt(value, 10);
  return null;
}

function createBinary(units: EmitUnit[]): Uint8Array {
  if (units.length === 0) return new Uint8Array();
  const maxByteAddress = Math.max(...units.map((unit) => unit.address * 2 + getOutputBytes(unit).length));
  const binary = new Uint8Array(maxByteAddress);
  for (const unit of units) {
    binary.set(getOutputBytes(unit), unit.address * 2);
  }
  return binary;
}

function getOutputBytes(unit: EmitUnit): number[] {
  if (typeof unit.word !== 'number') return unit.bytes;
  return [unit.word & 0xff, (unit.word >> 8) & 0xff];
}

function createIntelHex(bytes: AsmByte[]): string {
  const lines = bytes.map((byte) => {
    const address = byte.address & 0xffff;
    const record = [1, (address >> 8) & 0xff, address & 0xff, 0, byte.value & 0xff];
    const checksum = twosComplement(record.reduce((sum, value) => sum + value, 0));
    return `:01${address.toString(16).toUpperCase().padStart(4, '0')}00${byte.value
      .toString(16)
      .toUpperCase()
      .padStart(2, '0')}${checksum.toString(16).toUpperCase().padStart(2, '0')}`;
  });
  return `${lines.join('\n')}\n:00000001FF\n`;
}

function createMap(symbols: Record<string, AsmSymbol>): string {
  return `${Object.entries(symbols)
    .map(([name, symbol]) => `${name} ${symbol.kind.toUpperCase()} ${formatWord(symbol.value)}`)
    .join('\n')}\n`;
}

function createList(units: EmitUnit[]): string {
  return `${units
    .map((unit) => `${unit.address.toString(16).toUpperCase().padStart(4, '0')} ${unit.bytes
      .map((value) => value.toString(16).toUpperCase().padStart(2, '0'))
      .join('')} ${unit.listingText}`)
    .join('\n')}\n`;
}

function createListFromSourceMap(sourceMap: AsmSourceMapEntry[]): string {
  return `${sourceMap
    .map((entry) => `${entry.address.toString(16).toUpperCase().padStart(4, '0')} ${entry.machineBytes
      .map((value) => value.toString(16).toUpperCase().padStart(2, '0'))
      .join('')} ${entry.text}`)
    .join('\n')}\n`;
}

function createSourceMap(units: EmitUnit[]): AsmSourceMapEntry[] {
  return units
    .filter((unit) => typeof unit.word === 'number')
    .map((unit) => ({
      address: unit.address,
      sourceName: unit.sourceName,
      line: unit.sourceLine,
      text: unit.listingText,
      machineBytes: [...unit.bytes]
    }));
}

function validateCodeRange(
  units: EmitUnit[],
  codeRange: AsmAssembleOptions['codeRange'],
  diagnostics: AsmDiagnostic[]
): void {
  if (!codeRange) return;

  for (const unit of units) {
    if (unit.address >= codeRange.start && unit.address <= codeRange.end) continue;

    diagnostics.push({
      severity: 'error',
      code: 'ASM_CODE_ADDRESS_RANGE',
      message: `Instruction at MTP word address ${formatWord(unit.address)} is outside code range ${formatWord(
        codeRange.start
      )}..${formatWord(codeRange.end)}.`,
      sourceName: unit.sourceName,
      line: unit.sourceLine,
      ...(unit.sourceColumn !== undefined ? { column: unit.sourceColumn } : {})
    });
  }
}

function readIncludePath(raw: string | undefined): string | null {
  if (!raw) return null;
  const match = /^"([^"]+)"$|^'([^']+)'$/.exec(raw.trim());
  return match?.[1] ?? match?.[2] ?? null;
}

function createSymbols(symbols: Record<string, AsmSymbol>): string {
  return `${Object.entries(symbols)
    .map(([name, symbol]) => `${name}=${formatWord(symbol.value)}`)
    .join('\n')}\n`;
}

function normalizeInstructionText(value: string): string {
  return value.replace(/\s*,\s*/g, ',').replace(/\s+/g, ' ').trim();
}

function stripComment(value: string): string {
  return value.replace(/;.*/, '');
}

function formatWord(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;
}

function formatByte(value: number): string {
  return `0x${(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

function twosComplement(value: number): number {
  return ((~value + 1) & 0xff) >>> 0;
}
