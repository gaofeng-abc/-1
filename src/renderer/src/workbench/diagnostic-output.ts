export interface DiagnosticOutputInfo {
  severity: string;
  message: string;
  sourceName: string;
  line: number;
  column?: number;
}

/** Format diagnostics in the file(line): severity: message style used by Keil. */
export function formatDiagnosticOutputLines(
  diagnostic: DiagnosticOutputInfo,
  sourceText?: string
): string[] {
  const line = Math.max(1, diagnostic.line || 1);
  const output = [
    `${normalizePath(diagnostic.sourceName)}(${line}): ${normalizeSeverity(diagnostic.severity)}: ${diagnostic.message}`
  ];

  const sourceLine = getSourceLine(sourceText, line);
  if (sourceLine === undefined) return output;

  output.push(`    ${sourceLine}`);
  const column = Math.max(1, diagnostic.column ?? 1);
  output.push(`    ${' '.repeat(column - 1)}^`);
  return output;
}

export function matchesDiagnosticOutputLine(
  outputLine: string,
  diagnostic: DiagnosticOutputInfo
): boolean {
  const line = outputLine.replace(/\\/g, '/').toLowerCase();
  const sourceName = normalizePath(diagnostic.sourceName).toLowerCase();
  const sourceLine = Math.max(1, diagnostic.line || 1);
  const keilLocation = `${sourceName}(${sourceLine})`;
  const legacyLocation = `${sourceName}:${sourceLine}`;
  return line.includes(keilLocation) || line.includes(legacyLocation);
}

function getSourceLine(sourceText: string | undefined, line: number): string | undefined {
  if (sourceText === undefined) return undefined;
  return sourceText.replace(/\r\n?/g, '\n').split('\n')[line - 1];
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

function normalizeSeverity(severity: string): string {
  const normalized = severity.toLowerCase();
  if (normalized === 'warning' || normalized === 'info' || normalized === 'error') {
    return normalized;
  }
  return 'info';
}
