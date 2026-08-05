import {
  createLabelAllocator,
  emitConditionJumpFalse,
  parseCStatements,
  type ConditionIdentResolver,
  type EmitLineSink,
  type ParsedCStmt
} from './c-statements';
import { HK64S8X_REGISTER_ADDRESSES } from '../hk64s8x-definitions';

export type CDiagnosticSeverity = 'error' | 'warning' | 'info';

export interface CDiagnostic {
  severity: CDiagnosticSeverity;
  code: string;
  message: string;
  sourceName: string;
  line: number;
  column?: number;
}

export interface CCompileOptions {
  sourceName: string;
  /** Project-level -D style macros, applied before source-local #define directives. */
  defines?: Record<string, string>;
  /** Start address for this translation unit's static data. Defaults to 0x80. */
  dataBaseAddress?: number;
  /** Library sources may provide helpers without creating a second entry point. */
  emitEntryPoint?: boolean;
  /** Function declarations supplied by other project translation units. */
  externalFunctions?: CFunctionSignature[];
}

export interface CFunctionParameter {
  typeName: string;
  name: string;
  isConst: boolean;
}

export interface CFunctionSignature {
  name: string;
  returnType: string;
  parameters: CFunctionParameter[];
  interrupt: boolean;
}

export interface CStructMember {
  name: string;
  cType: string;
  offset: number;
  size: number;
}

export interface CStructType {
  name: string;
  members: CStructMember[];
  size: number;
}

export interface CCompilerSymbol {
  name: string;
  kind: 'struct-variable' | 'global-variable' | 'register';
  typeName: string;
  address: number;
  size: number;
  initializedBytes: number;
  zeroInitializedBytes: number;
}

export interface CSourceMapEntry {
  sourceName: string;
  sourceLine: number;
  asmLine: number;
  asmText: string;
}

export interface CCompileResult {
  asm: string;
  diagnostics: CDiagnostic[];
  symbols: CCompilerSymbol[];
  structs: CStructType[];
  sourceMap: CSourceMapEntry[];
  functionSignatures: CFunctionSignature[];
}

interface StructVariable {
  name: string;
  typeName: string;
  address: number;
  size: number;
}

interface ScalarVariable {
  name: string;
  asmName: string;
  typeName: string;
  address: number;
  /** Total bytes occupied (elementSize * arrayLength for arrays). */
  size: number;
  elementSize: number;
  /** Present when the declaration is a one-dimensional array. */
  arrayLength?: number;
  /** Scalar literal, or per-element literals for array initializers. */
  initializer?: number | number[];
  /** Copy-init from another scalar / register identifier. */
  initializerIdent?: string;
  isConst: boolean;
  isStatic: boolean;
  scope: 'global' | 'local' | 'internal';
  functionName?: string;
}

interface ParsedScalarDeclaration {
  typeName: string;
  name: string;
  arrayLength?: number;
  /** Scalar literal, or per-element literals for array initializers. */
  initializer?: number | number[];
  /** Copy-init from another scalar / register identifier. */
  initializerIdent?: string;
  isConst: boolean;
  isStatic: boolean;
}

interface CFunctionDefinition {
  name: string;
  returnType: string;
  parameters: CFunctionParameter[];
  body: string;
  bodyStartOffset: number;
  line: number;
  startOffset: number;
  endOffset: number;
  supported: boolean;
  interrupt: boolean;
}

interface CStatement {
  text: string;
  line: number;
  column: number;
  functionName?: string;
}

interface ResolvedOperand {
  asmName: string;
  size: number;
  highAsmName?: string;
  isConst?: boolean;
}

const RAM_BASE_ADDRESS = 0x80;
const MAX_DATA_ADDRESS = 0xbf;
const SHIFT_VALUE_TEMP_NAME = '__c_shift_value';
const SHIFT_COUNT_TEMP_NAME = '__c_shift_count';
const ISR_SAVED_A_TEMP_NAME = '__c_isr_saved_a';
const ISR_SAVED_STATUS_TEMP_NAME = '__c_isr_saved_status';
const ISR_TEMP_SAVE_PREFIX = '__c_isr_saved_';
const BINARY_LEFT_TEMP_NAME = '__c_binop_left';
const REL_COUNT_TEMP_NAME = '__c_rel_cnt';
const EXPRESSION_TEMP_NAMES = ['__c_expr_0', '__c_expr_1', '__c_expr_2', '__c_expr_3'] as const;
const ARITH_LEFT_TEMP_NAME = '__c_arith_left';
const ARITH_RIGHT_TEMP_NAME = '__c_arith_right';
const ARITH_RESULT_TEMP_NAME = '__c_arith_result';
const REGISTER_ADDRESSES: Record<string, number> = HK64S8X_REGISTER_ADDRESSES;
const REGISTER_NAMES = new Set(Object.keys(REGISTER_ADDRESSES));
const BUILTIN_SCALAR_TYPES = ['unsigned char', 'char', 'unsigned int', 'int'] as const;
const TYPE_QUALIFIER_PATTERN = /\b(?:const|volatile|static)\b/g;
const STANDARD_TYPE_ALIASES: Record<string, string> = {
  uint8_t: 'unsigned char',
  int8_t: 'char',
  uint16_t: 'unsigned int',
  int16_t: 'int'
};

type CByteExpression =
  | { kind: 'literal'; text: string }
  | { kind: 'identifier'; text: string }
  | { kind: 'unary'; operator: '+' | '-' | '~' | '!'; operand: CByteExpression }
  | { kind: 'binary'; operator: string; left: CByteExpression; right: CByteExpression };

type ExpressionValue =
  | { kind: 'literal'; value: number }
  | { kind: 'operand'; operand: ResolvedOperand };

/** Strip #include and expand simple `#define NAME integer` macros (line count preserved). */
export function applySimpleCPreprocessor(
  source: string,
  projectDefines: Record<string, string> = {}
): string {
  const defines = new Map(
    Object.entries(projectDefines).filter(([name, value]) =>
      /^[A-Za-z_]\w*$/.test(name) && /^-?(?:0[xX][0-9A-Fa-f]+|0[bB][01]+|\d+)$/.test(value)
    )
  );
  const enumExpandedSource = expandSimpleEnums(source, defines);
  const lines = enumExpandedSource
    .replace(/\benum\s+[A-Za-z_]\w*/g, 'unsigned char')
    .split(/\r\n|\r|\n/);
  const withoutDirectives = lines.map((line) => {
    const includeMatch = /^\s*#\s*include\b.*$/.exec(line);
    if (includeMatch) return '';

    const defineMatch = /^\s*#\s*define\s+([A-Za-z_]\w*)\s+(-?(?:0[xX][0-9A-Fa-f]+|0[bB][01]+|\d+))\s*(?:\/\/.*|\/\*.*\*\/)?\s*$/.exec(
      line
    );
    if (defineMatch) {
      defines.set(defineMatch[1], defineMatch[2]);
      return '';
    }

    if (/^\s*#\s*define\b/.test(line) || /^\s*#\s*/.test(line)) {
      return '';
    }
    return line;
  });

  let text = withoutDirectives.join('\n');
  const names = [...defines.keys()].sort((left, right) => right.length - left.length);
  for (const name of names) {
    const value = defines.get(name)!;
    text = text.replace(new RegExp(`\\b${escapeRegExp(name)}\\b`, 'g'), value);
  }
  return text;
}

/**
 * Lower the first-stage named enum subset to integer constants while keeping
 * source line breaks intact for diagnostics and source maps.
 */
function expandSimpleEnums(source: string, defines: Map<string, string>): string {
  const enumPattern = /\benum\s+[A-Za-z_]\w*\s*\{([\s\S]*?)\}\s*;/g;
  return source.replace(enumPattern, (fullMatch, body: string) => {
    let nextValue = 0;
    for (const rawEntry of splitTopLevelCommaList(body)) {
      const entry = rawEntry.trim();
      if (!entry) continue;

      const equalsIndex = entry.indexOf('=');
      const name = (equalsIndex >= 0 ? entry.slice(0, equalsIndex) : entry).trim();
      if (!/^[A-Za-z_]\w*$/.test(name)) continue;

      let value = nextValue;
      if (equalsIndex >= 0) {
        const explicit = entry.slice(equalsIndex + 1).trim();
        const parsed = parseCIntegerLiteral(explicit);
        const defined = defines.get(explicit);
        if (parsed !== null) value = parsed;
        else if (defined !== undefined) value = parseCIntegerLiteral(defined) ?? nextValue;
        else continue;
      }

      defines.set(name, String(value));
      nextValue = value + 1;
    }

    return fullMatch.replace(/[^\r\n]/g, ' ');
  });
}

export function compileCToAsm(source: string, options: CCompileOptions): CCompileResult {
  const diagnostics: CDiagnostic[] = [];
  const sourceForCompile = applySimpleCPreprocessor(source, options.defines);
  const typeAliases = collectTypeAliases(sourceForCompile);
  const structs = parseStructTypes(sourceForCompile);
  const structByName = new Map(structs.map((structType) => [structType.name, structType]));
  const functions = parseFunctionDefinitions(sourceForCompile, typeAliases, diagnostics, options.sourceName);
  const externalFunctions = (options.externalFunctions ?? []).map((signature) => ({
    ...signature,
    body: '',
    bodyStartOffset: 0,
    line: 1,
    startOffset: 0,
    endOffset: 0,
    supported: true
  } satisfies CFunctionDefinition));
  diagnostics.push(...validateCSourceSyntax(sourceForCompile, options.sourceName));
  diagnostics.push(...detectMissingSemicolons(sourceForCompile, options.sourceName));
  diagnostics.push(...detectUnsupportedPointerDeclarations(sourceForCompile, options.sourceName));
  diagnostics.push(...detectUnsupportedStructArrayMembers(sourceForCompile, options.sourceName));
  diagnostics.push(...detectUnsupportedRecursiveCalls(functions, options.sourceName));
  diagnostics.push(...detectInterruptReentrancy(functions, options.sourceName));
  diagnostics.push(...detectUnsupportedLocalDeclarationPlacement(functions, typeAliases, sourceForCompile, options.sourceName));

  const variables = parseStructVariables(
    sourceForCompile,
    structByName,
    diagnostics,
    options.sourceName,
    options.dataBaseAddress ?? RAM_BASE_ADDRESS
  );
  const scalarVariables = parseScalarVariables(
    sourceForCompile,
    functions,
    typeAliases,
    nextAddressAfterStructs(variables, options.dataBaseAddress ?? RAM_BASE_ADDRESS),
    diagnostics,
    options.sourceName
  );
  const emitted = emitAsm(
    sourceForCompile,
    structs,
    variables,
    scalarVariables,
    functions,
    typeAliases,
    diagnostics,
    options.sourceName,
    options.emitEntryPoint !== false,
    externalFunctions
  );

  return {
    asm: emitted.asm,
    diagnostics,
    structs,
  sourceMap: emitted.sourceMap,
    symbols: [
      ...Object.entries(REGISTER_ADDRESSES).map(([name, address]) => ({
        name,
        kind: 'register' as const,
        typeName: 'SFR',
        address,
        size: 1,
        initializedBytes: 0,
        zeroInitializedBytes: 0
      })),
      ...variables.map((variable) => ({
        name: variable.name,
        kind: 'struct-variable' as const,
        typeName: variable.typeName,
        address: variable.address,
        size: variable.size,
        initializedBytes: 0,
        zeroInitializedBytes: variable.size
      })),
      ...scalarVariables.filter((variable) => variable.scope !== 'internal').map((variable) => ({
        name: variable.scope === 'local' && variable.functionName ? `${variable.functionName}.${variable.name}` : variable.name,
        kind: 'global-variable' as const,
        typeName: variable.typeName,
        address: variable.address,
        size: variable.size,
        ...calculateScalarStorageBytes(variable)
      }))
    ],
    functionSignatures: functions
      .filter((fn) => fn.supported)
      .map(toCFunctionSignature)
  };
}

export function collectCFunctionSignatures(
  source: string,
  options: { sourceName: string; defines?: Record<string, string> }
): CFunctionSignature[] {
  const sourceForCompile = applySimpleCPreprocessor(source, options.defines);
  const typeAliases = collectTypeAliases(sourceForCompile);
  const diagnostics: CDiagnostic[] = [];
  return parseFunctionDefinitions(sourceForCompile, typeAliases, diagnostics, options.sourceName)
    .filter((fn) => fn.supported)
    .map(toCFunctionSignature);
}

function toCFunctionSignature(fn: CFunctionDefinition): CFunctionSignature {
  return {
    name: fn.name,
    returnType: fn.returnType,
    parameters: fn.parameters.map((parameter) => ({ ...parameter })),
    interrupt: fn.interrupt
  };
}

interface EmitAsmResult {
  asm: string;
  sourceMap: CSourceMapEntry[];
}

function calculateScalarStorageBytes(variable: ScalarVariable): {
  initializedBytes: number;
  zeroInitializedBytes: number;
} {
  if (typeof variable.initializer === 'undefined') {
    return { initializedBytes: 0, zeroInitializedBytes: variable.size };
  }

  if (Array.isArray(variable.initializer)) {
    const explicitBytes = Math.min(variable.size, variable.initializer.length * variable.elementSize);
    return {
      initializedBytes: explicitBytes,
      zeroInitializedBytes: Math.max(0, variable.size - explicitBytes)
    };
  }

  if (variable.initializer === 0) {
    return { initializedBytes: 0, zeroInitializedBytes: variable.size };
  }

  return { initializedBytes: variable.size, zeroInitializedBytes: 0 };
}

function parseStructTypes(source: string): CStructType[] {
  const structs: CStructType[] = [];
  const structPattern = /struct\s+([A-Za-z_]\w*)\s*\{([\s\S]*?)\}\s*;/g;
  let match: RegExpExecArray | null;

  while ((match = structPattern.exec(source)) !== null) {
    const [, name, body] = match;
    const members = parseStructMembers(body);
    const size = members.reduce((total, member) => total + member.size, 0);
    structs.push({ name, members, size });
  }

  return structs;
}

function parseStructMembers(body: string): CStructMember[] {
  const members: CStructMember[] = [];
  const memberPattern = /(unsigned\s+char|char|unsigned\s+int|int)\s+([A-Za-z_]\w*)\s*;/g;
  let offset = 0;
  let match: RegExpExecArray | null;

  while ((match = memberPattern.exec(body)) !== null) {
    const [, rawType, name] = match;
    const cType = normalizeWhitespace(rawType);
    const size = sizeOfCType(cType);
    members.push({ name, cType, offset, size });
    offset += size;
  }

  return members;
}

function detectUnsupportedPointerDeclarations(source: string, sourceName: string): CDiagnostic[] {
  const diagnostics: CDiagnostic[] = [];
  const inspectedSource = maskCComments(source);
  const pointerPattern = /\b(?:(?:const|volatile|static)\s+)*(?:unsigned\s+char|char|unsigned\s+int|int|void|struct\s+[A-Za-z_]\w*)\s*(?:\(\s*\*\s*[A-Za-z_]\w*[^;{}]*\)|\*\s*[A-Za-z_]\w*)/g;
  let match: RegExpExecArray | null;

  while ((match = pointerPattern.exec(inspectedSource)) !== null) {
    const structPointer = /^struct\s+[A-Za-z_]\w*\s*\*/.test(match[0]);
    diagnostics.push({
      severity: 'error',
      code: structPointer ? 'C_STRUCT_POINTER_UNSUPPORTED' : 'C_POINTER_UNSUPPORTED',
      message: structPointer
        ? 'Struct pointers are outside the first-stage C subset.'
        : 'Pointer declarations are outside the first-stage C subset.',
      sourceName,
      line: lineAtOffset(source, match.index),
      column: columnAtOffset(source, match.index)
    });
  }

  return diagnostics;
}

function detectUnsupportedStructArrayMembers(source: string, sourceName: string): CDiagnostic[] {
  const diagnostics: CDiagnostic[] = [];
  const inspectedSource = maskCComments(source);
  const structPattern = /struct\s+[A-Za-z_]\w*\s*\{([\s\S]*?)\}\s*;/g;
  let structMatch: RegExpExecArray | null;

  while ((structMatch = structPattern.exec(inspectedSource)) !== null) {
    const body = structMatch[1];
    const bodyOffset = structMatch.index + structMatch[0].indexOf(body);
    const memberArrayPattern = /\b(?:unsigned\s+char|char|unsigned\s+int|int)\s+[A-Za-z_]\w*\s*\[/g;
    let arrayMatch: RegExpExecArray | null;
    while ((arrayMatch = memberArrayPattern.exec(body)) !== null) {
      diagnostics.push({
        severity: 'error',
        code: 'C_ARRAY_UNSUPPORTED',
        message: 'Arrays inside struct definitions are outside the first-stage C subset.',
        sourceName,
        line: lineAtOffset(source, bodyOffset + arrayMatch.index),
        column: columnAtOffset(source, bodyOffset + arrayMatch.index)
      });
    }
  }

  return diagnostics;
}

function validateCSourceSyntax(source: string, sourceName: string): CDiagnostic[] {
  const diagnostics: CDiagnostic[] = [];
  let balance = 0;

  for (const [index, char] of Array.from(source).entries()) {
    if (char === '{') balance += 1;
    if (char === '}') balance -= 1;
    if (balance < 0) {
      diagnostics.push({
        severity: 'error',
        code: 'C_SYNTAX_ERROR',
        message: 'Unbalanced braces in C source.',
        sourceName,
        line: lineAtOffset(source, index),
        column: columnAtOffset(source, index)
      });
      return diagnostics;
    }
  }

  if (balance !== 0) {
    const end = Math.max(0, source.length - 1);
    diagnostics.push({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Unbalanced braces in C source.',
      sourceName,
      line: lineAtOffset(source, end),
      column: columnAtOffset(source, end)
    });
  }

  return diagnostics;
}

function detectMissingSemicolons(source: string, sourceName: string): CDiagnostic[] {
  const withoutBlockComments = maskBlockComments(source);
  return withoutBlockComments.split(/\r\n|\r|\n/).flatMap((line, index) => {
    const stripped = stripLineComment(line);
    const statement = stripped.trim();
    if (!statement || statement.startsWith('#')) return [];
    if (statement.endsWith(';') || statement.endsWith('{') || statement.endsWith('}')) return [];
    if (!looksLikeStatementThatNeedsSemicolon(statement)) return [];

    const trimmedEnd = stripped.replace(/\s+$/, '');
    return [{
      severity: 'error',
      code: 'C_MISSING_SEMICOLON',
      message: 'Expected semicolon at end of statement.',
      sourceName,
      line: index + 1,
      column: Math.max(1, trimmedEnd.length + 1)
    }];
  });
}

function maskBlockComments(source: string): string {
  let result = '';
  let index = 0;
  while (index < source.length) {
    if (source[index] === '/' && source[index + 1] === '*') {
      result += '  ';
      index += 2;
      while (index < source.length) {
        if (source[index] === '*' && source[index + 1] === '/') {
          result += '  ';
          index += 2;
          break;
        }
        result += source[index] === '\n' || source[index] === '\r' ? source[index] : ' ';
        index += 1;
      }
      continue;
    }
    result += source[index];
    index += 1;
  }
  return result;
}

function maskCComments(source: string): string {
  return maskBlockComments(source).replace(/\/\/[^\r\n]*/g, (comment) => ' '.repeat(comment.length));
}

function parseStructVariables(
  source: string,
  structByName: Map<string, CStructType>,
  diagnostics: CDiagnostic[],
  sourceName: string,
  baseAddress = RAM_BASE_ADDRESS
): StructVariable[] {
  const variables: StructVariable[] = [];
  const declarations = stripStructDefinitions(source);
  const variablePattern = /struct\s+([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*(?:=\s*\{[^}]*\})?\s*;/g;
  let nextAddress = baseAddress;
  let match: RegExpExecArray | null;

  while ((match = variablePattern.exec(declarations)) !== null) {
    const [, typeName, name] = match;
    const structType = structByName.get(typeName);
    if (!structType) {
      diagnostics.push({
        severity: 'error',
        code: 'C_STRUCT_TYPE_UNKNOWN',
        message: `Unknown struct type ${typeName}.`,
        sourceName,
        line: lineAtOffset(declarations, match.index),
        column: columnAtOffset(declarations, match.index)
      });
      continue;
    }

    if (!isDataAddressRangeSupported(nextAddress, structType.size)) {
      diagnostics.push({
        severity: 'error',
        code: 'C_DATA_ADDRESS_RANGE',
        message: `Variable ${name} exceeds the 8-bit data address range.`,
        sourceName,
        line: lineAtOffset(declarations, match.index),
        column: columnAtOffset(declarations, match.index)
      });
      nextAddress += structType.size;
      continue;
    }

    variables.push({
      name,
      typeName,
      address: nextAddress,
      size: structType.size
    });
    nextAddress += structType.size;
  }

  return variables;
}

function collectTypeAliases(source: string): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const [name, typeName] of Object.entries(STANDARD_TYPE_ALIASES)) {
    aliases.set(name, typeName);
  }

  const typedefPattern = /\btypedef\s+(unsigned\s+char|char|unsigned\s+int|int)\s+([A-Za-z_]\w*)\s*;/g;
  let match: RegExpExecArray | null;
  while ((match = typedefPattern.exec(source)) !== null) {
    aliases.set(match[2], normalizeWhitespace(match[1]));
  }
  return aliases;
}

function parseFunctionDefinitions(
  source: string,
  typeAliases: Map<string, string>,
  diagnostics: CDiagnostic[],
  sourceName: string
): CFunctionDefinition[] {
  const functions: CFunctionDefinition[] = [];
  const functionPattern =
    /\b([A-Za-z_]\w*(?:\s+[A-Za-z_]\w*)*)\s+([A-Za-z_]\w*)\s*\(([^)]*)\)(?:\s*(?:__interrupt|interrupt)(?:\s*(?:\(\s*(\d+)\s*\)|(\d+)))?)?\s*\{/g;
  let match: RegExpExecArray | null;

  while ((match = functionPattern.exec(source)) !== null) {
    const openingBraceOffset = functionPattern.lastIndex - 1;
    const closingBraceOffset = findMatchingBrace(source, openingBraceOffset);
    if (closingBraceOffset < 0) break;

    const rawReturnType = stripTypeQualifiers(normalizeWhitespace(match[1]));
    const returnType = normalizeScalarType(rawReturnType, typeAliases) ?? rawReturnType;
    const interruptVectorText = match[4] ?? match[5];
    const hasInterruptAttribute = /(?:__interrupt|interrupt)(?:\s*(?:\(\s*\d+\s*\)|\d+))?/.test(
      source.slice(match.index, openingBraceOffset)
    );
    const paramResult = parseFunctionParameterList(
      match[3],
      typeAliases,
      diagnostics,
      sourceName,
      lineAtOffset(source, match.index),
      match[2]
    );
    const interruptByName = isInterruptFunctionName(match[2]);
    const interrupt = interruptByName || hasInterruptAttribute;
    if (interrupt && paramResult.parameters.length > 0) {
      diagnostics.push({
        severity: 'error',
        code: 'C_FUNCTION_UNSUPPORTED',
        message: `Interrupt function ${match[2]} must not take parameters.`,
        sourceName,
        line: lineAtOffset(source, match.index)
      });
      paramResult.ok = false;
    }
    const supported = (returnType === 'void' || isScalarTypeName(returnType)) && paramResult.ok;

    if (!supported && paramResult.ok) {
      diagnostics.push({
        severity: 'error',
        code: 'C_FUNCTION_UNSUPPORTED',
        message: `Function ${match[2]} must use a scalar or void return type.`,
        sourceName,
        line: lineAtOffset(source, match.index)
      });
    }

    if (hasInterruptAttribute && interruptVectorText !== undefined && Number(interruptVectorText) > 1) {
      diagnostics.push({
        severity: 'warning',
        code: 'C_INTERRUPT_VECTOR_IGNORED',
        message: `Interrupt vector ${interruptVectorText} is ignored; HK64S8x shares a single hardware entry at ORG 0x0008.`,
        sourceName,
        line: lineAtOffset(source, match.index)
      });
    }

    functions.push({
      name: match[2],
      returnType,
      parameters: paramResult.parameters,
      body: source.slice(openingBraceOffset + 1, closingBraceOffset),
      bodyStartOffset: openingBraceOffset + 1,
      line: lineAtOffset(source, match.index),
      startOffset: match.index,
      endOffset: closingBraceOffset + 1,
      supported,
      interrupt
    });
    functionPattern.lastIndex = closingBraceOffset + 1;
  }

  return functions;
}

function isInterruptFunctionName(name: string): boolean {
  const upperName = name.toUpperCase();
  return upperName === 'ISR' || upperName === 'INTERRUPT' || upperName.endsWith('_ISR');
}

function detectUnsupportedRecursiveCalls(
  functions: CFunctionDefinition[],
  sourceName: string
): CDiagnostic[] {
  const { functionByName, graph } = buildFunctionCallGraph(functions);
  const visited = new Set<string>();
  const active: string[] = [];
  const recursive = new Set<string>();

  const visit = (name: string): void => {
    const activeIndex = active.indexOf(name);
    if (activeIndex >= 0) {
      for (const recursiveName of active.slice(activeIndex)) recursive.add(recursiveName);
      return;
    }
    if (visited.has(name)) return;
    active.push(name);
    for (const calleeName of graph.get(name) ?? []) visit(calleeName);
    active.pop();
    visited.add(name);
  };

  for (const name of functionByName.keys()) visit(name);
  return [...recursive].map((name) => ({
    severity: 'error' as const,
    code: 'C_RECURSION_UNSUPPORTED',
    message: `Recursive call path involving ${name} is unsupported because local variables and parameters use static RAM storage.`,
    sourceName,
    line: functionByName.get(name)!.line
  }));
}

function detectInterruptReentrancy(
  functions: CFunctionDefinition[],
  sourceName: string
): CDiagnostic[] {
  const mainFunction = functions.find((fn) => fn.supported && fn.name === 'main');
  const interruptFunction = functions.find((fn) => fn.supported && fn.interrupt);
  if (!mainFunction || !interruptFunction) return [];

  const { functionByName, graph } = buildFunctionCallGraph(functions);
  const reachableFrom = (rootName: string): Set<string> => {
    const reachable = new Set<string>();
    const pending = [rootName];
    while (pending.length > 0) {
      const name = pending.pop()!;
      if (reachable.has(name)) continue;
      reachable.add(name);
      for (const calleeName of graph.get(name) ?? []) pending.push(calleeName);
    }
    return reachable;
  };

  const foregroundCalls = reachableFrom(mainFunction.name);
  const interruptCalls = reachableFrom(interruptFunction.name);
  return [...interruptCalls]
    .filter((name) => name !== interruptFunction.name && foregroundCalls.has(name))
    .map((name) => ({
      severity: 'error' as const,
      code: 'C_ISR_REENTRANCY_UNSUPPORTED',
      message: `Function ${name} is reachable from both main() and the interrupt handler; reentrant calls are unsupported because locals and parameters use static RAM storage.`,
      sourceName,
      line: functionByName.get(name)?.line ?? interruptFunction.line
    }));
}

function buildFunctionCallGraph(functions: CFunctionDefinition[]): {
  functionByName: Map<string, CFunctionDefinition>;
  graph: Map<string, string[]>;
} {
  const supportedFunctions = functions.filter((fn) => fn.supported);
  const functionByName = new Map(supportedFunctions.map((fn) => [fn.name, fn] as const));
  const graph = new Map<string, string[]>();
  for (const fn of supportedFunctions) {
    const commentFreeBody = maskBlockComments(fn.body)
      .split(/\r\n|\r|\n/)
      .map(stripLineComment)
      .join('\n');
    const callees: string[] = [];
    for (const match of commentFreeBody.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)) {
      const calleeName = match[1];
      if (functionByName.has(calleeName) && !callees.includes(calleeName)) {
        callees.push(calleeName);
      }
    }
    graph.set(fn.name, callees);
  }
  return { functionByName, graph };
}

function detectUnsupportedLocalDeclarationPlacement(
  functions: CFunctionDefinition[],
  typeAliases: Map<string, string>,
  source: string,
  sourceName: string
): CDiagnostic[] {
  const diagnostics: CDiagnostic[] = [];
  for (const fn of functions) {
    if (!fn.supported) continue;
    const parsed = parseCStatements(fn.body, source, fn.bodyStartOffset, fn.name, [], sourceName);
    let sawExecutableStatement = false;

    const report = (statement: { line: number; column: number }, message: string): void => {
      diagnostics.push({
        severity: 'error',
        code: 'C_DECLARATION_SCOPE_UNSUPPORTED',
        message,
        sourceName,
        line: statement.line,
        column: statement.column
      });
    };

    const visit = (statements: ParsedCStmt[], nested: boolean): void => {
      for (const statement of statements) {
        if (statement.kind === 'simple') {
          const declarations = parseScalarDeclarations(statement.text, typeAliases);
          if (declarations) {
            if (nested) {
              report(statement, 'Local declarations inside nested blocks are outside the first-stage C subset.');
            } else if (
              sawExecutableStatement
              && declarations.some((declaration) =>
                !declaration.isStatic
                && (declaration.initializer !== undefined || !!declaration.initializerIdent)
              )
            ) {
              report(statement, 'Initialized local declarations must appear before executable statements in the first-stage C subset.');
            }
            continue;
          }
          sawExecutableStatement = true;
          continue;
        }

        if (statement.kind === 'for') {
          const declarations = parseScalarDeclarations(statement.init, typeAliases);
          if (declarations) {
            report(statement, 'for-loop declarations are outside the first-stage C subset.');
          }
          sawExecutableStatement = true;
          visit(statement.body, true);
          continue;
        }

        sawExecutableStatement = true;
        if (statement.kind === 'if') {
          visit(statement.thenBody, true);
          if (statement.elseBody) visit(statement.elseBody, true);
        } else if (statement.kind === 'while' || statement.kind === 'doWhile') {
          visit(statement.body, true);
        } else if (statement.kind === 'switch') {
          for (const switchCase of statement.cases) visit(switchCase.body, true);
        }
      }
    };

    visit(parsed, false);
  }
  return diagnostics;
}

const MAX_FUNCTION_PARAMETERS = 4;

function parseFunctionParameterList(
  rawParameters: string,
  typeAliases: Map<string, string>,
  diagnostics: CDiagnostic[],
  sourceName: string,
  line: number,
  functionName: string
): { ok: boolean; parameters: CFunctionParameter[] } {
  const trimmed = normalizeWhitespace(rawParameters);
  if (trimmed === '' || trimmed === 'void') {
    return { ok: true, parameters: [] };
  }

  const parts = splitTopLevelCommaList(trimmed);
  if (parts.length > MAX_FUNCTION_PARAMETERS) {
    diagnostics.push({
      severity: 'error',
      code: 'C_FUNCTION_UNSUPPORTED',
      message: `Function ${functionName} supports at most ${MAX_FUNCTION_PARAMETERS} parameters.`,
      sourceName,
      line
    });
    return { ok: false, parameters: [] };
  }

  const parameters: CFunctionParameter[] = [];
  const seen = new Set<string>();
  const typeNames = scalarTypePattern(typeAliases);
  for (const part of parts) {
    const match = new RegExp(
      `^((?:(?:const|volatile|static)\\s+)*(?:${typeNames}))\\s+([A-Za-z_]\\w*)$`
    ).exec(part);
    if (!match) {
      diagnostics.push({
        severity: 'error',
        code: 'C_FUNCTION_UNSUPPORTED',
        message: `Function ${functionName} parameter '${part}' is outside the first-stage C subset.`,
        sourceName,
        line
      });
      return { ok: false, parameters: [] };
    }
    const typeName = normalizeScalarType(match[1], typeAliases);
    if (/\bstatic\b/.test(match[1])) {
      diagnostics.push({
        severity: 'error',
        code: 'C_FUNCTION_UNSUPPORTED',
        message: `Function ${functionName} parameters cannot use the static qualifier.`,
        sourceName,
        line
      });
      return { ok: false, parameters: [] };
    }
    if (!typeName || sizeOfCType(typeName) !== 1) {
      diagnostics.push({
        severity: 'error',
        code: 'C_FUNCTION_UNSUPPORTED',
        message: `Function ${functionName} parameters must be 8-bit types (unsigned char / char).`,
        sourceName,
        line
      });
      return { ok: false, parameters: [] };
    }
    const name = match[2];
    if (seen.has(name)) {
      diagnostics.push({
        severity: 'error',
        code: 'C_VARIABLE_REDEFINED',
        message: `Parameter ${name} is redefined in function ${functionName}.`,
        sourceName,
        line
      });
      return { ok: false, parameters: [] };
    }
    seen.add(name);
    parameters.push({ typeName, name, isConst: /\bconst\b/.test(match[1]) });
  }

  return { ok: true, parameters };
}

function parseScalarVariables(
  source: string,
  functions: CFunctionDefinition[],
  typeAliases: Map<string, string>,
  startAddress: number,
  diagnostics: CDiagnostic[],
  sourceName: string
): ScalarVariable[] {
  const variables: ScalarVariable[] = [];
  let nextAddress = startAddress;
  const globalSource = maskStructDefinitions(maskRanges(source, functions.map((fn) => [fn.startOffset, fn.endOffset])));
  nextAddress = collectScalarDeclarations(
    globalSource,
    source,
    0,
    'global',
    undefined,
    typeAliases,
    nextAddress,
    variables,
    diagnostics,
    sourceName
  );

  for (const fn of functions) {
    if (fn.supported) {
      for (const parameter of fn.parameters) {
        if (!isDataAddressRangeSupported(nextAddress, 1)) {
          diagnostics.push({
            severity: 'error',
            code: 'C_DATA_ADDRESS_RANGE',
            message: `Parameter ${parameter.name} of ${fn.name} does not fit in data RAM (0x80-0xBF).`,
            sourceName,
            line: fn.line
          });
          break;
        }
        variables.push({
          name: parameter.name,
          asmName: `${fn.name}_${parameter.name}`,
          typeName: parameter.typeName,
          address: nextAddress,
          size: 1,
          elementSize: 1,
          isConst: parameter.isConst,
          isStatic: false,
          scope: 'local',
          functionName: fn.name
        });
        nextAddress += 1;
      }
    }
    nextAddress = collectScalarDeclarations(
      fn.body,
      source,
      fn.bodyStartOffset,
      'local',
      fn.name,
      typeAliases,
      nextAddress,
      variables,
      diagnostics,
      sourceName
    );
  }

  if (sourceUsesShiftOperator(source)) {
    nextAddress = appendInternalByteVariable(
      SHIFT_VALUE_TEMP_NAME,
      nextAddress,
      variables,
      diagnostics,
      sourceName
    );
    nextAddress = appendInternalByteVariable(
      SHIFT_COUNT_TEMP_NAME,
      nextAddress,
      variables,
      diagnostics,
      sourceName
    );
  }

  if (sourceUsesIdentRelationalCompare(source)) {
    nextAddress = appendInternalByteVariable(
      BINARY_LEFT_TEMP_NAME,
      nextAddress,
      variables,
      diagnostics,
      sourceName
    );
    nextAddress = appendInternalByteVariable(
      REL_COUNT_TEMP_NAME,
      nextAddress,
      variables,
      diagnostics,
      sourceName
    );
  }

  if (sourceUsesExtendedByteExpressions(source)) {
    for (const name of EXPRESSION_TEMP_NAMES) {
      nextAddress = appendInternalByteVariable(name, nextAddress, variables, diagnostics, sourceName);
    }
  }

  if (sourceUsesRegisterBinaryOperator(source) && !variables.some((variable) => variable.name === BINARY_LEFT_TEMP_NAME)) {
    nextAddress = appendInternalByteVariable(
      BINARY_LEFT_TEMP_NAME,
      nextAddress,
      variables,
      diagnostics,
      sourceName
    );
  }

  if (sourceUsesMultiplyDivideOrModulo(source)) {
    for (const name of [ARITH_LEFT_TEMP_NAME, ARITH_RIGHT_TEMP_NAME, ARITH_RESULT_TEMP_NAME, REL_COUNT_TEMP_NAME]) {
      if (variables.some((variable) => variable.name === name)) continue;
      nextAddress = appendInternalByteVariable(name, nextAddress, variables, diagnostics, sourceName);
    }
  }

  if (functions.some((fn) => fn.supported && fn.interrupt)) {
    nextAddress = appendInternalByteVariable(
      ISR_SAVED_A_TEMP_NAME,
      nextAddress,
      variables,
      diagnostics,
      sourceName
    );
    nextAddress = appendInternalByteVariable(
      ISR_SAVED_STATUS_TEMP_NAME,
      nextAddress,
      variables,
      diagnostics,
      sourceName
    );

    for (const tempName of sharedCompilerTempsBetweenForegroundAndInterrupt(functions)) {
      nextAddress = appendInternalByteVariable(
        isrSavedTempName(tempName),
        nextAddress,
        variables,
        diagnostics,
        sourceName
      );
    }
  }

  return variables;
}

function sharedCompilerTempsBetweenForegroundAndInterrupt(functions: CFunctionDefinition[]): string[] {
  const interruptFunction = functions.find((fn) => fn.supported && fn.interrupt);
  if (!interruptFunction) return [];

  const mainFunction = functions.find((fn) => fn.supported && fn.name === 'main');
  const foregroundFunctions = mainFunction
    ? [mainFunction, ...selectReachableHelperFunctions(functions, mainFunction, interruptFunction)]
    : functions.filter((fn) => fn.supported && !fn.interrupt);
  const foregroundTemps = new Set(
    foregroundFunctions.flatMap((fn) => compilerTempsUsedBySource(fn.body))
  );
  return compilerTempsUsedBySource(interruptFunction.body).filter((name) => foregroundTemps.has(name));
}

function compilerTempsUsedBySource(source: string): string[] {
  const names = new Set<string>();
  if (sourceUsesShiftOperator(source)) {
    names.add(SHIFT_VALUE_TEMP_NAME);
    names.add(SHIFT_COUNT_TEMP_NAME);
  }
  if (sourceUsesIdentRelationalCompare(source) || sourceUsesRegisterBinaryOperator(source)) {
    names.add(BINARY_LEFT_TEMP_NAME);
  }
  if (sourceUsesIdentRelationalCompare(source) || sourceUsesMultiplyDivideOrModulo(source)) {
    names.add(REL_COUNT_TEMP_NAME);
  }
  if (sourceUsesExtendedByteExpressions(source)) {
    for (const name of EXPRESSION_TEMP_NAMES) names.add(name);
  }
  if (sourceUsesMultiplyDivideOrModulo(source)) {
    names.add(ARITH_LEFT_TEMP_NAME);
    names.add(ARITH_RIGHT_TEMP_NAME);
    names.add(ARITH_RESULT_TEMP_NAME);
  }
  return [...names];
}

function isrSavedTempName(tempName: string): string {
  return `${ISR_TEMP_SAVE_PREFIX}${tempName.replace(/^__c_/, '')}`;
}

function collectScalarDeclarations(
  fragment: string,
  source: string,
  baseOffset: number,
  scope: ScalarVariable['scope'],
  functionName: string | undefined,
  typeAliases: Map<string, string>,
  startAddress: number,
  variables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string
): number {
  let nextAddress = startAddress;

  for (const statement of parseSemicolonStatements(fragment, source, baseOffset)) {
    if (statement.text.startsWith('typedef ')) continue;
    const declarations = parseScalarDeclarations(
      statement.text,
      typeAliases,
      diagnostics,
      sourceName,
      statement.line,
      statement.column
    );
    if (!declarations) continue;

    for (const declaration of declarations) {
      const duplicate = variables.some((variable) =>
        variable.name === declaration.name
        && variable.scope === scope
        && variable.functionName === functionName
      );
      if (duplicate) {
        diagnostics.push({
          severity: 'error',
          code: 'C_VARIABLE_REDEFINED',
          message: `Variable ${declaration.name} is already declared in this scope.`,
          sourceName,
          line: statement.line,
          column: statement.column
        });
        continue;
      }

      if (scope === 'local' && declaration.isStatic && declaration.initializerIdent) {
        diagnostics.push({
          severity: 'error',
          code: 'C_INITIALIZER_UNSUPPORTED',
          message: 'Local static variables require an integer-literal initializer in the first-stage C subset.',
          sourceName,
          line: statement.line,
          column: statement.column
        });
      }

      const elementSize = sizeOfCType(declaration.typeName);
      const arrayLength = declaration.arrayLength;
      const size = arrayLength ? elementSize * arrayLength : elementSize;
      if (!isDataAddressRangeSupported(nextAddress, size)) {
        diagnostics.push({
          severity: 'error',
          code: 'C_DATA_ADDRESS_RANGE',
          message: `Variable ${declaration.name} exceeds the 8-bit data address range.`,
          sourceName,
          line: statement.line,
          column: statement.column
        });
        nextAddress += size;
        continue;
      }

      variables.push({
        name: declaration.name,
        asmName: scope === 'local' && functionName ? `${functionName}_${declaration.name}` : declaration.name,
        typeName: declaration.typeName,
        address: nextAddress,
        size,
        elementSize,
        arrayLength,
        initializer: declaration.initializer,
        initializerIdent:
          scope === 'local' && declaration.isStatic ? undefined : declaration.initializerIdent,
        isConst: declaration.isConst,
        isStatic: declaration.isStatic,
        scope,
        functionName
      });
      nextAddress += size;
    }
  }

  return nextAddress;
}

function appendInternalByteVariable(
  name: string,
  startAddress: number,
  variables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string
): number {
  if (variables.some((variable) => variable.asmName === name || variable.name === name)) {
    diagnostics.push({
      severity: 'error',
      code: 'C_IDENTIFIER_RESERVED',
      message: `Identifier ${name} is reserved for compiler-generated temporaries.`,
      sourceName,
      line: 1
    });
    return startAddress;
  }

  if (!isDataAddressRangeSupported(startAddress, 1)) {
    diagnostics.push({
      severity: 'error',
      code: 'C_DATA_ADDRESS_RANGE',
      message: `Internal compiler temporary ${name} exceeds the on-chip RAM data address range.`,
      sourceName,
      line: 1
    });
    return startAddress + 1;
  }

  variables.push({
    name,
    asmName: name,
    typeName: 'unsigned char',
    address: startAddress,
    size: 1,
    elementSize: 1,
    isConst: false,
    isStatic: false,
    scope: 'internal'
  });
  return startAddress + 1;
}

function parseScalarDeclarations(
  statement: string,
  typeAliases: Map<string, string>,
  diagnostics?: CDiagnostic[],
  sourceName?: string,
  line?: number,
  column?: number
): ParsedScalarDeclaration[] | null {
  const typeNames = scalarTypePattern(typeAliases);
  const match = new RegExp(`^((?:(?:const|volatile|static)\\s+)*(?:${typeNames}))\\s+(.+)$`).exec(statement);
  if (!match) return null;
  const typeName = normalizeScalarType(match[1], typeAliases);
  if (!typeName) return null;
  const isConst = /\bconst\b/.test(match[1]);
  const isStatic = /\bstatic\b/.test(match[1]);
  const location = typeof line === 'number'
    ? { line, ...(column !== undefined ? { column } : {}) }
    : null;
  const declarations: ParsedScalarDeclaration[] = [];

  for (const declarator of splitTopLevelCommaList(match[2])) {
    const declaration = parseSingleScalarDeclarator(
      typeName,
      declarator,
      diagnostics,
      sourceName,
      location,
      { isConst, isStatic }
    );
    if (declaration) declarations.push(declaration);
  }

  return declarations;
}

function parseScalarDeclaration(
  statement: string,
  typeAliases: Map<string, string>,
  diagnostics?: CDiagnostic[],
  sourceName?: string,
  line?: number,
  column?: number
): ParsedScalarDeclaration | null {
  const declarations = parseScalarDeclarations(statement, typeAliases, diagnostics, sourceName, line, column);
  return declarations?.length === 1 ? declarations[0] : null;
}

function parseSingleScalarDeclarator(
  typeName: string,
  declarator: string,
  diagnostics?: CDiagnostic[],
  sourceName?: string,
  location?: { line: number; column?: number } | null,
  qualifiers: Pick<ParsedScalarDeclaration, 'isConst' | 'isStatic'> = { isConst: false, isStatic: false }
): ParsedScalarDeclaration | null {
  if (isPointerDeclarator(declarator)) {
    return null;
  }

  const arrayMatch = /^([A-Za-z_]\w*)\s*\[\s*([^\]]*)\s*\]\s*(?:=\s*(.+))?$/.exec(declarator);
  if (arrayMatch) {
    const [, name, lengthText, initializerText] = arrayMatch;
    const arrayLength = parseCIntegerLiteral(lengthText.trim());
    if (arrayLength === null || arrayLength <= 0 || arrayLength > 64) {
      if (diagnostics && sourceName && location) {
        diagnostics.push({
          severity: 'error',
          code: 'C_ARRAY_UNSUPPORTED',
          message: 'One-dimensional arrays require a constant length between 1 and 64.',
          sourceName,
          ...location
        });
      }
      return null;
    }

    let initializer: number[] | undefined;
    if (typeof initializerText === 'string') {
      const list = parseBraceInitializerList(initializerText.trim());
      if (!list) {
        if (diagnostics && sourceName && location) {
          diagnostics.push({
            severity: 'error',
            code: 'C_INITIALIZER_UNSUPPORTED',
            message: 'Array initializers must be a brace list of integer literals.',
            sourceName,
            ...location
          });
        }
        return null;
      }
      if (list.length > arrayLength) {
        if (diagnostics && sourceName && location) {
          diagnostics.push({
            severity: 'error',
            code: 'C_INITIALIZER_UNSUPPORTED',
            message: `Array initializer has ${list.length} values but array length is ${arrayLength}.`,
            sourceName,
            ...location
          });
        }
        return null;
      }
      initializer = list;
    }

    return { typeName, name, arrayLength, initializer, ...qualifiers };
  }

  if (/\[[^\]]*\]/.test(declarator)) {
    if (diagnostics && sourceName && location) {
      diagnostics.push({
        severity: 'error',
        code: 'C_ARRAY_UNSUPPORTED',
        message: 'Only one-dimensional arrays with a constant length are supported.',
        sourceName,
        ...location
      });
    }
    return null;
  }

  const scalarMatch = /^([A-Za-z_]\w*)\s*(?:=\s*(.+))?$/.exec(declarator);
  if (!scalarMatch) return null;
  const [, name, initializerText] = scalarMatch;
  if (typeof initializerText !== 'string') {
    return { typeName, name, ...qualifiers };
  }

  const trimmedInit = stripOuterParentheses(initializerText.trim());
  const initializer = parseCIntegerLiteral(trimmedInit);
  if (initializer !== null) {
    return { typeName, name, initializer, ...qualifiers };
  }

  if (/^[A-Za-z_]\w*$/.test(trimmedInit)) {
    return { typeName, name, initializerIdent: trimmedInit, ...qualifiers };
  }

  if (diagnostics && sourceName && location) {
    diagnostics.push({
      severity: 'error',
      code: 'C_INITIALIZER_UNSUPPORTED',
      message: 'Scalar initializers must be integer literals or identifiers in the first-stage C subset.',
      sourceName,
      ...location
    });
  }
  return null;
}

function isPointerDeclarator(declarator: string): boolean {
  const trimmed = declarator.trim();
  return /^(?:\(\s*)?\*\s*[A-Za-z_]\w*/.test(trimmed);
}

function parseBraceInitializerList(text: string): number[] | null {
  const match = /^\{([\s\S]*)\}$/.exec(text);
  if (!match) return null;
  const body = match[1].trim();
  if (!body) return [];
  const values: number[] = [];
  for (const part of splitTopLevelCommaList(body)) {
    const value = parseCIntegerLiteral(part.trim());
    if (value === null) return null;
    values.push(value);
  }
  return values;
}

function splitTopLevelCommaList(text: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let parenDepth = 0;
  let quote: '"' | "'" | null = null;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quote) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === '\\') {
        escaped = true;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }

    if (char === '{') braceDepth += 1;
    else if (char === '}') braceDepth = Math.max(0, braceDepth - 1);
    else if (char === '[') bracketDepth += 1;
    else if (char === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (char === '(') parenDepth += 1;
    else if (char === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (char === ',' && braceDepth === 0 && bracketDepth === 0 && parenDepth === 0) {
      const part = text.slice(start, index).trim();
      if (part) parts.push(part);
      start = index + 1;
    }
  }

  const part = text.slice(start).trim();
  if (part) parts.push(part);
  return parts;
}

function columnAtOffset(source: string, offset: number): number {
  const end = Math.min(offset, source.length);
  let column = 1;
  for (let i = end - 1; i >= 0; i -= 1) {
    if (source[i] === '\n') break;
    column += 1;
  }
  return column;
}

function emitAsm(
  source: string,
  structs: CStructType[],
  variables: StructVariable[],
  scalarVariables: ScalarVariable[],
  functions: CFunctionDefinition[],
  typeAliases: Map<string, string>,
  diagnostics: CDiagnostic[],
  sourceName: string,
  emitEntryPoint: boolean,
  externalFunctions: CFunctionDefinition[]
): EmitAsmResult {
  const lines: string[] = [
    `; Generated from ${sourceName}`,
    '; HK64S8x C frontend stage 1',
    ...Object.entries(REGISTER_ADDRESSES).map(([name, address]) => `${name} EQU ${formatAddress(address)}`),
    ''
  ];
  const sourceMap: CSourceMapEntry[] = [];
  const structByName = new Map(structs.map((structType) => [structType.name, structType]));
  const variableByName = new Map(variables.map((variable) => [variable.name, variable]));
  const functionsByName = new Map(
    [...functions, ...externalFunctions]
      .filter((fn) => fn.supported)
      .map((fn) => [fn.name, fn] as const)
  );

  for (const structType of structs) {
    lines.push(`; struct ${structType.name} size=${structType.size}`);
  }

  if (structs.length > 0) {
    lines.push('');
  }

  for (const variable of variables) {
    const structType = structByName.get(variable.typeName);
    if (!structType) continue;
    for (const member of structType.members) {
      lines.push(`${variable.name}_${member.name} EQU ${formatAddress(variable.address + member.offset)}`);
      if (member.size === 2) {
        lines.push(`${variable.name}_${member.name}_H EQU ${formatAddress(variable.address + member.offset + 1)}`);
      }
    }
  }

  for (const variable of scalarVariables) {
    if (variable.arrayLength) {
      lines.push(`${variable.asmName} EQU ${formatAddress(variable.address)}`);
      for (let index = 0; index < variable.arrayLength; index += 1) {
        const elementAddress = variable.address + index * variable.elementSize;
        lines.push(`${variable.asmName}_${index} EQU ${formatAddress(elementAddress)}`);
        if (variable.elementSize === 2) {
          lines.push(`${variable.asmName}_${index}_H EQU ${formatAddress(elementAddress + 1)}`);
        }
      }
      continue;
    }
    lines.push(`${variable.asmName} EQU ${formatAddress(variable.address)}`);
    if (variable.elementSize === 2) {
      lines.push(`${variable.asmName}_H EQU ${formatAddress(variable.address + 1)}`);
    }
  }

  const detectedMainFunction = functions.find((fn) => fn.name === 'main' && fn.supported);
  if (!emitEntryPoint && detectedMainFunction) {
    diagnostics.push({
      severity: 'error',
      code: 'C_MULTIPLE_ENTRY',
      message: 'A non-main source file cannot define an entry function main().',
      sourceName,
      line: detectedMainFunction.line
    });
  }
  const mainFunction = emitEntryPoint ? detectedMainFunction : undefined;
  const interruptFunctions = functions.filter((fn) => fn.supported && fn.interrupt);
  if (interruptFunctions.length > 1) {
    for (const fn of interruptFunctions.slice(1)) {
      diagnostics.push({
        severity: 'error',
        code: 'C_INTERRUPT_MULTIPLE',
        message: 'Only one shared interrupt entry function is supported.',
        sourceName,
        line: fn.line
      });
    }
  }
  const interruptFunction = interruptFunctions[0];
  const helperFunctions = selectReachableHelperFunctions(functions, mainFunction, interruptFunction);
  lines.push('', 'ORG 0x0000');

  if (interruptFunction) {
    lines.push('    JMP main');
    lines.push('', 'ORG 0x0008', `    JMP ${interruptFunction.name}`, '');
  }

  if (mainFunction) {
    const mainExitLabel = '__c_main_exit';
    emitFunction(
      mainFunction,
      source,
      variableByName,
      structByName,
      scalarVariables,
      functionsByName,
      typeAliases,
      diagnostics,
      sourceName,
      lines,
      sourceMap,
      `JMP ${mainExitLabel}`
    );
    lines.push(`${mainExitLabel}:`, `    JMP ${mainExitLabel}`);
  } else if (emitEntryPoint) {
    lines.push('main:');
    emitVariableInitializers(
      scalarVariables.filter((variable) => variable.scope === 'global'),
      scalarVariables,
      variableByName,
      structByName,
      1,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    );
    const terminated = emitStatements(
      parseTopLevelStatements(source, functions),
      variableByName,
      structByName,
      scalarVariables,
      functionsByName,
      typeAliases,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    );
    if (!terminated) lines.push('    RET');
  }

  for (const fn of helperFunctions) {
    lines.push('');
    emitFunction(
      fn,
      source,
      variableByName,
      structByName,
      scalarVariables,
      functionsByName,
      typeAliases,
      diagnostics,
      sourceName,
      lines,
      sourceMap,
      'RET'
    );
  }

  if (interruptFunction) {
    const preservedTemps = compilerTempsToPreserveAcrossInterrupt(scalarVariables);
    const entryPrologue = [
      `    MOV ${ISR_SAVED_A_TEMP_NAME}, A`,
      '    MOV A, STATUS',
      `    MOV ${ISR_SAVED_STATUS_TEMP_NAME}, A`,
      ...preservedTemps.flatMap((tempName) => [
        `    MOV A, ${tempName}`,
        `    MOV ${isrSavedTempName(tempName)}, A`
      ])
    ];
    const exitEpilogue = [
      ...preservedTemps.slice().reverse().flatMap((tempName) => [
        `    MOV A, ${isrSavedTempName(tempName)}`,
        `    MOV ${tempName}, A`
      ]),
      `    MOV A, ${ISR_SAVED_STATUS_TEMP_NAME}`,
      '    MOV STATUS, A',
      `    MOV A, ${ISR_SAVED_A_TEMP_NAME}`
    ];
    lines.push('');
    emitFunction(
      interruptFunction,
      source,
      variableByName,
      structByName,
      scalarVariables,
      functionsByName,
      typeAliases,
      diagnostics,
      sourceName,
      lines,
      sourceMap,
      'RETI',
      entryPrologue,
      exitEpilogue
    );
  }

  lines.push('END');
  return {
    asm: `${lines.join('\n')}\n`,
    sourceMap
  };
}

function compilerTempsToPreserveAcrossInterrupt(scalarVariables: ScalarVariable[]): string[] {
  return scalarVariables
    .filter((variable) =>
      variable.scope === 'internal'
      && variable.name !== ISR_SAVED_A_TEMP_NAME
      && variable.name !== ISR_SAVED_STATUS_TEMP_NAME
      && scalarVariables.some((candidate) => candidate.name === isrSavedTempName(variable.name))
    )
    .map((variable) => variable.name);
}

function selectReachableHelperFunctions(
  functions: CFunctionDefinition[],
  mainFunction: CFunctionDefinition | undefined,
  interruptFunction: CFunctionDefinition | undefined
): CFunctionDefinition[] {
  const candidates = functions.filter(
    (fn) => fn.supported && fn.name !== 'main' && fn !== interruptFunction
  );

  // Without main(), preserve the legacy behavior for top-level source files.
  if (!mainFunction) return candidates;

  const candidateByName = new Map(candidates.map((fn) => [fn.name, fn] as const));
  const pending = [mainFunction, ...(interruptFunction ? [interruptFunction] : [])];
  const visited = new Set<string>();
  const reachable = new Set<string>();

  while (pending.length > 0) {
    const fn = pending.pop()!;
    if (visited.has(fn.name)) continue;
    visited.add(fn.name);

    for (const match of fn.body.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)) {
      const callee = candidateByName.get(match[1]);
      if (!callee || reachable.has(callee.name)) continue;
      reachable.add(callee.name);
      pending.push(callee);
    }
  }

  return candidates.filter((fn) => reachable.has(fn.name));
}

function emitFunction(
  fn: CFunctionDefinition,
  source: string,
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  functionsByName: Map<string, CFunctionDefinition>,
  typeAliases: Map<string, string>,
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[],
  returnInstruction = 'RET',
  entryPrologue: string[] = [],
  exitEpilogue: string[] = []
): void {
  lines.push(`${fn.name}:`, ...entryPrologue);
  const initializerVariables =
    fn.name === 'main'
      ? scalarVariables.filter(
          (variable) =>
            variable.scope === 'global'
            || (variable.scope === 'local'
              && (variable.isStatic
                || ((variable.initializer !== undefined || !!variable.initializerIdent)
                  && variable.functionName === fn.name)))
        )
      : scalarVariables.filter(
          (variable) =>
            (variable.initializer !== undefined || !!variable.initializerIdent)
            && variable.scope === 'local'
            && variable.functionName === fn.name
            && !variable.isStatic
        );
  emitVariableInitializers(
    initializerVariables,
    scalarVariables,
    variableByName,
    structByName,
    fn.line,
    diagnostics,
    sourceName,
    lines,
    sourceMap
  );
  const nextLabel = createLabelAllocator(`${fn.name}_L`);
  const sink = createEmitSink(lines, sourceMap);
  const stmts = parseCStatements(fn.body, source, fn.bodyStartOffset, fn.name, diagnostics, sourceName);
  const terminated = emitParsedStatements(
    stmts,
    variableByName,
    structByName,
    scalarVariables,
    functionsByName,
    typeAliases,
    diagnostics,
    sourceName,
    lines,
    sourceMap,
      sink,
      nextLabel,
      null,
      returnInstruction,
      exitEpilogue
  );
  if (!terminated) lines.push(...exitEpilogue, `    ${returnInstruction}`);
}

function emitVariableInitializers(
  variables: ScalarVariable[],
  allScalarVariables: ScalarVariable[],
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  sourceLine: number,
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): void {
  for (const variable of variables) {
    const zeroInitializeStaticStorage = (variable.scope === 'global' || variable.isStatic)
      && variable.initializer === undefined
      && !variable.initializerIdent;
    if (!zeroInitializeStaticStorage && variable.initializer === undefined && !variable.initializerIdent) continue;

    if (variable.arrayLength) {
      const values = Array.isArray(variable.initializer) ? variable.initializer : [];
      for (let index = 0; index < variable.arrayLength; index += 1) {
        const value = values[index] ?? 0;
        emitLiteralAssignment(
          {
            asmName: `${variable.asmName}_${index}`,
            size: variable.elementSize,
            highAsmName: variable.elementSize === 2 ? `${variable.asmName}_${index}_H` : undefined
          },
          value,
          sourceLine,
          diagnostics,
          sourceName,
          lines,
          sourceMap
        );
      }
      continue;
    }

    if (variable.initializerIdent) {
      const sourceOperand = resolveOperand(
        variable.initializerIdent,
        variable.functionName,
        variableByName,
        structByName,
        allScalarVariables,
        diagnostics,
        sourceName,
        sourceLine
      );
      if (!sourceOperand) continue;
      emitOperandAssignment(
        {
          asmName: variable.asmName,
          size: variable.elementSize,
          highAsmName: variable.elementSize === 2 ? `${variable.asmName}_H` : undefined
        },
        sourceOperand,
        sourceLine,
        diagnostics,
        sourceName,
        lines,
        sourceMap
      );
      continue;
    }

    if (typeof variable.initializer !== 'number' && !zeroInitializeStaticStorage) continue;
    const initializerValue = typeof variable.initializer === 'number' ? variable.initializer : 0;
    emitLiteralAssignment(
      {
        asmName: variable.asmName,
        size: variable.elementSize,
        highAsmName: variable.elementSize === 2 ? `${variable.asmName}_H` : undefined
      },
      initializerValue,
      sourceLine,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    );
  }
}

function createEmitSink(lines: string[], sourceMap: CSourceMapEntry[]): EmitLineSink {
  return {
    pushMapped(mappedSourceName, line, asmText) {
      emitMappedLine(lines, sourceMap, mappedSourceName, line, asmText);
    },
    pushRaw(asmText) {
      lines.push(asmText);
    }
  };
}

function emitParsedStatements(
  statements: ParsedCStmt[],
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  functionsByName: Map<string, CFunctionDefinition>,
  typeAliases: Map<string, string>,
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[],
  sink: EmitLineSink,
  nextLabel: () => string,
  loop: { breakLabel: string; continueLabel?: string } | null,
  returnInstruction = 'RET',
  returnEpilogue: string[] = []
): boolean {
  for (const statement of statements) {
    if (statement.kind === 'return') {
      const returnText = statement.text.startsWith('return') ? statement.text : `return ${statement.text}`;
      const returnMatch = /^return(?:\s+(.+))?$/.exec(returnText);
      const rawValue = returnMatch?.[1]?.trim();
      const supported = typeof rawValue === 'undefined' || parseCIntegerLiteral(rawValue) === 0;
      if (!supported) {
        diagnostics.push({
          severity: 'error',
          code: 'C_RETURN_UNSUPPORTED',
          message: 'Only return; and return 0; are supported in the first-stage C subset.',
          sourceName,
          line: statement.line,
        column: statement.column
        });
      }
      for (const epilogueLine of returnEpilogue) sink.pushRaw(epilogueLine);
      sink.pushMapped(sourceName, statement.line, `    ${returnInstruction}`);
      return true;
    }

    if (statement.kind === 'break') {
      if (!loop) {
        diagnostics.push({
          severity: 'error',
          code: 'C_BREAK_OUTSIDE_LOOP',
          message: 'break is only valid inside a loop.',
          sourceName,
          line: statement.line,
        column: statement.column
        });
      } else {
        sink.pushMapped(sourceName, statement.line, `    JMP ${loop.breakLabel}`);
      }
      continue;
    }

    if (statement.kind === 'continue') {
      if (!loop?.continueLabel) {
        diagnostics.push({
          severity: 'error',
          code: 'C_CONTINUE_OUTSIDE_LOOP',
          message: 'continue is only valid inside a loop.',
          sourceName,
          line: statement.line,
        column: statement.column
        });
      } else {
        sink.pushMapped(sourceName, statement.line, `    JMP ${loop.continueLabel}`);
      }
      continue;
    }

    if (statement.kind === 'if') {
      const elseLabel = nextLabel();
      const endLabel = nextLabel();
      emitConditionJumpFalse(
        statement.condition,
        elseLabel,
        statement.line,
        sourceName,
        sink,
        diagnostics,
        createConditionIdentResolver(statement.functionName, scalarVariables),
        statement.conditionColumn
      );
      const thenTerminated = emitParsedStatements(
        statement.thenBody,
        variableByName,
        structByName,
        scalarVariables,
        functionsByName,
        typeAliases,
        diagnostics,
        sourceName,
        lines,
        sourceMap,
        sink,
        nextLabel,
        loop,
        returnInstruction,
        returnEpilogue
      );
      if (!thenTerminated) sink.pushMapped(sourceName, statement.line, `    JMP ${endLabel}`);
      sink.pushRaw(`${elseLabel}:`);
      if (statement.elseBody) {
        emitParsedStatements(
          statement.elseBody,
          variableByName,
          structByName,
          scalarVariables,
          functionsByName,
          typeAliases,
          diagnostics,
          sourceName,
          lines,
          sourceMap,
          sink,
          nextLabel,
          loop,
          returnInstruction,
          returnEpilogue
        );
      }
      sink.pushRaw(`${endLabel}:`);
      continue;
    }

    if (statement.kind === 'while') {
      const loopLabel = nextLabel();
      const endLabel = nextLabel();
      sink.pushRaw(`${loopLabel}:`);
      emitConditionJumpFalse(
        statement.condition,
        endLabel,
        statement.line,
        sourceName,
        sink,
        diagnostics,
        createConditionIdentResolver(statement.functionName, scalarVariables),
        statement.conditionColumn
      );
      emitParsedStatements(
        statement.body,
        variableByName,
        structByName,
        scalarVariables,
        functionsByName,
        typeAliases,
        diagnostics,
        sourceName,
        lines,
        sourceMap,
        sink,
        nextLabel,
        { breakLabel: endLabel, continueLabel: loopLabel },
        returnInstruction,
        returnEpilogue
      );
      sink.pushMapped(sourceName, statement.line, `    JMP ${loopLabel}`);
      sink.pushRaw(`${endLabel}:`);
      continue;
    }

    if (statement.kind === 'doWhile') {
      const loopLabel = nextLabel();
      const continueLabel = nextLabel();
      const endLabel = nextLabel();
      const repeatLabel = nextLabel();
      sink.pushRaw(`${loopLabel}:`);
      emitParsedStatements(
        statement.body,
        variableByName,
        structByName,
        scalarVariables,
        functionsByName,
        typeAliases,
        diagnostics,
        sourceName,
        lines,
        sourceMap,
        sink,
        nextLabel,
        { breakLabel: endLabel, continueLabel },
        returnInstruction,
        returnEpilogue
      );
      sink.pushRaw(`${continueLabel}:`);
      emitConditionJumpFalse(
        statement.condition.trim() || '0',
        endLabel,
        statement.conditionLine,
        sourceName,
        sink,
        diagnostics,
        createConditionIdentResolver(statement.functionName, scalarVariables),
        statement.conditionColumn
      );
      sink.pushMapped(sourceName, statement.conditionLine, `    JMP ${repeatLabel}`);
      sink.pushRaw(`${endLabel}:`);
      sink.pushMapped(sourceName, statement.conditionLine, `    JMP ${endLabel}_done`);
      sink.pushRaw(`${repeatLabel}:`);
      sink.pushMapped(sourceName, statement.conditionLine, `    JMP ${loopLabel}`);
      sink.pushRaw(`${endLabel}_done:`);
      continue;
    }

    if (statement.kind === 'switch') {
      const endLabel = nextLabel();
      const caseLabels = statement.cases.map(() => nextLabel());
      const defaultIndex = statement.cases.findIndex((candidate) => candidate.value === null);
      const defaultLabel = defaultIndex >= 0 ? caseLabels[defaultIndex] : endLabel;
      const validCaseValues = new Set<number>();
      const invalidCaseIndexes = new Set<number>();
      for (let index = 0; index < statement.cases.length; index += 1) {
        const switchCase = statement.cases[index];
        if (switchCase.value === null) continue;
        if (switchCase.value < 0 || switchCase.value > 0xff) {
          diagnostics.push({
            severity: 'error',
            code: 'C_SWITCH_UNSUPPORTED',
            message: `case value ${switchCase.value} is outside the supported 8-bit range 0x00..0xFF.`,
            sourceName,
            line: switchCase.line,
            column: switchCase.column
          });
          invalidCaseIndexes.add(index);
          continue;
        }
        if (validCaseValues.has(switchCase.value)) {
          diagnostics.push({
            severity: 'error',
            code: 'C_SWITCH_UNSUPPORTED',
            message: `Duplicate case value ${switchCase.value}.`,
            sourceName,
            line: switchCase.line,
            column: switchCase.column
          });
          invalidCaseIndexes.add(index);
          continue;
        }
        validCaseValues.add(switchCase.value);
      }
      const expressionLiteral = parseCIntegerLiteral(statement.expression);
      const expressionOperand = expressionLiteral === null
        ? resolveOperand(
          statement.expression,
          statement.functionName,
          variableByName,
          structByName,
          scalarVariables,
          diagnostics,
          sourceName,
          statement.line,
          statement.column
        )
        : null;

      if (expressionLiteral !== null) {
        const matchedIndex = statement.cases.findIndex(
          (candidate, index) => candidate.value === expressionLiteral && !invalidCaseIndexes.has(index)
        );
        sink.pushMapped(
          sourceName,
          statement.line,
          `    JMP ${matchedIndex >= 0 ? caseLabels[matchedIndex] : defaultLabel}`
        );
      } else if (!expressionOperand) {
        sink.pushMapped(sourceName, statement.line, `    JMP ${defaultLabel}`);
      } else if (expressionOperand.size !== 1) {
        diagnostics.push({
          severity: 'error',
          code: 'C_SWITCH_UNSUPPORTED',
          message: 'switch expressions must be 8-bit values in the first-stage C subset.',
          sourceName,
          line: statement.line,
          column: statement.column
        });
        sink.pushMapped(sourceName, statement.line, `    JMP ${defaultLabel}`);
      } else {
        for (let index = 0; index < statement.cases.length; index += 1) {
          const switchCase = statement.cases[index];
          if (switchCase.value === null || invalidCaseIndexes.has(index)) continue;
          const nextCompareLabel = nextLabel();
          sink.pushMapped(sourceName, switchCase.line, `    MOV A, ${expressionOperand.asmName}`);
          sink.pushMapped(sourceName, switchCase.line, `    SE #${formatImmediate(switchCase.value & 0xff)}`);
          sink.pushMapped(sourceName, switchCase.line, `    JMP ${nextCompareLabel}`);
          sink.pushMapped(sourceName, switchCase.line, `    JMP ${caseLabels[index]}`);
          sink.pushRaw(`${nextCompareLabel}:`);
        }
        sink.pushMapped(sourceName, statement.line, `    JMP ${defaultLabel}`);
      }

      for (let index = 0; index < statement.cases.length; index += 1) {
        const switchCase = statement.cases[index];
        sink.pushRaw(`${caseLabels[index]}:`);
        emitParsedStatements(
          switchCase.body,
          variableByName,
          structByName,
          scalarVariables,
          functionsByName,
          typeAliases,
          diagnostics,
          sourceName,
          lines,
          sourceMap,
          sink,
          nextLabel,
          { breakLabel: endLabel, continueLabel: loop?.continueLabel },
          returnInstruction,
          returnEpilogue
        );
      }
      sink.pushRaw(`${endLabel}:`);
      continue;
    }

    if (statement.kind === 'for') {
      const loopLabel = nextLabel();
      const continueLabel = nextLabel();
      const endLabel = nextLabel();
      if (statement.init.trim()) {
        emitStatement(
          { text: statement.init, line: statement.line,
        column: statement.column, functionName: statement.functionName },
          variableByName,
          structByName,
          scalarVariables,
          functionsByName,
          typeAliases,
          diagnostics,
          sourceName,
          lines,
          sourceMap
        );
      }
      sink.pushRaw(`${loopLabel}:`);
      emitConditionJumpFalse(
        statement.condition.trim() || '1',
        endLabel,
        statement.line,
        sourceName,
        sink,
        diagnostics,
        createConditionIdentResolver(statement.functionName, scalarVariables),
        statement.conditionColumn
      );
      emitParsedStatements(
        statement.body,
        variableByName,
        structByName,
        scalarVariables,
        functionsByName,
        typeAliases,
        diagnostics,
        sourceName,
        lines,
        sourceMap,
        sink,
        nextLabel,
        { breakLabel: endLabel, continueLabel },
        returnInstruction,
        returnEpilogue
      );
      sink.pushRaw(`${continueLabel}:`);
      if (statement.step.trim()) {
        emitStatement(
          { text: statement.step, line: statement.line,
        column: statement.column, functionName: statement.functionName },
          variableByName,
          structByName,
          scalarVariables,
          functionsByName,
          typeAliases,
          diagnostics,
          sourceName,
          lines,
          sourceMap
        );
      }
      sink.pushMapped(sourceName, statement.line, `    JMP ${loopLabel}`);
      sink.pushRaw(`${endLabel}:`);
      continue;
    }

    if (statement.kind === 'simple') {
      emitStatement(
        {
          text: statement.text,
          line: statement.line,
        column: statement.column,
          functionName: statement.functionName
        },
        variableByName,
        structByName,
        scalarVariables,
        functionsByName,
        typeAliases,
        diagnostics,
        sourceName,
        lines,
        sourceMap
      );
    }
  }
  return false;
}

function emitStatements(
  statements: CStatement[],
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  functionsByName: Map<string, CFunctionDefinition>,
  typeAliases: Map<string, string>,
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): boolean {
  for (const statement of statements) {
    if (emitReturnStatement(statement, diagnostics, sourceName, lines, sourceMap)) {
      return true;
    }
    emitStatement(
      statement,
      variableByName,
      structByName,
      scalarVariables,
      functionsByName,
      typeAliases,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    );
  }
  return false;
}

function emitReturnStatement(
  statement: CStatement,
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): boolean {
  const returnMatch = /^return(?:\s+(.+))?$/.exec(statement.text);
  if (!returnMatch) return false;

  const rawValue = returnMatch[1]?.trim();
  const supported = typeof rawValue === 'undefined' || parseCIntegerLiteral(rawValue) === 0;
  if (!supported) {
    diagnostics.push({
      severity: 'error',
      code: 'C_RETURN_UNSUPPORTED',
      message: 'Only return; and return 0; are supported in the first-stage C subset.',
      sourceName,
      line: statement.line,
        column: statement.column
    });
  }
  emitMappedLine(lines, sourceMap, sourceName, statement.line, '    RET');
  return true;
}

function parseTopLevelStatements(source: string, functions: CFunctionDefinition[]): CStatement[] {
  const executableSource = maskRanges(maskStructDefinitions(source), functions.map((fn) => [fn.startOffset, fn.endOffset]));
  return parseSemicolonStatements(executableSource, source, 0);
}

function parseSemicolonStatements(
  fragment: string,
  originalSource: string,
  baseOffset = 0,
  functionName?: string
): CStatement[] {
  const statements: CStatement[] = [];
  const statementSource = maskUnsupportedControlFlowBlocks(fragment);
  let start = 0;
  let braceDepth = 0;

  for (let index = 0; index < statementSource.length; index += 1) {
    const char = statementSource[index];
    if (char === '{') {
      braceDepth += 1;
      continue;
    }
    if (char === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      continue;
    }
    if (char !== ';' || braceDepth !== 0) continue;

    const raw = statementSource.slice(start, index);
    const text = raw.trim();
    if (text && !text.startsWith('#')) {
      const leading = raw.match(/^\s*/)?.[0].length ?? 0;
      const statementOffset = start + leading;
      statements.push({
        text,
        line: lineAtOffset(originalSource, baseOffset + statementOffset),
        column: columnAtOffset(originalSource, baseOffset + statementOffset),
        functionName
      });
    }
    start = index + 1;
  }

  return statements;
}

function maskUnsupportedControlFlowBlocks(fragment: string): string {
  const chars = Array.from(fragment);
  const blockPattern = /\b(?:(switch)\s*\([^)]*\)\s*|(do)\s*)\{/g;
  let match: RegExpExecArray | null;

  while ((match = blockPattern.exec(fragment)) !== null) {
    const openingBraceOffset = blockPattern.lastIndex - 1;
    const closingBraceOffset = findMatchingBrace(fragment, openingBraceOffset);
    if (closingBraceOffset < 0) continue;

    let maskEndOffset = closingBraceOffset;
    if (match[2] === 'do') {
      const trailingWhile = /^\s*while\s*\([^)]*\)\s*;?/.exec(fragment.slice(closingBraceOffset + 1));
      if (trailingWhile) {
        maskEndOffset = closingBraceOffset + trailingWhile[0].length;
      }
    }

    for (let index = match.index; index <= maskEndOffset; index += 1) {
      if (chars[index] !== '\r' && chars[index] !== '\n') {
        chars[index] = ' ';
      }
    }
    blockPattern.lastIndex = maskEndOffset + 1;
  }

  return chars.join('');
}

function emitStatement(
  statement: CStatement,
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  functionsByName: Map<string, CFunctionDefinition>,
  typeAliases: Map<string, string>,
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): void {
  if (statement.text.startsWith('typedef ')) return;
  const declarations = parseScalarDeclarations(statement.text, typeAliases);
  if (declarations) return;

  const compoundAssignment = /^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?(?:\s*\[\s*[^\]]+\s*\])?)\s*(\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<=|>>=)\s*(.+)$/.exec(statement.text);
  if (compoundAssignment) {
    const [, target, rawOperator, rawValue] = compoundAssignment;
    const targetOperand = resolveOperand(
      target,
      statement.functionName,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName,
      statement.line,
      statement.column
    );
    if (!targetOperand) return;
    if (!ensureWritableOperand(targetOperand, statement, diagnostics, sourceName)) return;
    const operator = rawOperator.slice(0, -1);
    const leftExpression = parseByteExpression(target);
    const rightExpression = parseByteExpression(rawValue.trim());
    if (targetOperand.size === 1 && leftExpression && rightExpression) {
      if (emitByteExpressionToA(
        { kind: 'binary', operator, left: leftExpression, right: rightExpression },
        statement,
        variableByName,
        structByName,
        scalarVariables,
        diagnostics,
        sourceName,
        lines,
        sourceMap
      )) {
        emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${targetOperand.asmName}, A`);
      }
      return;
    }
    emitBinaryAssignment(
      targetOperand,
      target,
      operator,
      rawValue.trim(),
      statement,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    );
    return;
  }

  const unaryUpdate = /^(?:\+\+|--)?\s*([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?(?:\s*\[\s*[^\]]+\s*\])?)\s*(?:\+\+|--)?$/.exec(statement.text);
  if (unaryUpdate && /(\+\+|--)/.test(statement.text)) {
    const [, target] = unaryUpdate;
    const targetOperand = resolveOperand(
      target,
      statement.functionName,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName,
      statement.line,
      statement.column
    );
    if (!targetOperand) return;
    if (!ensureWritableOperand(targetOperand, statement, diagnostics, sourceName)) return;
    if (targetOperand.size === 1) {
      const isIncrement = statement.text.includes('++');
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${targetOperand.asmName}`);
      emitMappedLine(
        lines,
        sourceMap,
        sourceName,
        statement.line,
        `    ${isIncrement ? 'ADD' : 'SUB'} A, #0x01`
      );
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${targetOperand.asmName}, A`);
      return;
    }

    if (targetOperand.size === 2 && targetOperand.highAsmName) {
      emitWordIncrementOrDecrement(
        targetOperand,
        statement.text.includes('++'),
        statement.line,
        sourceName,
        lines,
        sourceMap
      );
      return;
    }

    diagnostics.push({
      severity: 'error',
      code: 'C_OPERATOR_UNSUPPORTED',
      message: 'Increment and decrement are only supported for 8-bit and 16-bit targets in the first-stage C subset.',
      sourceName,
      line: statement.line,
      column: statement.column
    });
    return;
  }

  const unsupportedOperator = findUnsupportedOperator(statement.text);
  if (unsupportedOperator) {
    diagnostics.push({
      severity: 'error',
      code: 'C_OPERATOR_UNSUPPORTED',
      message: `Operator ${unsupportedOperator.operator} is outside the first-stage C subset.`,
      sourceName,
      line: statement.line,
      column: statement.column + unsupportedOperator.offset
    });
    return;
  }

  const functionCall = /^([A-Za-z_]\w*)\s*\((.*)\)\s*$/.exec(statement.text);
  if (functionCall) {
    const calleeName = functionCall[1];
    const callee = functionsByName.get(calleeName);
    if (!callee) {
      diagnostics.push({
        severity: 'error',
        code: 'C_STATEMENT_UNSUPPORTED',
        message: `Unsupported C statement ${statement.text}.`,
        sourceName,
        line: statement.line,
        column: statement.column
      });
      return;
    }

    if (callee.interrupt) {
      diagnostics.push({
        severity: 'error',
        code: 'C_INTERRUPT_CALL_UNSUPPORTED',
        message: `Interrupt entry function ${calleeName} cannot be called directly; it must return with RETI.`,
        sourceName,
        line: statement.line,
        column: statement.column
      });
      return;
    }

    const rawArgs = normalizeWhitespace(functionCall[2]);
    const argTexts = rawArgs === '' ? [] : splitTopLevelCommaList(rawArgs);
    if (argTexts.length !== callee.parameters.length) {
      diagnostics.push({
        severity: 'error',
        code: 'C_CALL_ARITY',
        message: `Call to ${calleeName} expects ${callee.parameters.length} argument(s), got ${argTexts.length}.`,
        sourceName,
        line: statement.line,
        column: statement.column
      });
      return;
    }

    for (let index = 0; index < callee.parameters.length; index += 1) {
      const parameter = callee.parameters[index];
      const argText = stripOuterParentheses(argTexts[index].trim());
      const targetOperand = {
        asmName: `${calleeName}_${parameter.name}`,
        size: 1 as const
      };
      const literal = parseCIntegerLiteral(argText);
      if (literal !== null) {
        emitLiteralAssignment(
          targetOperand,
          literal,
          statement.line,
          diagnostics,
          sourceName,
          lines,
          sourceMap
        );
        continue;
      }

      const sourceOperand = resolveOperand(
        argText,
        statement.functionName,
        variableByName,
        structByName,
        scalarVariables,
        diagnostics,
        sourceName,
        statement.line,
        statement.column
      );
      if (!sourceOperand) return;
      if (sourceOperand.size !== 1) {
        diagnostics.push({
          severity: 'error',
          code: 'C_CALL_ARITY',
          message: `Call argument '${argText}' must be an 8-bit value.`,
          sourceName,
          line: statement.line,
          column: statement.column
        });
        return;
      }
      emitOperandAssignment(
        targetOperand,
        sourceOperand,
        statement.line,
        diagnostics,
        sourceName,
        lines,
        sourceMap
      );
    }

    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    CALL ${calleeName}`);
    return;
  }

  const assignment = /^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?(?:\s*\[\s*[^\]]+\s*\])?)\s*=\s*(.+)$/.exec(statement.text);
  if (!assignment) {
    if (hasPlainAssignmentOperator(statement.text)) {
      diagnostics.push({
        severity: 'error',
        code: 'C_SYNTAX_ERROR',
        message: 'Malformed assignment statement.',
        sourceName,
        line: statement.line,
        column: statement.column
      });
      return;
    }

    diagnostics.push({
      severity: 'error',
      code: 'C_STATEMENT_UNSUPPORTED',
      message: `Unsupported C statement ${statement.text}.`,
      sourceName,
      line: statement.line,
        column: statement.column
    });
    return;
  }

  const [, target, rawValue] = assignment;
  const valueColumn = statement.column + Math.max(0, statement.text.indexOf(rawValue));
  const targetOperand = resolveOperand(
    target,
    statement.functionName,
    variableByName,
    structByName,
    scalarVariables,
    diagnostics,
    sourceName,
    statement.line,
    statement.column
  );
  if (!targetOperand) return;
  if (!ensureWritableOperand(targetOperand, statement, diagnostics, sourceName)) return;

  const value = stripOuterParentheses(rawValue.trim());
  const expression = parseByteExpression(value);
  if (targetOperand.size === 1 && expression && expressionRequiresEvaluation(expression)) {
    if (emitByteExpressionToA(
      expression,
      statement,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    )) {
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${targetOperand.asmName}, A`);
    }
    return;
  }
  const binaryExpression = /^(.+?)\s*(<<|>>|[+\-&|^])\s*(.+)$/.exec(value);
  if (binaryExpression) {
    if (binaryExpression[2] === '<<' || binaryExpression[2] === '>>') {
      emitShiftAssignment(
        targetOperand,
        binaryExpression[1].trim(),
        binaryExpression[2],
        binaryExpression[3].trim(),
        statement,
        variableByName,
        structByName,
        scalarVariables,
        diagnostics,
        sourceName,
        lines,
        sourceMap
      );
      return;
    }
    emitBinaryAssignment(
      targetOperand,
      binaryExpression[1].trim(),
      binaryExpression[2],
      binaryExpression[3].trim(),
      statement,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    );
    return;
  }

  const numericValue = parseCIntegerLiteral(value);
  if (numericValue !== null) {
    emitLiteralAssignment(targetOperand, numericValue, statement.line, diagnostics, sourceName, lines, sourceMap);
    return;
  }

  const diagnosticsBeforeSourceResolve = diagnostics.length;
  const sourceOperand = resolveOperand(
    value,
    statement.functionName,
    variableByName,
    structByName,
    scalarVariables,
    diagnostics,
    sourceName,
    statement.line,
    valueColumn
  );
  if (sourceOperand) {
    emitOperandAssignment(targetOperand, sourceOperand, statement.line, diagnostics, sourceName, lines, sourceMap);
    return;
  }

  if (diagnostics.length === diagnosticsBeforeSourceResolve) {
    pushUnsupportedExpressionDiagnostic(value, diagnostics, sourceName, statement.line, valueColumn);
  }
}

function ensureWritableOperand(
  operand: ResolvedOperand,
  statement: CStatement,
  diagnostics: CDiagnostic[],
  sourceName: string
): boolean {
  if (!operand.isConst) return true;
  diagnostics.push({
    severity: 'error',
    code: 'C_CONST_ASSIGNMENT',
    message: `Cannot modify const variable ${operand.asmName}.`,
    sourceName,
    line: statement.line,
    column: statement.column
  });
  return false;
}

function emitMappedLine(
  lines: string[],
  sourceMap: CSourceMapEntry[],
  sourceName: string,
  sourceLine: number,
  asmText: string
): void {
  lines.push(asmText);
  sourceMap.push({
    sourceName,
    sourceLine,
    asmLine: lines.length,
    asmText: asmText.trim()
  });
}

function expressionRequiresEvaluation(expression: CByteExpression): boolean {
  return expression.kind === 'unary' || expression.kind === 'binary';
}

function parseByteExpression(source: string): CByteExpression | null {
  const tokens = tokenizeByteExpression(source);
  if (!tokens) return null;
  let index = 0;

  const parsePrimary = (): CByteExpression | null => {
    const token = tokens[index];
    if (!token) return null;
    if (token.kind === 'literal') {
      index += 1;
      return { kind: 'literal', text: token.text };
    }
    if (token.kind === 'identifier') {
      index += 1;
      if (token.text === 'true') return { kind: 'literal', text: '1' };
      if (token.text === 'false') return { kind: 'literal', text: '0' };
      return { kind: 'identifier', text: token.text };
    }
    if (token.kind === 'paren' && token.text === '(') {
      index += 1;
      const expression = parseExpression(0);
      if (!expression || tokens[index]?.kind !== 'paren' || tokens[index]?.text !== ')') return null;
      index += 1;
      return expression;
    }
    return null;
  };

  const parseUnary = (): CByteExpression | null => {
    const token = tokens[index];
    if (token?.kind === 'operator' && (token.text === '+' || token.text === '-' || token.text === '~' || token.text === '!')) {
      index += 1;
      const operand = parseUnary();
      if (!operand) return null;
      if (operand.kind === 'literal' && (token.text === '+' || token.text === '-')) {
        return { kind: 'literal', text: token.text === '-' ? `-${operand.text}` : operand.text };
      }
      return { kind: 'unary', operator: token.text as '+' | '-' | '~' | '!', operand };
    }
    return parsePrimary();
  };

  const precedence: Record<string, number> = {
    '||': 1,
    '&&': 2,
    '|': 3,
    '^': 4,
    '&': 5,
    '==': 6,
    '!=': 6,
    '<': 7,
    '<=': 7,
    '>': 7,
    '>=': 7,
    '<<': 8,
    '>>': 8,
    '+': 9,
    '-': 9,
    '*': 10,
    '/': 10,
    '%': 10
  };

  const parseExpression = (minimumPrecedence: number): CByteExpression | null => {
    let left = parseUnary();
    if (!left) return null;
    while (true) {
      const token = tokens[index];
      if (token?.kind !== 'operator') break;
      const operatorPrecedence = precedence[token.text];
      if (operatorPrecedence === undefined || operatorPrecedence < minimumPrecedence) break;
      index += 1;
      const right = parseExpression(operatorPrecedence + 1);
      if (!right) return null;
      left = { kind: 'binary', operator: token.text, left, right };
    }
    return left;
  };

  const result = parseExpression(0);
  return result && index === tokens.length ? result : null;
}

type ByteExpressionToken = { kind: 'literal' | 'identifier' | 'operator' | 'paren'; text: string };

function tokenizeByteExpression(source: string): ByteExpressionToken[] | null {
  const tokens: ByteExpressionToken[] = [];
  let index = 0;

  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === '(' || char === ')') {
      tokens.push({ kind: 'paren', text: char });
      index += 1;
      continue;
    }
    if (char === "'") {
      const end = findCharacterLiteralEnd(source, index);
      if (end < 0) return null;
      tokens.push({ kind: 'literal', text: source.slice(index, end + 1) });
      index = end + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(char)) {
      const identifier = readExpressionIdentifier(source, index);
      if (!identifier) return null;
      tokens.push({ kind: 'identifier', text: identifier.text });
      index = identifier.end;
      continue;
    }
    if (/\d/.test(char)) {
      const match = /^(?:0[xX][0-9A-Fa-f]+|0[bB][01]+|[01]+[bB]|\d+)[uUlL]*/.exec(source.slice(index));
      if (!match) return null;
      tokens.push({ kind: 'literal', text: match[0] });
      index += match[0].length;
      continue;
    }

    const operator = ['<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+', '-', '*', '/', '%', '&', '|', '^', '!', '~', '<', '>']
      .find((candidate) => source.startsWith(candidate, index));
    if (!operator) return null;
    tokens.push({ kind: 'operator', text: operator });
    index += operator.length;
  }

  return tokens;
}

function readExpressionIdentifier(source: string, start: number): { text: string; end: number } | null {
  const match = /^[A-Za-z_]\w*/.exec(source.slice(start));
  if (!match) return null;
  let end = start + match[0].length;
  let text = match[0];
  while (end < source.length) {
    while (/\s/.test(source[end] ?? '')) end += 1;
    if (source[end] === '.') {
      const member = /^[A-Za-z_]\w*/.exec(source.slice(end + 1));
      if (!member) return null;
      text += `.${member[0]}`;
      end += member[0].length + 1;
      continue;
    }
    if (source[end] === '[') {
      const close = findMatchingSquareBracket(source, end);
      if (close < 0) return null;
      text += source.slice(end, close + 1);
      end = close + 1;
      continue;
    }
    break;
  }
  return { text, end };
}

function findMatchingSquareBracket(source: string, opening: number): number {
  let depth = 0;
  for (let index = opening; index < source.length; index += 1) {
    if (source[index] === '[') depth += 1;
    if (source[index] === ']') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function findCharacterLiteralEnd(source: string, opening: number): number {
  for (let index = opening + 1; index < source.length; index += 1) {
    if (source[index] === '\\') {
      index += 1;
      continue;
    }
    if (source[index] === "'") return index;
  }
  return -1;
}

function emitByteExpressionToA(
  expression: CByteExpression,
  statement: CStatement,
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[],
  temporaryDepth = 0
): boolean {
  if (expression.kind === 'literal' || expression.kind === 'identifier') {
    const value = resolveExpressionValue(
      expression,
      statement,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName
    );
    if (!value) return false;
    emitExpressionValueToA(value, statement, sourceName, lines, sourceMap);
    return true;
  }

  if (expression.kind === 'unary') {
    if (!emitByteExpressionToA(
      expression.operand,
      statement,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName,
      lines,
      sourceMap,
      temporaryDepth
    )) return false;
    if (expression.operator === '+') return true;
    if (expression.operator === '~') {
      emitMappedLine(lines, sourceMap, sourceName, statement.line, '    XOR A, #0xFF');
      return true;
    }
    if (expression.operator === '-') {
      emitMappedLine(lines, sourceMap, sourceName, statement.line, '    XOR A, #0xFF');
      emitMappedLine(lines, sourceMap, sourceName, statement.line, '    ADD A, #0x01');
      return true;
    }
    const trueLabel = createExpressionLabel('not_true', statement, lines);
    const doneLabel = createExpressionLabel('not_done', statement, lines);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, '    SE #0x00');
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${trueLabel}`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, '    MOV A, #0x01');
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${doneLabel}`);
    lines.push(`${trueLabel}:`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, '    MOV A, #0x00');
    lines.push(`${doneLabel}:`);
    return true;
  }

  if (expression.operator === '&&' || expression.operator === '||') {
    return emitLogicalExpressionToA(
      expression,
      statement,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName,
      lines,
      sourceMap,
      temporaryDepth
    );
  }

  const directRight = isDirectByteExpression(expression.right)
    ? resolveExpressionValue(
      expression.right,
      statement,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName
    )
    : null;
  if (isDirectByteExpression(expression.right) && !directRight) return false;

  let right: ExpressionValue;
  if (directRight) {
    right = directRight;
  } else {
    const temporary = resolveExpressionTemporary(
      temporaryDepth,
      scalarVariables,
      diagnostics,
      sourceName,
      statement.line
    );
    if (!temporary) return false;
    if (!emitByteExpressionToA(
      expression.right,
      statement,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName,
      lines,
      sourceMap,
      temporaryDepth + 1
    )) return false;
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${temporary.asmName}, A`);
    right = { kind: 'operand', operand: temporary };
  }

  if (!emitByteExpressionToA(
    expression.left,
    statement,
    variableByName,
    structByName,
    scalarVariables,
    diagnostics,
    sourceName,
    lines,
    sourceMap,
    temporaryDepth + (directRight ? 0 : 1)
  )) return false;

  return emitBinaryOperationFromA(
    expression.operator,
    right,
    statement,
    scalarVariables,
    diagnostics,
    sourceName,
    lines,
    sourceMap
  );
}

function isDirectByteExpression(expression: CByteExpression): expression is Extract<CByteExpression, { kind: 'literal' | 'identifier' }> {
  return expression.kind === 'literal' || expression.kind === 'identifier';
}

function resolveExpressionValue(
  expression: Extract<CByteExpression, { kind: 'literal' | 'identifier' }>,
  statement: CStatement,
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string
): ExpressionValue | null {
  if (expression.kind === 'literal') {
    const value = parseCIntegerLiteral(expression.text);
    if (value === null || !isByteLiteral(value, diagnostics, sourceName, statement.line)) return null;
    return { kind: 'literal', value };
  }
  const operand = resolveByteExpressionOperand(
    expression.text,
    statement,
    variableByName,
    structByName,
    scalarVariables,
    diagnostics,
    sourceName
  );
  return operand ? { kind: 'operand', operand } : null;
}

function emitExpressionValueToA(
  value: ExpressionValue,
  statement: CStatement,
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): void {
  const source = value.kind === 'literal'
    ? `#${formatImmediate(value.value)}`
    : value.operand.asmName;
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${source}`);
}

function emitBinaryOperationFromA(
  operator: string,
  right: ExpressionValue,
  statement: CStatement,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): boolean {
  if (operator === '+' || operator === '-' || operator === '&' || operator === '|' || operator === '^') {
    if (right.kind === 'literal') {
      emitMappedLine(
        lines,
        sourceMap,
        sourceName,
        statement.line,
        `    ${immediateOpcodeForOperator(operator)} A, #${formatImmediate(right.value)}`
      );
    } else if (!emitRegisterBinaryOperationFromA(
      operator,
      right.operand,
      statement,
      scalarVariables,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    )) {
      return false;
    }
    return true;
  }
  if (operator === '<<' || operator === '>>') {
    return emitShiftAccumulator(
      operator,
      right,
      statement,
      scalarVariables,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    );
  }
  if (operator === '*' || operator === '/' || operator === '%') {
    if (operator !== '*' && right.kind === 'literal' && right.value === 0) {
      diagnostics.push({
        severity: 'error',
        code: 'C_DIVIDE_BY_ZERO',
        message: 'Division or remainder by zero is not valid.',
        sourceName,
        line: statement.line,
        column: statement.column
      });
      return false;
    }
    return emitMultiplyDivideOrModulo(
      operator,
      right,
      statement,
      scalarVariables,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    );
  }
  if (operator === '==' || operator === '!=' || operator === '<' || operator === '<=' || operator === '>' || operator === '>=') {
    return emitComparisonFromA(operator, right, statement, scalarVariables, diagnostics, sourceName, lines, sourceMap);
  }

  diagnostics.push({
    severity: 'error',
    code: 'C_OPERATOR_UNSUPPORTED',
    message: `Unsupported C operator ${operator}.`,
    sourceName,
    line: statement.line,
    column: statement.column
  });
  return false;
}

function emitRegisterBinaryOperationFromA(
  operator: '+' | '-' | '&' | '|' | '^',
  rightOperand: ResolvedOperand,
  statement: CStatement,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): boolean {
  const leftTemp = resolveInternalTemp(BINARY_LEFT_TEMP_NAME, scalarVariables, diagnostics, sourceName, statement.line);
  if (!leftTemp) return false;

  // Register arithmetic writes its result to the register operand, so keep
  // the left value in a compiler temporary and copy the result back to A.
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${leftTemp.asmName}, A`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${rightOperand.asmName}`);
  if (operator === '-') {
    emitMappedLine(lines, sourceMap, sourceName, statement.line, '    XOR A, #0xFF');
    emitMappedLine(lines, sourceMap, sourceName, statement.line, '    ADD A, #0x01');
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    ADDR A, ${leftTemp.asmName}`);
  } else {
    emitMappedLine(
      lines,
      sourceMap,
      sourceName,
      statement.line,
      `    ${registerOpcodeForOperator(operator)} A, ${leftTemp.asmName}`
    );
  }
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${leftTemp.asmName}`);
  return true;
}

function emitShiftAccumulator(
  operator: '<<' | '>>',
  right: ExpressionValue,
  statement: CStatement,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): boolean {
  if (right.kind === 'literal' && right.value === 0) {
    return true;
  }

  const valueTemp = resolveInternalTemp(SHIFT_VALUE_TEMP_NAME, scalarVariables, diagnostics, sourceName, statement.line);
  if (!valueTemp) return false;
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${valueTemp.asmName}, A`);

  // On HK64S8x, RLR writes a logical left-shift result back to the register.
  // ADDR writes its result to the register too, but leaves A unchanged, so it
  // cannot implement a C expression whose result must be returned in A.
  if (right.kind === 'literal' && right.value >= 0 && right.value < 8) {
    if (operator === '<<') {
      for (let index = 0; index < right.value; index += 1) {
        emitMappedLine(lines, sourceMap, sourceName, statement.line, `    RLR ${valueTemp.asmName}`);
      }
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${valueTemp.asmName}`);
      return true;
    }

    for (let index = 0; index < right.value; index += 1) {
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    RRR ${valueTemp.asmName}`);
    }
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${valueTemp.asmName}`);
    return true;
  }

  const countTemp = resolveInternalTemp(SHIFT_COUNT_TEMP_NAME, scalarVariables, diagnostics, sourceName, statement.line);
  if (!countTemp) return false;
  emitExpressionValueToA(right, statement, sourceName, lines, sourceMap);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${countTemp.asmName}, A`);
  const loopLabel = createExpressionLabel('shift_loop', statement, lines);
  const doneLabel = createExpressionLabel('shift_done', statement, lines);
  lines.push(`${loopLabel}:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    SZ ${countTemp.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${loopLabel}_body`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${doneLabel}`);
  lines.push(`${loopLabel}_body:`);
  if (operator === '<<') {
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    RLR ${valueTemp.asmName}`);
  } else {
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    RRR ${valueTemp.asmName}`);
  }
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    DECSZR ${countTemp.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${loopLabel}_body`);
  lines.push(`${doneLabel}:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${valueTemp.asmName}`);
  return true;
}

function emitMultiplyDivideOrModulo(
  operator: '*' | '/' | '%',
  right: ExpressionValue,
  statement: CStatement,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): boolean {
  const leftTemp = resolveInternalTemp(ARITH_LEFT_TEMP_NAME, scalarVariables, diagnostics, sourceName, statement.line);
  const rightTemp = resolveInternalTemp(ARITH_RIGHT_TEMP_NAME, scalarVariables, diagnostics, sourceName, statement.line);
  const resultTemp = resolveInternalTemp(ARITH_RESULT_TEMP_NAME, scalarVariables, diagnostics, sourceName, statement.line);
  if (!leftTemp || !rightTemp || !resultTemp) return false;

  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${leftTemp.asmName}, A`);
  emitExpressionValueToA(right, statement, sourceName, lines, sourceMap);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${rightTemp.asmName}, A`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, '    MOV A, #0x00');
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${resultTemp.asmName}, A`);

  if (operator === '*') {
    const loopLabel = createExpressionLabel('mul_loop', statement, lines);
    const doneLabel = createExpressionLabel('mul_done', statement, lines);
    lines.push(`${loopLabel}:`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    SZ ${rightTemp.asmName}`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${loopLabel}_body`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${doneLabel}`);
    lines.push(`${loopLabel}_body:`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${leftTemp.asmName}`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    ADDR A, ${resultTemp.asmName}`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${rightTemp.asmName}`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, '    SUB A, #0x01');
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${rightTemp.asmName}, A`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${loopLabel}`);
    lines.push(`${doneLabel}:`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${resultTemp.asmName}`);
    return true;
  }

  const loopLabel = createExpressionLabel('div_loop', statement, lines);
  const doneLabel = createExpressionLabel('div_done', statement, lines);
  const readyLabel = createExpressionLabel('div_ready', statement, lines);
  lines.push(`${readyLabel}:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    SZ ${rightTemp.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${loopLabel}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${doneLabel}`);
  lines.push(`${loopLabel}:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${rightTemp.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${REL_COUNT_TEMP_NAME}, A`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${leftTemp.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    SUBR A, ${REL_COUNT_TEMP_NAME}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, '    BTSZ STATUS, 0');
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${loopLabel}_subtract`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${doneLabel}`);
  lines.push(`${loopLabel}_subtract:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${REL_COUNT_TEMP_NAME}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${leftTemp.asmName}, A`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${resultTemp.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, '    ADD A, #0x01');
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${resultTemp.asmName}, A`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${loopLabel}`);
  lines.push(`${doneLabel}:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${operator === '/' ? resultTemp.asmName : leftTemp.asmName}`);
  return true;
}

function emitComparisonFromA(
  operator: '==' | '!=' | '<' | '<=' | '>' | '>=',
  right: ExpressionValue,
  statement: CStatement,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): boolean {
  const trueLabel = createExpressionLabel('compare_true', statement, lines);
  const falseLabel = createExpressionLabel('compare_false', statement, lines);
  const doneLabel = createExpressionLabel('compare_done', statement, lines);
  const operand = right.kind === 'literal' ? `#${formatImmediate(right.value)}` : right.operand.asmName;

  if (operator === '==' || operator === '!=') {
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    SE ${operand}`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${operator === '==' ? falseLabel : trueLabel}`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${operator === '==' ? trueLabel : falseLabel}`);
  } else {
    if (right.kind === 'operand') {
      const leftTemp = resolveInternalTemp(BINARY_LEFT_TEMP_NAME, scalarVariables, diagnostics, sourceName, statement.line);
      const rightTemp = resolveInternalTemp(REL_COUNT_TEMP_NAME, scalarVariables, diagnostics, sourceName, statement.line);
      if (!leftTemp || !rightTemp) return false;
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${leftTemp.asmName}, A`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${right.operand.asmName}`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${rightTemp.asmName}, A`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${leftTemp.asmName}`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    SUBR A, ${rightTemp.asmName}`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${rightTemp.asmName}`);
    } else {
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    SUB A, ${operand}`);
    }
    if (operator === '<') {
      emitMappedLine(lines, sourceMap, sourceName, statement.line, '    BTSZ STATUS, 0');
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${falseLabel}`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${trueLabel}`);
    } else if (operator === '>=') {
      emitMappedLine(lines, sourceMap, sourceName, statement.line, '    BTSZ STATUS, 0');
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${trueLabel}`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${falseLabel}`);
    } else if (operator === '<=') {
      const carryLabel = createExpressionLabel('compare_le_carry', statement, lines);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, '    SE #0x00');
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${carryLabel}`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${trueLabel}`);
      lines.push(`${carryLabel}:`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, '    BTSZ STATUS, 0');
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${falseLabel}`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${trueLabel}`);
    } else {
      const carryLabel = createExpressionLabel('compare_gt_carry', statement, lines);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, '    SE #0x00');
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${carryLabel}`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${falseLabel}`);
      lines.push(`${carryLabel}:`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, '    BTSZ STATUS, 0');
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${trueLabel}`);
      emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${falseLabel}`);
    }
  }

  lines.push(`${trueLabel}:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, '    MOV A, #0x01');
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${doneLabel}`);
  lines.push(`${falseLabel}:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, '    MOV A, #0x00');
  lines.push(`${doneLabel}:`);
  return true;
}

function emitLogicalExpressionToA(
  expression: Extract<CByteExpression, { kind: 'binary' }>,
  statement: CStatement,
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[],
  temporaryDepth: number
): boolean {
  const trueLabel = createExpressionLabel('logic_true', statement, lines);
  const falseLabel = createExpressionLabel('logic_false', statement, lines);
  const rightLabel = createExpressionLabel('logic_right', statement, lines);
  const doneLabel = createExpressionLabel('logic_done', statement, lines);
  if (!emitByteExpressionToA(expression.left, statement, variableByName, structByName, scalarVariables, diagnostics, sourceName, lines, sourceMap, temporaryDepth)) return false;

  emitMappedLine(lines, sourceMap, sourceName, statement.line, '    SE #0x00');
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${expression.operator === '&&' ? rightLabel : trueLabel}`);
  if (expression.operator === '&&') {
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${falseLabel}`);
  } else {
    lines.push(`${rightLabel}:`);
  }
  if (expression.operator === '&&') lines.push(`${rightLabel}:`);
  if (!emitByteExpressionToA(expression.right, statement, variableByName, structByName, scalarVariables, diagnostics, sourceName, lines, sourceMap, temporaryDepth)) return false;
  emitMappedLine(lines, sourceMap, sourceName, statement.line, '    SE #0x00');
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${trueLabel}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${falseLabel}`);
  lines.push(`${trueLabel}:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, '    MOV A, #0x01');
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${doneLabel}`);
  lines.push(`${falseLabel}:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, '    MOV A, #0x00');
  lines.push(`${doneLabel}:`);
  return true;
}

function resolveExpressionTemporary(
  depth: number,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  line: number
): ResolvedOperand | null {
  const name = EXPRESSION_TEMP_NAMES[depth];
  if (!name) {
    diagnostics.push({
      severity: 'error',
      code: 'C_EXPRESSION_TOO_COMPLEX',
      message: 'Expression nesting exceeds the supported 8-bit temporary storage.',
      sourceName,
      line
    });
    return null;
  }
  return resolveInternalTemp(name, scalarVariables, diagnostics, sourceName, line);
}

function createExpressionLabel(kind: string, statement: CStatement, lines: string[]): string {
  return `__c_expr_${kind}_${statement.line}_${lines.length}`.replace(/\W/g, '_');
}

function emitBinaryAssignment(
  targetOperand: ResolvedOperand,
  leftExpression: string,
  operator: string,
  rightExpression: string,
  statement: CStatement,
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): void {
  if (targetOperand.size !== 1) {
    diagnostics.push({
      severity: 'error',
      code: 'C_OPERATOR_UNSUPPORTED',
      message: `Operator ${operator} is outside the first-stage C subset for 16-bit targets.`,
      sourceName,
      line: statement.line,
        column: statement.column
    });
    return;
  }

  const leftLiteral = parseCIntegerLiteral(leftExpression);
  const diagnosticsBeforeLeftResolve = diagnostics.length;
  const leftOperand = leftLiteral === null
    ? resolveOperand(leftExpression, statement.functionName, variableByName, structByName, scalarVariables, diagnostics, sourceName, statement.line, statement.column)
    : null;
  if (leftLiteral === null && !leftOperand) {
    if (diagnostics.length === diagnosticsBeforeLeftResolve) {
      pushUnsupportedExpressionDiagnostic(leftExpression, diagnostics, sourceName, statement.line);
    }
    return;
  }

  const rightLiteral = parseCIntegerLiteral(rightExpression);
  const diagnosticsBeforeRightResolve = diagnostics.length;
  const rightOperand = rightLiteral === null
    ? resolveOperand(rightExpression, statement.functionName, variableByName, structByName, scalarVariables, diagnostics, sourceName, statement.line, statement.column)
    : null;
  if (rightLiteral === null && !rightOperand) {
    if (diagnostics.length === diagnosticsBeforeRightResolve) {
      pushUnsupportedExpressionDiagnostic(rightExpression, diagnostics, sourceName, statement.line);
    }
    return;
  }

  if (leftLiteral !== null) {
    if (!isByteLiteral(leftLiteral, diagnostics, sourceName, statement.line)) return;
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, #${formatImmediate(leftLiteral)}`);
  } else if (leftOperand) {
    if (leftOperand.size !== 1) {
      diagnostics.push({
        severity: 'error',
        code: 'C_OPERATOR_UNSUPPORTED',
        message: `Operator ${operator} is outside the first-stage C subset for 16-bit sources.`,
        sourceName,
        line: statement.line,
        column: statement.column
      });
      return;
    }
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${leftOperand.asmName}`);
  }

  if (rightLiteral !== null) {
    if (!isByteLiteral(rightLiteral, diagnostics, sourceName, statement.line)) return;
    emitMappedLine(
      lines,
      sourceMap,
      sourceName,
      statement.line,
      `    ${immediateOpcodeForOperator(operator)} A, #${formatImmediate(rightLiteral)}`
    );
  } else if (rightOperand) {
    if (rightOperand.size !== 1) {
      diagnostics.push({
        severity: 'error',
        code: 'C_OPERATOR_UNSUPPORTED',
        message: `Operator ${operator} is outside the first-stage C subset for 16-bit sources.`,
        sourceName,
        line: statement.line,
        column: statement.column
      });
      return;
    }
    if (!emitRegisterBinaryOperationFromA(
      operator as '+' | '-' | '&' | '|' | '^',
      rightOperand,
      statement,
      scalarVariables,
      diagnostics,
      sourceName,
      lines,
      sourceMap
    )) return;
  }

  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${targetOperand.asmName}, A`);
}

function emitShiftAssignment(
  targetOperand: ResolvedOperand,
  leftExpression: string,
  operator: '<<' | '>>',
  rightExpression: string,
  statement: CStatement,
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): void {
  if (targetOperand.size !== 1) {
    diagnostics.push({
      severity: 'error',
      code: 'C_OPERATOR_UNSUPPORTED',
      message: `Operator ${operator} is outside the first-stage C subset for 16-bit targets.`,
      sourceName,
      line: statement.line,
      column: statement.column
    });
    return;
  }

  const valueTemp = resolveInternalTemp(SHIFT_VALUE_TEMP_NAME, scalarVariables, diagnostics, sourceName, statement.line);
  const countTemp = resolveInternalTemp(SHIFT_COUNT_TEMP_NAME, scalarVariables, diagnostics, sourceName, statement.line);
  if (!valueTemp || !countTemp) return;

  const countLiteral = parseCIntegerLiteral(rightExpression);
  const countOperand = countLiteral === null
    ? resolveByteExpressionOperand(
      rightExpression,
      statement,
      variableByName,
      structByName,
      scalarVariables,
      diagnostics,
      sourceName
    )
    : null;
  if (countLiteral === null && !countOperand) return;
  if (countLiteral !== null && !isByteLiteral(countLiteral, diagnostics, sourceName, statement.line)) return;

  if (!emitLoadByteExpressionToA(
    leftExpression,
    statement,
    variableByName,
    structByName,
    scalarVariables,
    diagnostics,
    sourceName,
    lines,
    sourceMap
  )) {
    return;
  }
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${valueTemp.asmName}, A`);

  if (countLiteral !== null) {
    for (let index = 0; index < Math.min(countLiteral, 8); index += 1) {
      if (operator === '<<') {
        emitMappedLine(lines, sourceMap, sourceName, statement.line, `    RLR ${valueTemp.asmName}`);
      } else {
        emitMappedLine(lines, sourceMap, sourceName, statement.line, `    RRR ${valueTemp.asmName}`);
      }
    }
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${valueTemp.asmName}`);
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${targetOperand.asmName}, A`);
    return;
  }

  if (!countOperand) return;
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${countOperand.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${countTemp.asmName}, A`);
  const loopLabel = createShiftLabel('loop', statement, lines);
  const endLabel = createShiftLabel('done', statement, lines);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    SZ ${countTemp.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${loopLabel}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${endLabel}`);
  lines.push(`${loopLabel}:`);
  if (operator === '<<') {
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    RLR ${valueTemp.asmName}`);
  } else {
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    RRR ${valueTemp.asmName}`);
  }
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    DECSZR ${countTemp.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    JMP ${loopLabel}`);
  lines.push(`${endLabel}:`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${valueTemp.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV ${targetOperand.asmName}, A`);
}

function emitLoadByteExpressionToA(
  expression: string,
  statement: CStatement,
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): boolean {
  const literal = parseCIntegerLiteral(expression);
  if (literal !== null) {
    if (!isByteLiteral(literal, diagnostics, sourceName, statement.line)) return false;
    emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, #${formatImmediate(literal)}`);
    return true;
  }

  const operand = resolveByteExpressionOperand(
    expression,
    statement,
    variableByName,
    structByName,
    scalarVariables,
    diagnostics,
    sourceName
  );
  if (!operand) return false;
  emitMappedLine(lines, sourceMap, sourceName, statement.line, `    MOV A, ${operand.asmName}`);
  return true;
}

function resolveByteExpressionOperand(
  expression: string,
  statement: CStatement,
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string
): ResolvedOperand | null {
  const diagnosticsBeforeResolve = diagnostics.length;
  const operand = resolveOperand(
    expression,
    statement.functionName,
    variableByName,
    structByName,
    scalarVariables,
    diagnostics,
    sourceName,
    statement.line,
    statement.column
  );
  if (!operand) {
    if (diagnostics.length === diagnosticsBeforeResolve) {
      pushUnsupportedExpressionDiagnostic(expression, diagnostics, sourceName, statement.line, statement.column);
    }
    return null;
  }

  if (operand.size !== 1) {
    diagnostics.push({
      severity: 'error',
      code: 'C_OPERATOR_UNSUPPORTED',
      message: 'Shift expressions are only supported for 8-bit operands in the first-stage C subset.',
      sourceName,
      line: statement.line,
      column: statement.column
    });
    return null;
  }

  return operand;
}

function resolveInternalTemp(
  name: string,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  line: number
): ResolvedOperand | null {
  const variable = scalarVariables.find((candidate) => candidate.scope === 'internal' && candidate.name === name);
  if (!variable) {
    diagnostics.push({
      severity: 'error',
      code: 'C_INTERNAL_TEMP_MISSING',
      message: `Internal compiler temporary ${name} was not allocated.`,
      sourceName,
      line
    });
    return null;
  }
  return { asmName: variable.asmName, size: 1 };
}

function createShiftLabel(kind: 'loop' | 'done', statement: CStatement, lines: string[]): string {
  return `__c_shift_${kind}_${statement.line}_${lines.length}`.replace(/\W/g, '_');
}

function emitLiteralAssignment(
  targetOperand: ResolvedOperand,
  numericValue: number,
  sourceLine: number,
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): void {
  if (!isLiteralInRange(numericValue, targetOperand.size, diagnostics, sourceName, sourceLine)) return;

  if (targetOperand.size === 1) {
    const byte = numericValue & 0xff;
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV A, #${formatImmediate(byte)}`);
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV ${targetOperand.asmName}, A`);
    return;
  }

  const word = numericValue & 0xffff;
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV A, #${formatImmediate(word & 0xff)}`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV ${targetOperand.asmName}, A`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV A, #${formatImmediate((word >> 8) & 0xff)}`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV ${targetOperand.highAsmName}, A`);
}

function emitOperandAssignment(
  targetOperand: ResolvedOperand,
  sourceOperand: ResolvedOperand,
  sourceLine: number,
  diagnostics: CDiagnostic[],
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): void {
  if (targetOperand.size !== sourceOperand.size) {
    const sourceBits = sourceOperand.size * 8;
    const targetBits = targetOperand.size * 8;
    diagnostics.push({
      severity: 'error',
      code: 'C_ASSIGNMENT_WIDTH_MISMATCH',
      message: `Cannot assign ${formatWidthWithArticle(sourceBits)} value to ${formatWidthWithArticle(targetBits)} target in the first-stage C subset.`,
      sourceName,
      line: sourceLine
    });
    return;
  }

  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV A, ${sourceOperand.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV ${targetOperand.asmName}, A`);
  if (targetOperand.size === 2 && sourceOperand.size === 2) {
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV A, ${sourceOperand.highAsmName}`);
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV ${targetOperand.highAsmName}, A`);
  }
}

function resolveOperand(
  expression: string,
  functionName: string | undefined,
  variableByName: Map<string, StructVariable>,
  structByName: Map<string, CStructType>,
  scalarVariables: ScalarVariable[],
  diagnostics: CDiagnostic[],
  sourceName: string,
  line: number,
  column?: number
): ResolvedOperand | null {
  const location = { line, ...(column !== undefined ? { column } : {}) };
  if (REGISTER_NAMES.has(expression)) {
    return { asmName: expression, size: 1 };
  }

  const arrayAccess = /^([A-Za-z_]\w*)\s*\[\s*(.+?)\s*\]$/.exec(expression);
  if (arrayAccess) {
    const [, arrayName, indexText] = arrayAccess;
    const arrayVariable = resolveScalarVariable(arrayName, functionName, scalarVariables);
    if (!arrayVariable?.arrayLength) {
      diagnostics.push({
        severity: 'error',
        code: 'C_IDENTIFIER_UNKNOWN',
        message: `Unknown array ${arrayName}.`,
        sourceName,
        ...location
      });
      return null;
    }
    const index = parseCIntegerLiteral(indexText.trim());
    if (index === null) {
      diagnostics.push({
        severity: 'error',
        code: 'C_ARRAY_UNSUPPORTED',
        message: 'Array indexes must be constant integers in the first-stage C subset.',
        sourceName,
        ...location
      });
      return null;
    }
    if (index < 0 || index >= arrayVariable.arrayLength) {
      diagnostics.push({
        severity: 'error',
        code: 'C_ARRAY_UNSUPPORTED',
        message: `Array index ${index} is out of range for ${arrayName}[${arrayVariable.arrayLength}].`,
        sourceName,
        ...location
      });
      return null;
    }
    return {
      asmName: `${arrayVariable.asmName}_${index}`,
      size: arrayVariable.elementSize,
      highAsmName: arrayVariable.elementSize === 2 ? `${arrayVariable.asmName}_${index}_H` : undefined,
      isConst: arrayVariable.isConst
    };
  }

  const scalarVariable = resolveScalarVariable(expression, functionName, scalarVariables);
  if (scalarVariable) {
    if (scalarVariable.arrayLength) {
      diagnostics.push({
        severity: 'error',
        code: 'C_ARRAY_UNSUPPORTED',
        message: `Array ${expression} requires an index expression.`,
        sourceName,
        ...location
      });
      return null;
    }
    return {
      asmName: scalarVariable.asmName,
      size: scalarVariable.elementSize,
      highAsmName: scalarVariable.elementSize === 2 ? `${scalarVariable.asmName}_H` : undefined,
      isConst: scalarVariable.isConst
    };
  }

  const memberAccess = /^([A-Za-z_]\w*)\.([A-Za-z_]\w*)$/.exec(expression);
  if (!memberAccess) {
    if (/^[A-Za-z_]\w*$/.test(expression)) {
      diagnostics.push({
        severity: 'error',
        code: 'C_IDENTIFIER_UNKNOWN',
        message: `Unknown identifier ${expression}.`,
        sourceName,
        ...location
      });
    }
    return null;
  }

  const [, variableName, memberName] = memberAccess;
  const variable = variableByName.get(variableName);
  if (!variable) {
    diagnostics.push({
      severity: 'error',
      code: 'C_STRUCT_VARIABLE_UNKNOWN',
      message: `Unknown struct variable ${variableName}.`,
      sourceName,
      ...location
    });
    return null;
  }

  const structType = structByName.get(variable.typeName);
  const member = structType?.members.find((candidate) => candidate.name === memberName);
  if (!structType || !member) {
    diagnostics.push({
      severity: 'error',
      code: 'C_STRUCT_MEMBER_UNKNOWN',
      message: `Struct ${variable.typeName} has no member ${memberName}.`,
      sourceName,
      ...location
    });
    return null;
  }

  const asmName = `${variable.name}_${member.name}`;
  return {
    asmName,
    size: member.size,
    highAsmName: member.size === 2 ? `${asmName}_H` : undefined
  };
}

function resolveScalarVariable(
  name: string,
  functionName: string | undefined,
  scalarVariables: ScalarVariable[]
): ScalarVariable | null {
  return scalarVariables.find((variable) =>
    variable.scope === 'local' && variable.functionName === functionName && variable.name === name
  ) ?? scalarVariables.find((variable) => variable.scope === 'global' && variable.name === name) ?? null;
}

function createConditionIdentResolver(
  functionName: string | undefined,
  scalarVariables: ScalarVariable[]
): ConditionIdentResolver {
  return (name) => {
    if (REGISTER_NAMES.has(name)) return { asmName: name, size: 1 };
    const variable = resolveScalarVariable(name, functionName, scalarVariables);
    if (variable) return { asmName: variable.asmName, size: variable.elementSize };
    return { asmName: name, unknown: true };
  };
}

function findUnsupportedOperator(statement: string): { operator: string; offset: number } | null {
  void statement;
  // Expressions are parsed and compiled below. Keep this hook so malformed
  // statements still have a single location to report in future extensions.
  return null;
}

function parseCIntegerLiteral(value: string): number | null {
  const trimmed = stripOuterParentheses(value.trim());
  const negative = trimmed.startsWith('-');
  const unsignedText = (negative ? trimmed.slice(1).trim() : trimmed).replace(/[uUlL]+$/, '');
  let parsed: number | null = null;
  const character = parseCharacterLiteral(unsignedText);
  if (character !== null) {
    parsed = character;
  } else if (/^0x[0-9a-f]+$/i.test(unsignedText)) {
    parsed = Number.parseInt(unsignedText.slice(2), 16);
  } else if (/^0b[01]+$/i.test(unsignedText)) {
    parsed = Number.parseInt(unsignedText.slice(2), 2);
  } else if (/^[01]+b$/i.test(unsignedText)) {
    parsed = Number.parseInt(unsignedText.slice(0, -1), 2);
  } else if (/^\d+$/.test(unsignedText)) {
    parsed = Number.parseInt(unsignedText, 10);
  }
  if (parsed === null) return null;
  return negative ? -parsed : parsed;
}

function parseCharacterLiteral(value: string): number | null {
  const match = /^'((?:\\.|[^\\'])*)'$/.exec(value);
  if (!match) return null;
  const text = match[1];
  if (text.length === 1) return text.charCodeAt(0);
  if (!text.startsWith('\\') || text.length !== 2) return null;
  return {
    '0': 0,
    n: 10,
    r: 13,
    t: 9,
    '\\': 92,
    "'": 39,
    '"': 34
  }[text[1]] ?? null;
}

function stripOuterParentheses(value: string): string {
  let text = value.trim();
  while (text.startsWith('(') && text.endsWith(')')) {
    let depth = 0;
    let wrapsAll = true;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (char === '(') depth += 1;
      else if (char === ')') {
        depth -= 1;
        if (depth === 0 && index !== text.length - 1) {
          wrapsAll = false;
          break;
        }
      }
    }
    if (!wrapsAll || depth !== 0) break;
    text = text.slice(1, -1).trim();
  }
  return text;
}

function stripTypeQualifiers(typeName: string): string {
  return normalizeWhitespace(typeName.replace(TYPE_QUALIFIER_PATTERN, ' '));
}

function emitWordIncrementOrDecrement(
  targetOperand: ResolvedOperand,
  isIncrement: boolean,
  sourceLine: number,
  sourceName: string,
  lines: string[],
  sourceMap: CSourceMapEntry[]
): void {
  const high = targetOperand.highAsmName!;
  const labelSuffix = `${sourceLine}_${lines.length}`;
  if (isIncrement) {
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV A, ${targetOperand.asmName}`);
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, '    ADD A, #0x01');
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV ${targetOperand.asmName}, A`);
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    SZ ${targetOperand.asmName}`);
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    JMP __c_inc16_done_${labelSuffix}`);
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV A, ${high}`);
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, '    ADD A, #0x01');
    emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV ${high}, A`);
    lines.push(`__c_inc16_done_${labelSuffix}:`);
    return;
  }

  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV A, ${targetOperand.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    SZ ${targetOperand.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    JMP __c_dec16_low_${labelSuffix}`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV A, ${high}`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, '    SUB A, #0x01');
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV ${high}, A`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, '    MOV A, #0xFF');
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV ${targetOperand.asmName}, A`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    JMP __c_dec16_done_${labelSuffix}`);
  lines.push(`__c_dec16_low_${labelSuffix}:`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV A, ${targetOperand.asmName}`);
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, '    SUB A, #0x01');
  emitMappedLine(lines, sourceMap, sourceName, sourceLine, `    MOV ${targetOperand.asmName}, A`);
  lines.push(`__c_dec16_done_${labelSuffix}:`);
}

function pushUnsupportedExpressionDiagnostic(
  expression: string,
  diagnostics: CDiagnostic[],
  sourceName: string,
  line: number,
  column?: number
): void {
  const unsupportedOperator = findUnsupportedExpressionOperator(expression);
  diagnostics.push({
    severity: 'error',
    code: 'C_EXPRESSION_UNSUPPORTED',
    message: unsupportedOperator
      ? `Operator ${unsupportedOperator.operator} is outside the first-stage C expression subset.`
      : `Expression ${expression} is outside the first-stage C subset.`,
    sourceName,
    line,
    ...(column !== undefined
      ? { column: column + (unsupportedOperator?.offset ?? 0) }
      : {})
  });
}

function findUnsupportedExpressionOperator(expression: string): { operator: string; offset: number } | null {
  const trimmed = stripOuterParentheses(expression);
  if (parseCIntegerLiteral(trimmed) !== null) return null;
  const unary = /^([+\-~!])/.exec(trimmed);
  if (unary) return { operator: unary[1], offset: unary.index };
  return findUnsupportedBinaryExpressionOperator(trimmed);
}

function findUnsupportedBinaryExpressionOperator(expression: string): { operator: string; offset: number } | null {
  const multiChar = /(\*|\/|%|&&|\|\||==|!=|<=|>=)/.exec(expression);
  if (multiChar) return { operator: multiChar[1], offset: multiChar.index };

  for (let index = 0; index < expression.length; index += 1) {
    const char = expression[index];
    const previous = expression[index - 1];
    const next = expression[index + 1];
    if (char === '<' && previous !== '<' && next !== '<' && next !== '=') {
      return { operator: '<', offset: index };
    }
    if (char === '>' && previous !== '>' && next !== '>' && next !== '=') {
      return { operator: '>', offset: index };
    }
  }

  return null;
}

function immediateOpcodeForOperator(operator: string): string {
  return {
    '+': 'ADD',
    '-': 'SUB',
    '&': 'AND',
    '|': 'OR',
    '^': 'XOR'
  }[operator] ?? 'ADD';
}

function registerOpcodeForOperator(operator: string): string {
  return {
    '+': 'ADDR',
    '-': 'SUBR',
    '&': 'ANDR',
    '|': 'ORR',
    '^': 'XORR'
  }[operator] ?? 'ADDR';
}

function isByteLiteral(
  value: number,
  diagnostics: CDiagnostic[],
  sourceName: string,
  line: number
): boolean {
  return isLiteralInRange(value, 1, diagnostics, sourceName, line);
}

function isLiteralInRange(
  value: number,
  size: number,
  diagnostics: CDiagnostic[],
  sourceName: string,
  line: number
): boolean {
  const min = size === 2 ? -0x8000 : -0x80;
  const max = size === 2 ? 0xffff : 0xff;
  if (value >= min && value <= max) return true;
  diagnostics.push({
    severity: 'error',
    code: 'C_LITERAL_RANGE',
    message: `Integer literal ${value} is outside ${size === 2 ? '16-bit' : '8-bit'} range.`,
    sourceName,
    line
  });
  return false;
}

function nextAddressAfterStructs(variables: StructVariable[], baseAddress = RAM_BASE_ADDRESS): number {
  return variables.reduce((next, variable) => Math.max(next, variable.address + variable.size), baseAddress);
}

function isDataAddressRangeSupported(address: number, size: number): boolean {
  return address >= RAM_BASE_ADDRESS && address + size - 1 <= MAX_DATA_ADDRESS;
}

function scalarTypePattern(typeAliases: Map<string, string>): string {
  return [...BUILTIN_SCALAR_TYPES, ...typeAliases.keys()]
    .sort((left, right) => right.length - left.length)
    .map(escapeRegExp)
    .join('|');
}

function normalizeScalarType(typeName: string, typeAliases: Map<string, string>): string | null {
  const normalized = stripTypeQualifiers(typeName);
  if (isScalarTypeName(normalized)) return normalized;
  return typeAliases.get(normalized) ?? null;
}

function sourceUsesIdentRelationalCompare(source: string): boolean {
  return /[A-Za-z_]\w*\s*(?:<=|>=|<|>)\s*[A-Za-z_]\w*/.test(source);
}

function sourceUsesRegisterBinaryOperator(source: string): boolean {
  return /(?:\+=|-=|&=|\|=|\^=|[A-Za-z0-9_\)\]]\s*[+\-&|^]\s*[A-Za-z_(\[])/.test(source);
}

function sourceUsesShiftOperator(source: string): boolean {
  return /(?:<<=|>>=|<<|>>)/.test(source);
}

function sourceUsesExtendedByteExpressions(source: string): boolean {
  return /(?:\*|\/|%|&&|\|\||~|!)/.test(source);
}

function sourceUsesMultiplyDivideOrModulo(source: string): boolean {
  return /(?:\*|\/|%)/.test(source);
}

function isScalarTypeName(typeName: string): boolean {
  return (BUILTIN_SCALAR_TYPES as readonly string[]).includes(typeName);
}

function maskRanges(source: string, ranges: Array<[number, number]>): string {
  if (ranges.length === 0) return source;
  const chars = Array.from(source);
  for (const [start, end] of ranges) {
    for (let index = start; index < end; index += 1) {
      if (chars[index] !== '\r' && chars[index] !== '\n') {
        chars[index] = ' ';
      }
    }
  }
  return chars.join('');
}

function findMatchingBrace(source: string, openingBraceOffset: number): number {
  let depth = 0;
  for (let index = openingBraceOffset; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripStructDefinitions(source: string): string {
  return source.replace(/struct\s+[A-Za-z_]\w*\s*\{[\s\S]*?\}\s*;/g, '');
}

function maskStructDefinitions(source: string): string {
  return source.replace(
    /struct\s+[A-Za-z_]\w*\s*\{[\s\S]*?\}\s*;/g,
    (definition) => definition.replace(/[^\r\n]/g, ' ')
  );
}

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function hasPlainAssignmentOperator(statement: string): boolean {
  return /(^|[^!<>=+\-*/%&|^])=($|[^=])/.test(statement);
}

function looksLikeStatementThatNeedsSemicolon(statement: string): boolean {
  return hasPlainAssignmentOperator(statement) || /^return(?:\s|$)/.test(statement);
}

function stripLineComment(line: string): string {
  return line.replace(/\/\*.*?\*\//g, '').replace(/\/\/.*$/, '');
}

function sizeOfCType(cType: string): number {
  return cType.includes('int') ? 2 : 1;
}

function formatWidthWithArticle(bits: number): string {
  return `${bits === 8 ? 'an' : 'a'} ${bits}-bit`;
}

function formatAddress(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;
}

function formatImmediate(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(2, '0')}`;
}

function lineAtOffset(source: string, offset: number): number {
  return source.slice(0, offset).split(/\r\n|\r|\n/).length;
}
