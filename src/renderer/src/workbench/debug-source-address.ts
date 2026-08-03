import { normalizeEditorFilePath } from './editor-file-identity';
import type { BuildSourceMapInfo } from './workbench-state';

export interface ResolvedSourceLineBreakpoint {
  address: number;
  line: number;
  exact: boolean;
}

export function resolveSourceLineAddress(
  sourceMap: BuildSourceMapInfo[],
  sourceName: string,
  line: number
): number | null {
  const exactEntry = getSourceMapEntriesForSource(sourceMap, sourceName).find(
    (candidate) => candidate.line === line
  );
  return exactEntry ? exactEntry.address & 0xffff : null;
}

export function resolveSourceLineBreakpoint(
  sourceMap: BuildSourceMapInfo[],
  sourceName: string,
  line: number
): ResolvedSourceLineBreakpoint | null {
  const entries = getSourceMapEntriesForSource(sourceMap, sourceName);

  if (entries.length === 0) return null;

  // A source breakpoint must stay inside the executable source range. Do not
  // silently move a click above the first or below the last executable line
  // onto a boundary line; that makes an apparently disabled breakpoint real.
  const firstLine = entries[0]?.line;
  const lastLine = entries[entries.length - 1]?.line;
  if (firstLine === undefined || lastLine === undefined || line < firstLine || line > lastLine) {
    return null;
  }

  const exactEntry = entries.find(
    (candidate) =>
      candidate.line === line
  );
  if (exactEntry) {
    return {
      address: exactEntry.address & 0xffff,
      line: exactEntry.line,
      exact: true
    };
  }

  const nextEntry = entries.find((candidate) => candidate.line > line);
  if (nextEntry) {
    return {
      address: nextEntry.address & 0xffff,
      line: nextEntry.line,
      exact: false
    };
  }

  const previousEntry = [...entries].reverse().find((candidate) => candidate.line < line);
  return previousEntry
    ? {
        address: previousEntry.address & 0xffff,
        line: previousEntry.line,
        exact: false
      }
    : null;
}

function getSourceMapEntriesForSource(
  sourceMap: BuildSourceMapInfo[],
  sourceName: string
): BuildSourceMapInfo[] {
  const normalizedSourceName = normalizeEditorFilePath(sourceName).toLowerCase();
  return sourceMap
    .filter(
      (candidate) =>
        normalizeEditorFilePath(candidate.sourceName).toLowerCase() === normalizedSourceName
    )
    .sort((left, right) => left.line - right.line || left.address - right.address);
}
