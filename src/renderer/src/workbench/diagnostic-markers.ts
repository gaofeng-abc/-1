import type { BuildDiagnosticInfo, BuildSourceMapInfo, SourceBreakpointInfo } from './workbench-state';

export type EditorMarkerSeverity = 'error' | 'warning' | 'info';

export interface EditorMarker {
  severity: EditorMarkerSeverity;
  code: string;
  message: string;
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

export interface SourceMapDecoration {
  line: number;
  lineClassName?: string;
  lineMarkerClassName: string;
  glyphClassName?: string;
  lineDecorationClassName?: string;
  hoverMessage: string;
}

export function createEditorMarkers(
  diagnostics: BuildDiagnosticInfo[],
  activeEditorTab: string
): EditorMarker[] {
  return diagnostics
    .filter((diagnostic) => matchesEditorTab(diagnostic.sourceName, activeEditorTab))
    .map((diagnostic) => {
      const line = Math.max(1, diagnostic.line || 1);
      const startColumn = Math.max(1, diagnostic.column ?? 1);
      return {
        severity: normalizeSeverity(diagnostic.severity),
        code: diagnostic.code,
        message: diagnostic.message,
        startLineNumber: line,
        startColumn,
        endLineNumber: line,
        endColumn: getMarkerEndColumn(diagnostic, startColumn)
      };
    });
}

export function createSourceMapDecorations(
  sourceMap: BuildSourceMapInfo[],
  activeEditorTab: string,
  _activeSourceMapIndex: number | null,
  hardwareBreakpoints: number[] = [],
  debugCursorAddress: number | null = null,
  sourceBreakpoints: SourceBreakpointInfo[] = []
): SourceMapDecoration[] {
  const activeSourceBreakpoints = sourceBreakpoints.filter((breakpoint) =>
    matchesEditorTab(breakpoint.sourceName, activeEditorTab)
  );
  const activeSourceBreakpointKeys = new Set(
    activeSourceBreakpoints.map((breakpoint) => `${Math.max(1, breakpoint.line)}:${normalizeWord(breakpoint.address)}`)
  );
  const sourceMappedLines = new Set<string>();
  const decorations = sourceMap
    .map((entry) => ({ entry }))
    .filter(({ entry }) => matchesEditorTab(entry.sourceName, activeEditorTab))
    .map(({ entry }) => {
      const breakpointIndex = hardwareBreakpoints.findIndex((address) => normalizeWord(address) === normalizeWord(entry.address));
      const sourceBreakpoint = activeSourceBreakpoints.find(
        (breakpoint) => normalizeWord(breakpoint.address) === normalizeWord(entry.address)
      );
      const isSourceBreakpointEnabled = sourceBreakpoint?.enabled !== false;
      const isSourceBreakpointDisabled = Boolean(sourceBreakpoint) && !isSourceBreakpointEnabled;
      const isBreakpoint = (Boolean(sourceBreakpoint) && isSourceBreakpointEnabled) || breakpointIndex >= 0;
      const displayLine = Math.max(1, sourceBreakpoint?.line ?? entry.line ?? 1);
      if (sourceBreakpoint) {
        sourceMappedLines.add(`${displayLine}:${normalizeWord(sourceBreakpoint.address)}`);
      }
      const isProgramCounter = debugCursorAddress !== null && normalizeWord(debugCursorAddress) === normalizeWord(entry.address);
      const lineClassNames = [
        isBreakpoint ? 'debug-breakpoint-line' : '',
        isSourceBreakpointDisabled ? 'debug-breakpoint-disabled-line' : '',
        isProgramCounter ? 'debug-pc-line' : ''
      ].filter(Boolean);
      const glyphClassName = isBreakpoint
          ? 'debug-breakpoint-glyph'
          : isSourceBreakpointDisabled
            ? 'debug-breakpoint-disabled-glyph'
            : undefined;
      const hoverLines = [
        `MTP ${formatWord(entry.address)}: ${entry.text}`,
        isBreakpoint
          ? `Breakpoint #${sourceBreakpoint ? activeSourceBreakpoints.indexOf(sourceBreakpoint) : Math.max(0, breakpointIndex)}`
          : '',
        isSourceBreakpointDisabled ? 'Breakpoint disabled' : '',
        sourceBreakpoint?.hit ? 'Current hit' : '',
        sourceBreakpoint && !sourceBreakpoint.exact
          ? `Mapped to generated line ${sourceBreakpoint.mappedLine}`
          : '',
        isProgramCounter ? 'Program counter' : ''
      ].filter(Boolean);
      return {
        line: displayLine,
        ...(lineClassNames.length > 0 ? { lineClassName: lineClassNames.join(' ') } : {}),
        lineMarkerClassName:
          sourceBreakpoint && displayLine !== Math.max(1, entry.line || 1)
            ? ''
            : 'source-map-generated-marker',
        ...(glyphClassName ? { glyphClassName } : {}),
        ...(isProgramCounter ? { lineDecorationClassName: 'debug-pc-line-decoration' } : {}),
        hoverMessage: hoverLines.join('\n')
      };
    });

  const unmappedSourceBreakpointDecorations = activeSourceBreakpoints
    .filter((breakpoint) => !sourceMappedLines.has(`${Math.max(1, breakpoint.line)}:${normalizeWord(breakpoint.address)}`))
    .filter((breakpoint) => activeSourceBreakpointKeys.has(`${Math.max(1, breakpoint.line)}:${normalizeWord(breakpoint.address)}`))
    .map((breakpoint, index) => ({
      line: Math.max(1, breakpoint.line),
      lineClassName:
        breakpoint.enabled === false
          ? 'debug-breakpoint-disabled-line'
          : 'debug-breakpoint-line',
      lineMarkerClassName: '',
      glyphClassName:
        breakpoint.enabled === false
          ? 'debug-breakpoint-disabled-glyph'
          : 'debug-breakpoint-glyph',
      hoverMessage: [
        `Breakpoint #${index}`,
        `MTP ${formatWord(breakpoint.address)}`,
        breakpoint.enabled === false ? 'Disabled' : 'Enabled',
        breakpoint.hit ? 'Current hit' : '',
        breakpoint.exact ? '' : `Mapped to generated line ${breakpoint.mappedLine}`
      ].filter(Boolean).join('\n')
    }));

  return [...decorations, ...unmappedSourceBreakpointDecorations];
}

function matchesEditorTab(sourceName: string, activeEditorTab: string): boolean {
  const normalizedSource = sourceName.replace(/\\/g, '/').toLowerCase();
  const normalizedTab = activeEditorTab.replace(/\\/g, '/').toLowerCase();
  return (
    normalizedSource === normalizedTab ||
    normalizedSource.endsWith(`/${normalizedTab}`) ||
    normalizedSource.endsWith(normalizedTab)
  );
}

function normalizeSeverity(severity: string): EditorMarkerSeverity {
  if (severity === 'error' || severity === 'warning') {
    return severity;
  }

  return 'info';
}

function getMarkerEndColumn(diagnostic: BuildDiagnosticInfo, startColumn: number): number {
  if (diagnostic.code === 'C_MISSING_SEMICOLON') {
    return startColumn + 1;
  }

  return startColumn === 1 ? 120 : Math.max(startColumn + 1, 120);
}

function formatWord(value: number): string {
  return `0x${(value & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

function normalizeWord(value: number): number {
  return value & 0xffff;
}
