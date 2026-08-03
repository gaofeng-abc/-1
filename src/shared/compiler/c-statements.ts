/**
 * Structured C statement parsing and control-flow emission for the HK C subset.
 * Generates SZ/SE + JMP sequences consumed by the HK64S8x assembler.
 */

export interface CStmtDiagnostic {
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  sourceName: string;
  line: number;
  column?: number;
}

export type ParsedCStmt =
  | { kind: 'simple'; text: string; line: number; column: number; functionName?: string }
  | { kind: 'return'; text: string; line: number; column: number; functionName?: string }
  | { kind: 'break'; line: number; column: number }
  | { kind: 'continue'; line: number; column: number }
  | {
      kind: 'if';
      condition: string;
      thenBody: ParsedCStmt[];
      elseBody?: ParsedCStmt[];
      line: number;
      column: number;
      conditionColumn: number;
      functionName?: string;
    }
  | {
      kind: 'while';
      condition: string;
      body: ParsedCStmt[];
      line: number;
      column: number;
      conditionColumn: number;
      functionName?: string;
    }
  | {
      kind: 'doWhile';
      condition: string;
      body: ParsedCStmt[];
      line: number;
      column: number;
      conditionLine: number;
      conditionColumn: number;
      functionName?: string;
    }
  | {
      kind: 'for';
      init: string;
      condition: string;
      step: string;
      body: ParsedCStmt[];
      line: number;
      column: number;
      conditionColumn: number;
      functionName?: string;
    }
  | {
      kind: 'switch';
      expression: string;
      cases: ParsedCSwitchCase[];
      line: number;
      column: number;
      functionName?: string;
    };

export interface ParsedCSwitchCase {
  value: number | null;
  body: ParsedCStmt[];
  line: number;
  column: number;
}

export interface EmitLineSink {
  pushMapped(sourceName: string, line: number, asmText: string): void;
  pushRaw(asmText: string): void;
}

export function parseCStatements(
  fragment: string,
  originalSource: string,
  baseOffset: number,
  functionName: string | undefined,
  diagnostics: CStmtDiagnostic[],
  sourceName: string
): ParsedCStmt[] {
  const stmts: ParsedCStmt[] = [];
  let index = 0;

  while (index < fragment.length) {
    index = skipTrivia(fragment, index);
    if (index >= fragment.length) break;
    if (fragment[index] === '}') break;

    const line = lineAtOffset(originalSource, baseOffset + index);
    const column = columnAtOffset(originalSource, baseOffset + index);

    if (startsWithKeyword(fragment, index, 'if')) {
      const parsed = parseIfStatement(
        fragment,
        index,
        originalSource,
        baseOffset,
        functionName,
        diagnostics,
        sourceName
      );
      stmts.push(parsed.stmt);
      index = parsed.nextIndex;
      continue;
    }

    if (startsWithKeyword(fragment, index, 'while')) {
      const parsed = parseWhileStatement(
        fragment,
        index,
        originalSource,
        baseOffset,
        functionName,
        diagnostics,
        sourceName
      );
      stmts.push(parsed.stmt);
      index = parsed.nextIndex;
      continue;
    }

    if (startsWithKeyword(fragment, index, 'for')) {
      const parsed = parseForStatement(
        fragment,
        index,
        originalSource,
        baseOffset,
        functionName,
        diagnostics,
        sourceName
      );
      stmts.push(parsed.stmt);
      index = parsed.nextIndex;
      continue;
    }

    if (startsWithKeyword(fragment, index, 'do')) {
      const parsed = parseDoWhileStatement(
        fragment,
        index,
        originalSource,
        baseOffset,
        functionName,
        diagnostics,
        sourceName
      );
      stmts.push(parsed.stmt);
      index = parsed.nextIndex;
      continue;
    }

    if (startsWithKeyword(fragment, index, 'switch')) {
      const parsed = parseSwitchStatement(
        fragment,
        index,
        originalSource,
        baseOffset,
        functionName,
        diagnostics,
        sourceName
      );
      stmts.push(parsed.stmt);
      index = parsed.nextIndex;
      continue;
    }

    if (startsWithKeyword(fragment, index, 'return')) {
      const end = findStatementEnd(fragment, index);
      const text = fragment.slice(index, end).replace(/;$/, '').trim();
      stmts.push({ kind: 'return', text, line, column, functionName });
      index = end + (fragment[end] === ';' ? 1 : 0);
      continue;
    }

    if (startsWithKeyword(fragment, index, 'break')) {
      const end = findStatementEnd(fragment, index);
      stmts.push({ kind: 'break', line, column });
      index = end + (fragment[end] === ';' ? 1 : 0);
      continue;
    }

    if (startsWithKeyword(fragment, index, 'continue')) {
      const end = findStatementEnd(fragment, index);
      stmts.push({ kind: 'continue', line, column });
      index = end + (fragment[end] === ';' ? 1 : 0);
      continue;
    }

    if (fragment[index] === '{') {
      const close = findMatchingBrace(fragment, index);
      if (close < 0) {
        diagnostics.push({
          severity: 'error',
          code: 'C_SYNTAX_ERROR',
          message: 'Unterminated block.',
          sourceName,
          line,
          column
        });
        break;
      }
      const inner = fragment.slice(index + 1, close);
      stmts.push(
        ...parseCStatements(inner, originalSource, baseOffset + index + 1, functionName, diagnostics, sourceName)
      );
      index = close + 1;
      continue;
    }

    const end = findStatementEnd(fragment, index);
    const text = fragment.slice(index, end).replace(/;$/, '').trim();
    if (text && !text.startsWith('#')) {
      stmts.push({ kind: 'simple', text, line, column, functionName });
    }
    index = end + (fragment[end] === ';' ? 1 : 0);
  }

  return stmts;
}

export function createLabelAllocator(prefix = 'L'): () => string {
  let counter = 0;
  return () => `${prefix}_${counter++}`;
}

export interface ConditionOperand {
  asmName: string;
  size?: number;
  unknown?: boolean;
}

interface MaskedByteCondition {
  name: string;
  mask: number;
  operator: '==' | '!=';
  value: number;
}

export type ConditionIdentResolver = (name: string) => string | ConditionOperand;

export function emitConditionJumpFalse(
  condition: string,
  falseLabel: string,
  line: number,
  sourceName: string,
  sink: EmitLineSink,
  diagnostics: CStmtDiagnostic[],
  resolveIdentifier: ConditionIdentResolver = (name) => name,
  conditionColumn?: number
): void {
  const trimmed = condition.trim();
  if (!trimmed || trimmed === '1' || trimmed === 'true') {
    return;
  }
  if (trimmed === '0' || trimmed === 'false') {
    sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    return;
  }

  const normalizedLogical = stripOuterConditionParentheses(trimmed);
  if (normalizedLogical.startsWith('!') && !normalizedLogical.startsWith('!=')) {
    const bodyLabel = `${falseLabel}_not_body`;
    emitConditionJumpFalse(
      normalizedLogical.slice(1).trim(),
      bodyLabel,
      line,
      sourceName,
      sink,
      diagnostics,
      resolveIdentifier,
      conditionColumn === undefined ? undefined : conditionColumn + 1
    );
    sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    sink.pushRaw(`${bodyLabel}:`);
    return;
  }

  const andParts = splitTopLevelLogicalCondition(normalizedLogical, '&&');
  if (andParts.length > 1) {
    for (const part of andParts) {
      emitConditionJumpFalse(part, falseLabel, line, sourceName, sink, diagnostics, resolveIdentifier, conditionColumn);
    }
    return;
  }

  const orParts = splitTopLevelLogicalCondition(normalizedLogical, '||');
  if (orParts.length > 1) {
    const rightLabel = `${falseLabel}_or_right`;
    const bodyLabel = `${falseLabel}_or_body`;
    emitConditionJumpFalse(orParts[0], rightLabel, line, sourceName, sink, diagnostics, resolveIdentifier, conditionColumn);
    sink.pushMapped(sourceName, line, `    JMP ${bodyLabel}`);
    sink.pushRaw(`${rightLabel}:`);
    emitConditionJumpFalse(orParts.slice(1).join(' || '), falseLabel, line, sourceName, sink, diagnostics, resolveIdentifier, conditionColumn);
    sink.pushRaw(`${bodyLabel}:`);
    return;
  }

  const maskedCondition = parseMaskedByteCondition(trimmed);
  if (maskedCondition) {
    const operand = resolveConditionOperand(maskedCondition.name, resolveIdentifier);
    if (rejectUnknownConditionOperand(operand, maskedCondition.name, falseLabel, line, sourceName, sink, diagnostics, conditionColumn)) {
      return;
    }
    if (!isByteConditionLiteral(maskedCondition.mask) || !isByteConditionLiteral(maskedCondition.value)) {
      diagnostics.push({
        severity: 'error',
        code: 'C_CONDITION_UNSUPPORTED',
        message: 'Masked 8-bit conditions require mask and comparison values between 0x00 and 0xFF.',
        sourceName,
        line,
        ...(conditionColumn !== undefined ? { column: conditionColumn } : {})
      });
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      return;
    }
    if (operand.size !== undefined && operand.size !== 1) {
      diagnostics.push({
        severity: 'error',
        code: 'C_CONDITION_UNSUPPORTED',
        message: `Operator ${maskedCondition.operator} is only supported for 8-bit masked conditions in the first-stage subset.`,
        sourceName,
        line,
        ...(conditionColumn !== undefined ? { column: conditionColumn } : {})
      });
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      return;
    }

    sink.pushMapped(sourceName, line, `    MOV A, ${operand.asmName}`);
    sink.pushMapped(sourceName, line, `    AND A, #${formatByteImmediate(maskedCondition.mask)}`);
    sink.pushMapped(sourceName, line, `    SE #${formatByteImmediate(maskedCondition.value)}`);
    if (maskedCondition.operator === '==') {
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    } else {
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}_body`);
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      sink.pushRaw(`${falseLabel}_body:`);
    }
    return;
  }

  const identOnly = /^([A-Za-z_]\w*)$/.exec(trimmed);
  if (identOnly) {
    const operand = resolveConditionOperand(identOnly[1], resolveIdentifier);
    if (rejectUnknownConditionOperand(operand, identOnly[1], falseLabel, line, sourceName, sink, diagnostics, conditionColumn)) {
      return;
    }
    if (operand.size !== undefined && operand.size !== 1) {
      diagnostics.push({
        severity: 'error',
        code: 'C_CONDITION_UNSUPPORTED',
        message: 'Standalone conditions are only supported for 8-bit values in the first-stage C subset.',
        sourceName,
        line,
        ...(conditionColumn !== undefined ? { column: conditionColumn } : {})
      });
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      return;
    }
    // If zero, skip JMP body and fall into JMP false.
    sink.pushMapped(sourceName, line, `    SZ ${operand.asmName}`);
    sink.pushMapped(sourceName, line, `    JMP ${falseLabel}_body`);
    sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    sink.pushRaw(`${falseLabel}_body:`);
    return;
  }

  const integerLiteralPattern = '(?:-?0[xX][0-9A-Fa-f]+|-?0[bB][01]+|-?\\d+)';
  const compareLiteral = new RegExp(
    `^([A-Za-z_]\\w*)\\s*(==|!=|<=|>=|<|>)\\s*(${integerLiteralPattern})\\s*$`
  ).exec(trimmed);
  if (compareLiteral) {
    const [, left, op, right] = compareLiteral;
    const imm = normalizeImmediate(right);
    const leftOperand = resolveConditionOperand(left, resolveIdentifier);
    const literal = parseCIntegerLiteral(right) ?? 0;
    if (rejectUnknownConditionOperand(leftOperand, left, falseLabel, line, sourceName, sink, diagnostics, conditionColumn)) {
      return;
    }
    if (op !== '==' && op !== '!=') {
      emitByteRelationalCondition(
        leftOperand,
        op,
        literal,
        falseLabel,
        line,
        sourceName,
        sink,
        diagnostics,
        operatorColumn(trimmed, op, conditionColumn)
      );
      return;
    }
    if (leftOperand.size !== undefined && leftOperand.size !== 1) {
      diagnostics.push({
        severity: 'error',
        code: 'C_CONDITION_UNSUPPORTED',
        message: `Operator ${op} is only supported for 8-bit conditions in the first-stage C subset.`,
        sourceName,
        line,
        ...(operatorColumn(trimmed, op, conditionColumn) !== undefined
          ? { column: operatorColumn(trimmed, op, conditionColumn) }
          : {})
      });
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      return;
    }
    if (!isByteConditionLiteral(literal)) {
      diagnostics.push({
        severity: 'error',
        code: 'C_CONDITION_UNSUPPORTED',
        message: '8-bit equality conditions require a comparison value between 0x00 and 0xFF.',
        sourceName,
        line,
        ...(operatorColumn(trimmed, op, conditionColumn) !== undefined
          ? { column: operatorColumn(trimmed, op, conditionColumn) }
          : {})
      });
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      return;
    }
    sink.pushMapped(sourceName, line, `    MOV A, #${imm}`);
    sink.pushMapped(sourceName, line, `    SE ${leftOperand.asmName}`);
    if (op === '==') {
      // Equal: SE skips JMP false -> fall into body. Not equal: JMP false.
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    } else {
      // Not equal: SE skips JMP body -> JMP false. Equal: JMP body.
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}_body`);
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      sink.pushRaw(`${falseLabel}_body:`);
    }
    return;
  }

  const compareLeftLiteral = new RegExp(
    `^(${integerLiteralPattern})\\s*(==|!=|<=|>=|<|>)\\s*([A-Za-z_]\\w*)\\s*$`
  ).exec(trimmed);
  if (compareLeftLiteral) {
    const [, left, op, right] = compareLeftLiteral;
    const imm = normalizeImmediate(left);
    const rightOperand = resolveConditionOperand(right, resolveIdentifier);
    const literal = parseCIntegerLiteral(left) ?? 0;
    if (rejectUnknownConditionOperand(rightOperand, right, falseLabel, line, sourceName, sink, diagnostics, conditionColumn)) {
      return;
    }
    if (op !== '==' && op !== '!=') {
      emitByteRelationalCondition(
        rightOperand,
        invertRelationalOperator(op),
        literal,
        falseLabel,
        line,
        sourceName,
        sink,
        diagnostics,
        operatorColumn(trimmed, op, conditionColumn)
      );
      return;
    }
    if (rightOperand.size !== undefined && rightOperand.size !== 1) {
      diagnostics.push({
        severity: 'error',
        code: 'C_CONDITION_UNSUPPORTED',
        message: `Operator ${op} is only supported for 8-bit conditions in the first-stage C subset.`,
        sourceName,
        line,
        ...(operatorColumn(trimmed, op, conditionColumn) !== undefined
          ? { column: operatorColumn(trimmed, op, conditionColumn) }
          : {})
      });
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      return;
    }
    if (!isByteConditionLiteral(literal)) {
      diagnostics.push({
        severity: 'error',
        code: 'C_CONDITION_UNSUPPORTED',
        message: '8-bit equality conditions require a comparison value between 0x00 and 0xFF.',
        sourceName,
        line,
        ...(operatorColumn(trimmed, op, conditionColumn) !== undefined
          ? { column: operatorColumn(trimmed, op, conditionColumn) }
          : {})
      });
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      return;
    }
    sink.pushMapped(sourceName, line, `    MOV A, #${imm}`);
    sink.pushMapped(sourceName, line, `    SE ${rightOperand.asmName}`);
    if (op === '==') {
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    } else {
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}_body`);
      sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      sink.pushRaw(`${falseLabel}_body:`);
    }
    return;
  }

  const compareIdent = /^([A-Za-z_]\w*)\s*(==|!=|<=|>=|<|>)\s*([A-Za-z_]\w*)\s*$/.exec(trimmed);
  if (compareIdent) {
    const [, left, op, right] = compareIdent;
    const leftOperand = resolveConditionOperand(left, resolveIdentifier);
    const rightOperand = resolveConditionOperand(right, resolveIdentifier);
    if (rejectUnknownConditionOperand(leftOperand, left, falseLabel, line, sourceName, sink, diagnostics, conditionColumn)) {
      return;
    }
    if (rejectUnknownConditionOperand(rightOperand, right, falseLabel, line, sourceName, sink, diagnostics, conditionColumn)) {
      return;
    }
    if (op === '==' || op === '!=') {
      if (
        (leftOperand.size !== undefined && leftOperand.size !== 1)
        || (rightOperand.size !== undefined && rightOperand.size !== 1)
      ) {
        diagnostics.push({
          severity: 'error',
          code: 'C_CONDITION_UNSUPPORTED',
          message: `Operator ${op} is only supported for 8-bit conditions in the first-stage C subset.`,
          sourceName,
          line,
          ...(operatorColumn(trimmed, op, conditionColumn) !== undefined
            ? { column: operatorColumn(trimmed, op, conditionColumn) }
            : {})
        });
        sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
        return;
      }
      sink.pushMapped(sourceName, line, `    MOV A, ${leftOperand.asmName}`);
      sink.pushMapped(sourceName, line, `    SE ${rightOperand.asmName}`);
      if (op === '==') {
        sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
      } else {
        sink.pushMapped(sourceName, line, `    JMP ${falseLabel}_body`);
        sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
        sink.pushRaw(`${falseLabel}_body:`);
      }
      return;
    }

    emitByteIdentRelationalCondition(
      leftOperand,
      op,
      rightOperand,
      falseLabel,
      line,
      sourceName,
      sink,
      diagnostics,
      operatorColumn(trimmed, op, conditionColumn)
    );
    return;
  }

  diagnostics.push({
    severity: 'error',
    code: 'C_CONDITION_UNSUPPORTED',
    message: unsupportedConditionMessage(trimmed),
    sourceName,
    line,
    ...(diagnosticColumnForUnsupportedCondition(trimmed, conditionColumn) !== undefined
      ? { column: diagnosticColumnForUnsupportedCondition(trimmed, conditionColumn) }
      : {})
  });
  sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
}

function resolveConditionOperand(
  name: string,
  resolveIdentifier: ConditionIdentResolver
): ConditionOperand {
  const resolved = resolveIdentifier(name);
  if (typeof resolved === 'string') return { asmName: resolved };
  return resolved;
}

function rejectUnknownConditionOperand(
  operand: ConditionOperand,
  name: string,
  falseLabel: string,
  line: number,
  sourceName: string,
  sink: EmitLineSink,
  diagnostics: CStmtDiagnostic[],
  column?: number
): boolean {
  if (!operand.unknown) return false;
  diagnostics.push({
    severity: 'error',
    code: 'C_IDENTIFIER_UNKNOWN',
    message: `Unknown identifier ${name}.`,
    sourceName,
    line,
    ...(column !== undefined ? { column } : {})
  });
  sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
  return true;
}

function isByteConditionLiteral(value: number): boolean {
  return value >= 0 && value <= 0xff;
}

function parseMaskedByteCondition(condition: string): MaskedByteCondition | null {
  const integerLiteralPattern = '(?:-?0[xX][0-9A-Fa-f]+|-?0[bB][01]+|-?\\d+)';
  const normalized = stripOuterConditionParentheses(condition);
  const match = new RegExp(
    `^\\s*\\(?\\s*([A-Za-z_]\\w*)\\s*&\\s*(${integerLiteralPattern})\\s*\\)?\\s*(==|!=)\\s*(${integerLiteralPattern})\\s*$`
  ).exec(normalized);
  if (!match) return null;

  const mask = parseCIntegerLiteral(match[2]);
  const value = parseCIntegerLiteral(match[4]);
  if (mask === null || value === null) return null;
  return {
    name: match[1],
    mask,
    operator: match[3] as '==' | '!=',
    value
  };
}

function stripOuterConditionParentheses(value: string): string {
  let result = value.trim();
  while (hasOuterConditionParentheses(result)) {
    result = result.slice(1, -1).trim();
  }
  return result;
}

function splitTopLevelLogicalCondition(condition: string, operator: '&&' | '||'): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  for (let index = 0; index < condition.length - 1; index += 1) {
    const char = condition[index];
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth !== 0 || !condition.startsWith(operator, index)) continue;
    parts.push(condition.slice(start, index).trim());
    start = index + operator.length;
    index += operator.length - 1;
  }
  if (parts.length === 0) return [condition];
  parts.push(condition.slice(start).trim());
  return parts.some((part) => !part) ? [condition] : parts;
}

function hasOuterConditionParentheses(value: string): boolean {
  if (!value.startsWith('(') || !value.endsWith(')')) return false;
  let depth = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === '(') depth += 1;
    if (value[index] === ')') depth -= 1;
    if (depth < 0) return false;
    if (depth === 0) return index === value.length - 1;
  }
  return false;
}

function emitByteRelationalCondition(
  operand: ConditionOperand,
  operator: string,
  literal: number,
  falseLabel: string,
  line: number,
  sourceName: string,
  sink: EmitLineSink,
  diagnostics: CStmtDiagnostic[],
  column?: number
): void {
  if (operand.size !== undefined && operand.size !== 1) {
    diagnostics.push({
      severity: 'error',
      code: 'C_CONDITION_UNSUPPORTED',
      message: `Operator ${operator} is only supported for 8-bit conditions in the first-stage subset.`,
      sourceName,
      line,
      ...(column !== undefined ? { column } : {})
    });
    sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    return;
  }

  const trueValues = valuesMatchingByteRelation(operator, literal);
  if (trueValues.length === 256) return;
  if (trueValues.length === 0) {
    sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    return;
  }

  const useTrueList = trueValues.length <= 128;
  const values = useTrueList ? trueValues : complementByteValues(trueValues);
  const branchLabel = useTrueList ? `${falseLabel}_body` : falseLabel;

  sink.pushMapped(sourceName, line, `    MOV A, ${operand.asmName}`);
  values.forEach((value, index) => {
    const nextCompareLabel = `${falseLabel}_${useTrueList ? 'true' : 'false'}_${index}`;
    sink.pushMapped(sourceName, line, `    SE #${formatByteImmediate(value)}`);
    sink.pushMapped(sourceName, line, `    JMP ${nextCompareLabel}`);
    sink.pushMapped(sourceName, line, `    JMP ${branchLabel}`);
    sink.pushRaw(`${nextCompareLabel}:`);
  });

  if (useTrueList) {
    sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    sink.pushRaw(`${branchLabel}:`);
  }
}

function valuesMatchingByteRelation(operator: string, literal: number): number[] {
  const values: number[] = [];
  for (let value = 0; value <= 0xff; value += 1) {
    if (matchesByteRelation(value, operator, literal)) values.push(value);
  }
  return values;
}

function matchesByteRelation(value: number, operator: string, literal: number): boolean {
  if (operator === '<') return value < literal;
  if (operator === '<=') return value <= literal;
  if (operator === '>') return value > literal;
  if (operator === '>=') return value >= literal;
  return false;
}

function complementByteValues(values: number[]): number[] {
  const present = new Set(values);
  const complement: number[] = [];
  for (let value = 0; value <= 0xff; value += 1) {
    if (!present.has(value)) complement.push(value);
  }
  return complement;
}

function invertRelationalOperator(operator: string): string {
  return {
    '<': '>',
    '<=': '>=',
    '>': '<',
    '>=': '<='
  }[operator] ?? operator;
}

/**
 * Unsigned 8-bit ident-to-ident compare via SUB + STATUS.C (PIC-like: C=0 means borrow).
 * STATUS carry bit is assumed at bit 0.
 */
function emitByteIdentRelationalCondition(
  leftOperand: ConditionOperand,
  operator: string,
  rightOperand: ConditionOperand,
  falseLabel: string,
  line: number,
  sourceName: string,
  sink: EmitLineSink,
  diagnostics: CStmtDiagnostic[],
  column?: number
): void {
  if (
    (leftOperand.size !== undefined && leftOperand.size !== 1)
    || (rightOperand.size !== undefined && rightOperand.size !== 1)
  ) {
    diagnostics.push({
      severity: 'error',
      code: 'C_CONDITION_UNSUPPORTED',
      message: `Operator ${operator} is only supported for 8-bit conditions in the first-stage subset.`,
      sourceName,
      line,
      ...(column !== undefined ? { column } : {})
    });
    sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    return;
  }

  // Normalize to "<" or "<=" by swapping operands when needed.
  let left = leftOperand.asmName;
  let right = rightOperand.asmName;
  let op = operator;
  if (op === '>' || op === '>=') {
    const swapped = left;
    left = right;
    right = swapped;
    op = op === '>' ? '<' : '<=';
  }

  sink.pushMapped(sourceName, line, `    MOV A, ${left}`);
  sink.pushMapped(sourceName, line, '    MOV __c_binop_left, A');
  sink.pushMapped(sourceName, line, `    MOV A, ${right}`);
  sink.pushMapped(sourceName, line, '    MOV __c_rel_cnt, A');
  sink.pushMapped(sourceName, line, '    MOV A, __c_binop_left');
  sink.pushMapped(sourceName, line, '    SUBR A, __c_rel_cnt');
  sink.pushMapped(sourceName, line, '    MOV A, __c_rel_cnt');
  if (op === '<') {
    // Borrow (C=0) => left < right. Skip JMP false when C is clear.
    sink.pushMapped(sourceName, line, '    BTSZ STATUS, 0');
    sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
    return;
  }

  // left <= right: equal (A==0 after SUB) or borrow (C=0).
  sink.pushMapped(sourceName, line, '    SE #0x00');
  sink.pushMapped(sourceName, line, `    JMP ${falseLabel}_chk`);
  sink.pushMapped(sourceName, line, `    JMP ${falseLabel}_le_body`);
  sink.pushRaw(`${falseLabel}_chk:`);
  sink.pushMapped(sourceName, line, '    BTSZ STATUS, 0');
  sink.pushMapped(sourceName, line, `    JMP ${falseLabel}`);
  sink.pushRaw(`${falseLabel}_le_body:`);
}

function unsupportedConditionMessage(condition: string): string {
  const operator = findConditionOperator(condition);
  if (operator) {
    return `Operator ${operator} is outside the first-stage C condition subset for this expression.`;
  }
  return `Unsupported condition ${condition}. Use an 8-bit identifier, ==, !=, identifier-to-literal or identifier-to-identifier < <= > >=.`;
}

function diagnosticColumnForUnsupportedCondition(condition: string, conditionColumn?: number): number | undefined {
  const operator = findConditionOperator(condition);
  if (!operator) return conditionColumn;
  return operatorColumn(condition, operator, conditionColumn);
}

function operatorColumn(condition: string, operator: string, conditionColumn?: number): number | undefined {
  if (conditionColumn === undefined) return undefined;
  const offset = condition.indexOf(operator);
  if (offset < 0) return conditionColumn;
  return conditionColumn + offset;
}

function findConditionOperator(condition: string): string | null {
  return /(==|!=|<=|>=|<|>|\*|\/|%|&&|\|\|)/.exec(condition)?.[1] ?? null;
}

function parseIfStatement(
  fragment: string,
  start: number,
  originalSource: string,
  baseOffset: number,
  functionName: string | undefined,
  diagnostics: CStmtDiagnostic[],
  sourceName: string
): { stmt: ParsedCStmt; nextIndex: number } {
  const line = lineAtOffset(originalSource, baseOffset + start);
  const column = columnAtOffset(originalSource, baseOffset + start);
  let index = start + 2;
  index = skipTrivia(fragment, index);
  if (fragment[index] !== '(') {
    diagnostics.push({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Expected ( after if.',
      sourceName,
      line,
      column
    });
    return {
      stmt: { kind: 'simple', text: 'if', line, column, functionName },
      nextIndex: index
    };
  }

  const condClose = findMatchingParen(fragment, index);
  const rawCondition = fragment.slice(index + 1, condClose);
  const condition = rawCondition.trim();
  const conditionColumn = columnAtOffset(originalSource, baseOffset + index + 1 + leadingWhitespaceLength(rawCondition));
  index = skipTrivia(fragment, condClose + 1);
  const thenParsed = parseControlledBody(fragment, index, originalSource, baseOffset, functionName, diagnostics, sourceName);
  index = skipTrivia(fragment, thenParsed.nextIndex);

  let elseBody: ParsedCStmt[] | undefined;
  if (startsWithKeyword(fragment, index, 'else')) {
    index = skipTrivia(fragment, index + 4);
    const elseParsed = parseControlledBody(
      fragment,
      index,
      originalSource,
      baseOffset,
      functionName,
      diagnostics,
      sourceName
    );
    elseBody = elseParsed.body;
    index = elseParsed.nextIndex;
  }

  return {
    stmt: {
      kind: 'if',
      condition,
      thenBody: thenParsed.body,
      elseBody,
      line,
      column,
      conditionColumn,
      functionName
    },
    nextIndex: index
  };
}

function parseWhileStatement(
  fragment: string,
  start: number,
  originalSource: string,
  baseOffset: number,
  functionName: string | undefined,
  diagnostics: CStmtDiagnostic[],
  sourceName: string
): { stmt: ParsedCStmt; nextIndex: number } {
  const line = lineAtOffset(originalSource, baseOffset + start);
  const column = columnAtOffset(originalSource, baseOffset + start);
  let index = start + 5;
  index = skipTrivia(fragment, index);
  const condClose = findMatchingParen(fragment, index);
  const rawCondition = fragment.slice(index + 1, condClose);
  const condition = rawCondition.trim();
  const conditionColumn = columnAtOffset(originalSource, baseOffset + index + 1 + leadingWhitespaceLength(rawCondition));
  index = skipTrivia(fragment, condClose + 1);
  const bodyParsed = parseControlledBody(fragment, index, originalSource, baseOffset, functionName, diagnostics, sourceName);
  return {
    stmt: {
      kind: 'while',
      condition,
      body: bodyParsed.body,
      line,
      column,
      conditionColumn,
      functionName
    },
    nextIndex: bodyParsed.nextIndex
  };
}

function parseDoWhileStatement(
  fragment: string,
  start: number,
  originalSource: string,
  baseOffset: number,
  functionName: string | undefined,
  diagnostics: CStmtDiagnostic[],
  sourceName: string
): { stmt: ParsedCStmt; nextIndex: number } {
  const line = lineAtOffset(originalSource, baseOffset + start);
  const column = columnAtOffset(originalSource, baseOffset + start);
  let index = skipTrivia(fragment, start + 2);
  const bodyParsed = parseControlledBody(fragment, index, originalSource, baseOffset, functionName, diagnostics, sourceName);
  index = skipTrivia(fragment, bodyParsed.nextIndex);

  if (!startsWithKeyword(fragment, index, 'while')) {
    diagnostics.push({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Expected while after do body.',
      sourceName,
      line,
      column
    });
    return {
      stmt: {
        kind: 'doWhile',
        condition: '0',
        body: bodyParsed.body,
        line,
        column,
        conditionLine: line,
        conditionColumn: column,
        functionName
      },
      nextIndex: index
    };
  }

  const conditionOffset = index;
  const conditionLine = lineAtOffset(originalSource, baseOffset + conditionOffset);
  const conditionColumn = columnAtOffset(originalSource, baseOffset + conditionOffset);
  index = skipTrivia(fragment, index + 5);
  if (fragment[index] !== '(') {
    diagnostics.push({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Expected ( after while in do/while.',
      sourceName,
      line: conditionLine,
      column: conditionColumn
    });
    return {
      stmt: {
        kind: 'doWhile',
        condition: '0',
        body: bodyParsed.body,
        line,
        column,
        conditionLine,
        conditionColumn,
        functionName
      },
      nextIndex: index
    };
  }

  const condClose = findMatchingParen(fragment, index);
  const condition = condClose < 0 ? '0' : fragment.slice(index + 1, condClose).trim();
  if (condClose < 0) {
    diagnostics.push({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Unterminated do/while condition.',
      sourceName,
      line: conditionLine,
      column: conditionColumn
    });
    index = fragment.length;
  } else {
    index = skipTrivia(fragment, condClose + 1);
    if (fragment[index] === ';') index += 1;
  }

  return {
    stmt: {
      kind: 'doWhile',
      condition,
      body: bodyParsed.body,
      line,
      column,
      conditionLine,
      conditionColumn,
      functionName
    },
    nextIndex: index
  };
}

function parseForStatement(
  fragment: string,
  start: number,
  originalSource: string,
  baseOffset: number,
  functionName: string | undefined,
  diagnostics: CStmtDiagnostic[],
  sourceName: string
): { stmt: ParsedCStmt; nextIndex: number } {
  const line = lineAtOffset(originalSource, baseOffset + start);
  const column = columnAtOffset(originalSource, baseOffset + start);
  let index = start + 3;
  index = skipTrivia(fragment, index);
  if (fragment[index] !== '(') {
    diagnostics.push({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Expected ( after for.',
      sourceName,
      line,
      column
    });
    return {
      stmt: { kind: 'simple', text: 'for', line, column, functionName },
      nextIndex: index
    };
  }

  const headerClose = findMatchingParen(fragment, index);
  const header = fragment.slice(index + 1, headerClose);
  const parts = splitForHeader(header);
  const conditionText = parts[1] ?? '1';
  const conditionHeaderOffset = header.indexOf(conditionText);
  const conditionColumn = columnAtOffset(
    originalSource,
    baseOffset + index + 1 + (conditionHeaderOffset >= 0 ? conditionHeaderOffset : 0)
  );
  index = skipTrivia(fragment, headerClose + 1);
  const bodyParsed = parseControlledBody(fragment, index, originalSource, baseOffset, functionName, diagnostics, sourceName);

  return {
    stmt: {
      kind: 'for',
      init: parts[0] ?? '',
      condition: conditionText,
      step: parts[2] ?? '',
      body: bodyParsed.body,
      line,
      column,
      conditionColumn,
      functionName
    },
    nextIndex: bodyParsed.nextIndex
  };
}

function parseSwitchStatement(
  fragment: string,
  start: number,
  originalSource: string,
  baseOffset: number,
  functionName: string | undefined,
  diagnostics: CStmtDiagnostic[],
  sourceName: string
): { stmt: ParsedCStmt; nextIndex: number } {
  const line = lineAtOffset(originalSource, baseOffset + start);
  const column = columnAtOffset(originalSource, baseOffset + start);
  let index = skipTrivia(fragment, start + 6);
  if (fragment[index] !== '(') {
    diagnostics.push({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Expected ( after switch.',
      sourceName,
      line,
      column
    });
    return {
      stmt: { kind: 'switch', expression: '0', cases: [], line, column, functionName },
      nextIndex: index
    };
  }

  const expressionClose = findMatchingParen(fragment, index);
  const expression = expressionClose < 0 ? '0' : fragment.slice(index + 1, expressionClose).trim();
  if (expressionClose < 0) {
    diagnostics.push({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Unterminated switch expression.',
      sourceName,
      line,
      column
    });
    return {
      stmt: { kind: 'switch', expression, cases: [], line, column, functionName },
      nextIndex: fragment.length
    };
  }

  index = skipTrivia(fragment, expressionClose + 1);
  if (fragment[index] !== '{') {
    diagnostics.push({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Expected switch body.',
      sourceName,
      line,
      column
    });
    return {
      stmt: { kind: 'switch', expression, cases: [], line, column, functionName },
      nextIndex: index
    };
  }

  const bodyClose = findMatchingBrace(fragment, index);
  if (bodyClose < 0) {
    diagnostics.push({
      severity: 'error',
      code: 'C_SYNTAX_ERROR',
      message: 'Unterminated switch body.',
      sourceName,
      line,
      column
    });
    return {
      stmt: { kind: 'switch', expression, cases: [], line, column, functionName },
      nextIndex: fragment.length
    };
  }

  const bodyStart = index + 1;
  const body = fragment.slice(bodyStart, bodyClose);
  return {
    stmt: {
      kind: 'switch',
      expression,
      cases: parseSwitchCases(body, originalSource, baseOffset + bodyStart, functionName, diagnostics, sourceName),
      line,
      column,
      functionName
    },
    nextIndex: bodyClose + 1
  };
}

function parseControlledBody(
  fragment: string,
  start: number,
  originalSource: string,
  baseOffset: number,
  functionName: string | undefined,
  diagnostics: CStmtDiagnostic[],
  sourceName: string
): { body: ParsedCStmt[]; nextIndex: number } {
  let index = skipTrivia(fragment, start);

  // An else body may itself be an if statement. Parse it as a structured
  // statement so standard "else if (...)" chains retain their control flow.
  if (startsWithKeyword(fragment, index, 'if')) {
    const parsed = parseIfStatement(
      fragment,
      index,
      originalSource,
      baseOffset,
      functionName,
      diagnostics,
      sourceName
    );
    return { body: [parsed.stmt], nextIndex: parsed.nextIndex };
  }

  if (fragment[index] === '{') {
    const close = findMatchingBrace(fragment, index);
    if (close < 0) {
      diagnostics.push({
        severity: 'error',
        code: 'C_SYNTAX_ERROR',
        message: 'Unterminated block.',
        sourceName,
        line: lineAtOffset(originalSource, baseOffset + index),
        column: columnAtOffset(originalSource, baseOffset + index)
      });
      return { body: [], nextIndex: fragment.length };
    }
    const inner = fragment.slice(index + 1, close);
    return {
      body: parseCStatements(inner, originalSource, baseOffset + index + 1, functionName, diagnostics, sourceName),
      nextIndex: close + 1
    };
  }

  const end = findStatementEnd(fragment, index);
  const text = fragment.slice(index, end).replace(/;$/, '').trim();
  const line = lineAtOffset(originalSource, baseOffset + index);
  const column = columnAtOffset(originalSource, baseOffset + index);
  const body: ParsedCStmt[] = text
    ? [{ kind: 'simple', text, line, column, functionName }]
    : [];
  return { body, nextIndex: end + (fragment[end] === ';' ? 1 : 0) };
}

function parseSwitchCases(
  body: string,
  originalSource: string,
  baseOffset: number,
  functionName: string | undefined,
  diagnostics: CStmtDiagnostic[],
  sourceName: string
): ParsedCSwitchCase[] {
  const labels = findSwitchLabels(body, originalSource, baseOffset, diagnostics, sourceName);
  if (labels.length === 0) return [];

  const cases: ParsedCSwitchCase[] = [];
  for (let index = 0; index < labels.length; index += 1) {
    const label = labels[index];
    const nextLabelStart = labels[index + 1]?.start ?? body.length;
    const caseBody = body.slice(label.bodyStart, nextLabelStart);
    cases.push({
      value: label.value,
      line: label.line,
      column: label.column,
      body: parseCStatements(caseBody, originalSource, baseOffset + label.bodyStart, functionName, diagnostics, sourceName)
    });
  }

  return cases;
}

function findSwitchLabels(
  body: string,
  originalSource: string,
  baseOffset: number,
  diagnostics: CStmtDiagnostic[],
  sourceName: string
): Array<{ start: number; bodyStart: number; value: number | null; line: number; column: number }> {
  const labels: Array<{ start: number; bodyStart: number; value: number | null; line: number; column: number }> = [];
  let depthBrace = 0;
  let depthParen = 0;

  for (let index = 0; index < body.length; index += 1) {
    const ch = body[index];
    if (ch === '(') depthParen += 1;
    if (ch === ')') depthParen -= 1;
    if (ch === '{') depthBrace += 1;
    if (ch === '}') depthBrace -= 1;
    if (depthBrace !== 0 || depthParen !== 0) continue;

    if (startsWithKeyword(body, index, 'case')) {
      const colon = body.indexOf(':', index + 4);
      if (colon < 0) break;
      const rawValue = body.slice(index + 4, colon).trim();
      const value = parseCIntegerLiteral(rawValue);
      const line = lineAtOffset(originalSource, baseOffset + index);
      const column = columnAtOffset(originalSource, baseOffset + index);
      if (value === null) {
        diagnostics.push({
          severity: 'error',
          code: 'C_SWITCH_CASE_UNSUPPORTED',
          message: 'case labels must be integer constants in the first-stage C subset.',
          sourceName,
          line,
          column
        });
      }
      labels.push({ start: index, bodyStart: colon + 1, value: value ?? 0, line, column });
      index = colon;
      continue;
    }

    if (startsWithKeyword(body, index, 'default')) {
      const colon = body.indexOf(':', index + 7);
      if (colon < 0) break;
      labels.push({
        start: index,
        bodyStart: colon + 1,
        value: null,
        line: lineAtOffset(originalSource, baseOffset + index),
        column: columnAtOffset(originalSource, baseOffset + index)
      });
      index = colon;
    }
  }

  return labels;
}

function splitForHeader(header: string): [string, string, string] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < header.length; i += 1) {
    const ch = header[i];
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ';' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current.trim());
  return [parts[0] ?? '', parts[1] ?? '', parts[2] ?? ''];
}

function startsWithKeyword(text: string, index: number, keyword: string): boolean {
  if (!text.startsWith(keyword, index)) return false;
  const before = index === 0 ? '' : text[index - 1];
  const after = text[index + keyword.length] ?? '';
  if (before && /[A-Za-z0-9_]/.test(before)) return false;
  if (after && /[A-Za-z0-9_]/.test(after)) return false;
  return true;
}

function skipTrivia(text: string, index: number): number {
  let i = index;
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      i += 1;
      continue;
    }
    if (text.startsWith('//', i)) {
      while (i < text.length && text[i] !== '\n') i += 1;
      continue;
    }
    if (text.startsWith('/*', i)) {
      i += 2;
      while (i < text.length && !text.startsWith('*/', i)) i += 1;
      i = Math.min(text.length, i + 2);
      continue;
    }
    break;
  }
  return i;
}

function findStatementEnd(text: string, start: number): number {
  let depthParen = 0;
  let depthBrace = 0;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(') depthParen += 1;
    if (ch === ')') depthParen -= 1;
    if (ch === '{') depthBrace += 1;
    if (ch === '}') {
      if (depthBrace === 0 && depthParen === 0) return i;
      depthBrace -= 1;
    }
    if (ch === ';' && depthParen === 0 && depthBrace === 0) return i;
  }
  return text.length;
}

function findMatchingParen(text: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    if (text[i] === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findMatchingBrace(text: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function lineAtOffset(source: string, offset: number): number {
  let line = 1;
  const end = Math.min(offset, source.length);
  for (let i = 0; i < end; i += 1) {
    if (source[i] === '\n') line += 1;
  }
  return line;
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

function leadingWhitespaceLength(value: string): number {
  return /^\s*/.exec(value)?.[0].length ?? 0;
}

function normalizeImmediate(value: string): string {
  const parsed = parseCIntegerLiteral(value);
  if (parsed === null) return value;
  return `0x${(parsed & 0xff).toString(16)}`;
}

function formatByteImmediate(value: number): string {
  return `0x${(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

function parseCIntegerLiteral(value: string): number | null {
  const trimmed = value.trim();
  const negative = trimmed.startsWith('-');
  const unsignedText = negative ? trimmed.slice(1).trim() : trimmed;
  let parsed: number | null = null;
  if (/^0x[0-9a-f]+$/i.test(unsignedText)) {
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
