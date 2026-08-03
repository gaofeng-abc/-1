import {
  useEffect,
  useMemo,
  useState,
  type MutableRefObject,
  type ReactNode
} from 'react';
import { X } from 'lucide-react';
import type { WorkbenchState } from './workbench-state';

export type FindDialogMode = 'replace' | 'find' | 'find-in-files';

export interface FindMatch {
  path: string;
  line: number;
  column: number;
  length: number;
  text: string;
}

export interface FindDialogApi {
  reveal: (direction: 1 | -1) => void;
}

type FindScope = 'current' | 'project' | 'folder';

const DEFAULT_FILE_TYPES = '*.c,*.h,*.asm,*.inc,*.txt,*.md';
const DEFAULT_EXCLUDE = 'build,*.bin,*.hex,*.map';

export function ProjectFindDialog({
  mode,
  state,
  pendingDirectionRef,
  lastQueryRef,
  apiRef,
  onModeChange,
  onSelectMatch,
  onReplaceMatches,
  onFindAllResults,
  onHelp,
  onClose
}: {
  mode: FindDialogMode;
  state: WorkbenchState;
  pendingDirectionRef: MutableRefObject<1 | -1 | null>;
  lastQueryRef: MutableRefObject<string>;
  apiRef: MutableRefObject<FindDialogApi | null>;
  onModeChange: (mode: FindDialogMode) => void;
  onSelectMatch: (path: string, line: number, column: number) => void | Promise<void>;
  onReplaceMatches: (matches: FindMatch[], replacement: string) => void;
  onFindAllResults: (payload: {
    query: string;
    matches: FindMatch[];
    filesSearched: number;
  }) => void;
  onHelp: () => void | Promise<void>;
  onClose: () => void;
}): ReactNode {
  const isChinese = state.interfaceSettings.language === 'zh-CN';
  const [query, setQuery] = useState(lastQueryRef.current);
  const [replacement, setReplacement] = useState('');
  const [scope, setScope] = useState<FindScope>(mode === 'find-in-files' ? 'project' : 'current');
  const [fileTypes, setFileTypes] = useState(DEFAULT_FILE_TYPES);
  const [excludePatterns, setExcludePatterns] = useState(DEFAULT_EXCLUDE);
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [regularExpression, setRegularExpression] = useState(false);
  const [searchUp, setSearchUp] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(-1);
  const [bookmarkedMatchKeys, setBookmarkedMatchKeys] = useState<Set<string>>(() => new Set());
  const [statusMessage, setStatusMessage] = useState('');
  const [filesSearchCommitted, setFilesSearchCommitted] = useState(mode !== 'find-in-files');
  const [publishFindAllPending, setPublishFindAllPending] = useState(false);
  const [loadedFileContents, setLoadedFileContents] = useState<Record<string, string>>({});
  const trimmedQuery = query.trim();

  useEffect(() => {
    setScope(mode === 'find-in-files' ? 'project' : 'current');
    setFilesSearchCommitted(mode !== 'find-in-files');
  }, [mode]);

  useEffect(() => {
    lastQueryRef.current = trimmedQuery;
  }, [lastQueryRef, trimmedQuery]);

  useEffect(() => {
    if (!trimmedQuery || (scope !== 'project' && scope !== 'folder') || !state.projectPath) return;

    const openPaths = new Set(Object.values(state.editorFiles).map((file) => file.path.replace(/\\/g, '/')));
    const cachedPaths = new Set([
      ...Object.keys(state.projectSourceContents).map((path) => path.replace(/\\/g, '/')),
      ...Object.keys(loadedFileContents).map((path) => path.replace(/\\/g, '/'))
    ]);
    const missingFiles = state.projectFiles.filter((file) => {
      const path = file.path.replace(/\\/g, '/');
      return (
        (file.type === 'c' || file.type === 'header' || file.type === 'asm') &&
        !openPaths.has(path) &&
        !cachedPaths.has(path)
      );
    });
    if (missingFiles.length === 0) return;

    let cancelled = false;
    void Promise.all(
      missingFiles.map(async (file) => {
        const path = file.path.replace(/\\/g, '/');
        const result = await window.hkIde?.readProjectFile(state.projectPath, path);
        if (!result?.ok) return null;
        return [path, result.value.content] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const nextEntries = entries.filter((entry): entry is readonly [string, string] => Boolean(entry));
      if (nextEntries.length === 0) return;
      setLoadedFileContents((current) => ({
        ...current,
        ...Object.fromEntries(nextEntries)
      }));
    });

    return () => {
      cancelled = true;
    };
  }, [
    loadedFileContents,
    scope,
    state.editorFiles,
    state.projectFiles,
    state.projectPath,
    state.projectSourceContents,
    trimmedQuery
  ]);

  const sourceFiles = useMemo(() => {
    const byPath = new Map<string, string>(Object.entries(loadedFileContents));
    for (const file of state.projectFiles) {
      const path = file.path.replace(/\\/g, '/');
      byPath.set(path, state.projectSourceContents[path] ?? byPath.get(path) ?? '');
    }
    for (const file of Object.values(state.editorFiles)) {
      byPath.set(file.path.replace(/\\/g, '/'), file.value);
    }
    return [...byPath.entries()].map(([path, value]) => ({ path, value }));
  }, [loadedFileContents, state.editorFiles, state.projectFiles, state.projectSourceContents]);

  const searchableFiles = useMemo(() => {
    if (scope === 'current') {
      const activeFile = state.editorFiles[state.activeEditorTab];
      return activeFile ? [{ path: activeFile.path.replace(/\\/g, '/'), value: activeFile.value }] : [];
    }

    let candidates = sourceFiles;
    if (scope === 'folder') {
      const activeFile = state.editorFiles[state.activeEditorTab];
      const activePath = activeFile?.path.replace(/\\/g, '/') ?? '';
      const folder = activePath.includes('/') ? activePath.slice(0, activePath.lastIndexOf('/') + 1) : '';
      candidates = folder
        ? sourceFiles.filter((file) => file.path.startsWith(folder))
        : sourceFiles;
    }

    const typeMatchers = parseGlobList(fileTypes);
    const excludeMatchers = parseGlobList(excludePatterns);
    return candidates.filter((file) => {
      const baseName = file.path.split('/').pop() ?? file.path;
      if (excludeMatchers.length > 0 && matchesAnyGlob(file.path, baseName, excludeMatchers)) {
        return false;
      }
      if (typeMatchers.length === 0) return true;
      return matchesAnyGlob(file.path, baseName, typeMatchers);
    });
  }, [fileTypes, excludePatterns, scope, sourceFiles, state.activeEditorTab, state.editorFiles]);

  const searchResult = useMemo(() => {
    if (!trimmedQuery) return { matches: [] as FindMatch[], error: '' };
    if (mode === 'find-in-files' && !filesSearchCommitted) {
      return { matches: [] as FindMatch[], error: '' };
    }

    const rows: FindMatch[] = [];
    let matcher: RegExp;
    try {
      const source = regularExpression ? trimmedQuery : escapeRegularExpression(trimmedQuery);
      matcher = new RegExp(wholeWord ? `\\b(?:${source})\\b` : source, matchCase ? 'g' : 'gi');
    } catch (error) {
      return {
        matches: rows,
        error: error instanceof Error ? error.message : String(error)
      };
    }

    for (const file of searchableFiles) {
      const lines = file.value.split(/\r?\n/);
      for (const [index, line] of lines.entries()) {
        matcher.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = matcher.exec(line)) !== null) {
          rows.push({
            path: file.path,
            line: index + 1,
            column: match.index + 1,
            length: match[0].length,
            text: line.trim() || line
          });
          if (rows.length >= 500) {
            rows.sort(compareFindMatches);
            return { matches: rows, error: '' };
          }
          if (match[0].length === 0) matcher.lastIndex += 1;
        }
      }
    }
    rows.sort(compareFindMatches);
    return { matches: rows, error: '' };
  }, [
    filesSearchCommitted,
    matchCase,
    mode,
    regularExpression,
    searchableFiles,
    trimmedQuery,
    wholeWord
  ]);

  const matches = searchResult.matches;
  const findSummary = searchResult.error
    ? (isChinese ? `\u8868\u8fbe\u5f0f\u9519\u8bef\uff1a${searchResult.error}` : `Invalid expression: ${searchResult.error}`)
    : trimmedQuery
      ? (isChinese ? `${matches.length} \u4e2a\u7ed3\u679c` : `${matches.length} result(s)`)
      : '';

  useEffect(() => {
    setActiveMatchIndex(-1);
    setBookmarkedMatchKeys(new Set());
    setStatusMessage('');
  }, [matchCase, mode, query, regularExpression, scope, wholeWord, fileTypes, excludePatterns]);

  const revealMatch = (direction: 1 | -1): void => {
    if (!trimmedQuery) {
      setStatusMessage(isChinese ? '\u8bf7\u8f93\u5165\u67e5\u627e\u5185\u5bb9' : 'Enter text to find');
      return;
    }
    if (mode === 'find-in-files' && !filesSearchCommitted) {
      setFilesSearchCommitted(true);
      setStatusMessage(isChinese ? '\u8bf7\u518d\u6309\u4e00\u6b21\u67e5\u627e\u4e0b\u4e00\u4e2a' : 'Press Find Next again');
      return;
    }
    if (matches.length === 0) {
      setStatusMessage(isChinese ? '\u672a\u627e\u5230\u5339\u914d\u9879' : 'No matches found');
      return;
    }
    const effectiveDirection = searchUp ? -direction : direction;
    const nextIndex = activeMatchIndex < 0
      ? (effectiveDirection > 0 ? 0 : matches.length - 1)
      : (activeMatchIndex + effectiveDirection + matches.length) % matches.length;
    setActiveMatchIndex(nextIndex);
    const match = matches[nextIndex];
    void onSelectMatch(match.path, match.line, match.column);
    setStatusMessage(
      isChinese
        ? `\u5df2\u5b9a\u4f4d\u5230\u5339\u914d\u9879 ${nextIndex + 1}/${matches.length}`
        : `Found match ${nextIndex + 1}/${matches.length}`
    );
  };

  useEffect(() => {
    apiRef.current = { reveal: revealMatch };
    return () => {
      apiRef.current = null;
    };
  });

  useEffect(() => {
    const pending = pendingDirectionRef.current;
    if (pending === null) return;
    pendingDirectionRef.current = null;
    const timer = window.setTimeout(() => revealMatch(pending), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once when dialog mounts with pending direction
  }, []);

  const bookmarkAll = (): void => {
    if (matches.length === 0) return;
    setBookmarkedMatchKeys(new Set(matches.map((match) => `${match.path}:${match.line}:${match.column}`)));
    setStatusMessage(
      isChinese
        ? `\u5df2\u6807\u8bb0 ${matches.length} \u4e2a\u7ed3\u679c`
        : `${matches.length} result(s) bookmarked`
    );
  };

  const replaceCurrent = (): void => {
    if (matches.length === 0) return;
    const index = activeMatchIndex < 0 ? 0 : activeMatchIndex;
    onReplaceMatches([matches[index]], replacement);
    setActiveMatchIndex(-1);
    setStatusMessage(isChinese ? '\u5df2\u66ff\u6362 1 \u5904' : 'Replaced 1 match');
  };

  const replaceAll = (): void => {
    if (matches.length === 0) return;
    onReplaceMatches(matches, replacement);
    setActiveMatchIndex(-1);
    setStatusMessage(
      isChinese
        ? `\u5df2\u66ff\u6362 ${matches.length} \u5904`
        : `Replaced ${matches.length} match(es)`
    );
  };

  const runFindAll = (): void => {
    if (!trimmedQuery) {
      setStatusMessage(isChinese ? '\u8bf7\u8f93\u5165\u67e5\u627e\u5185\u5bb9' : 'Enter text to find');
      return;
    }
    setFilesSearchCommitted(true);
    setPublishFindAllPending(true);
    setStatusMessage(isChinese ? '\u6b63\u5728\u641c\u7d22...' : 'Searching...');
  };

  useEffect(() => {
    if (!publishFindAllPending || !filesSearchCommitted) return;
    if (searchResult.error) {
      setPublishFindAllPending(false);
      setStatusMessage(
        isChinese ? `\u8868\u8fbe\u5f0f\u9519\u8bef\uff1a${searchResult.error}` : `Invalid expression: ${searchResult.error}`
      );
      return;
    }
    onFindAllResults({
      query: trimmedQuery,
      matches,
      filesSearched: searchableFiles.length
    });
    setPublishFindAllPending(false);
    setStatusMessage(
      isChinese
        ? `\u5df2\u5199\u5165\u5e95\u90e8\u67e5\u627e\u9762\u677f\uff1a${matches.length} \u4e2a\u7ed3\u679c`
        : `Wrote ${matches.length} result(s) to Find panel`
    );
  }, [
    filesSearchCommitted,
    isChinese,
    matches,
    onFindAllResults,
    publishFindAllPending,
    searchableFiles.length,
    searchResult.error,
    trimmedQuery
  ]);

  return (
    <div className="find-dialog-overlay" role="presentation">
      <section
        className={`find-dialog find-dialog-${mode}`}
        role="dialog"
        aria-modal="false"
        aria-label={isChinese ? '\u67e5\u627e / \u66ff\u6362 / \u4ece\u6587\u4ef6\u4e2d\u67e5\u627e' : 'Find / Replace / Find in Files'}
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <strong>
            {isChinese ? '\u67e5\u627e / \u66ff\u6362 / \u4ece\u6587\u4ef6\u4e2d\u67e5\u627e' : 'Find / Replace / Find in Files'}
          </strong>
          <button type="button" title={isChinese ? '\u5173\u95ed' : 'Close'} onClick={onClose}>
            <X size={15} />
          </button>
        </header>
        <div className="find-dialog-tabs" role="tablist">
          {([
            ['replace', isChinese ? '\u66ff\u6362' : 'Replace'],
            ['find', isChinese ? '\u67e5\u627e' : 'Find'],
            ['find-in-files', isChinese ? '\u4ece\u6587\u4ef6\u4e2d\u67e5\u627e' : 'Find in Files']
          ] as Array<[FindDialogMode, string]>).map(([tabMode, label]) => (
            <button
              key={tabMode}
              type="button"
              role="tab"
              className={mode === tabMode ? 'active' : ''}
              aria-selected={mode === tabMode}
              onClick={() => onModeChange(tabMode)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className={`find-panel${mode === 'find-in-files' ? ' find-in-files' : ''}`}>
          <div className="find-dialog-main">
            <div className="find-dialog-fields">
              <label>
                <span>{isChinese ? '\u67e5\u627e\u5185\u5bb9' : 'Find what:'}</span>
                <input
                  autoFocus
                  value={query}
                  placeholder={isChinese ? '\u8f93\u5165\u67e5\u627e\u5185\u5bb9' : 'Enter text to find'}
                  onChange={(event) => {
                    setQuery(event.currentTarget.value);
                    setStatusMessage('');
                    if (mode === 'find-in-files') setFilesSearchCommitted(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      if (mode === 'find-in-files') {
                        runFindAll();
                      } else {
                        revealMatch(event.shiftKey ? -1 : 1);
                      }
                    }
                  }}
                />
              </label>
              {mode === 'replace' ? (
                <label>
                  <span>{isChinese ? '\u66ff\u6362\u4e3a' : 'Replace with:'}</span>
                  <input value={replacement} onChange={(event) => setReplacement(event.currentTarget.value)} />
                </label>
              ) : null}
              {mode === 'find-in-files' ? (
                <>
                  <label>
                    <span>{isChinese ? '\u67e5\u627e\u8303\u56f4' : 'Look in:'}</span>
                    <select
                      value={scope}
                      onChange={(event) => setScope(event.currentTarget.value as FindScope)}
                    >
                      <option value="project">{isChinese ? '\u5f53\u524d\u9879\u76ee' : 'Current Project'}</option>
                      <option value="folder">{isChinese ? '\u5f53\u524d\u6587\u4ef6\u5939' : 'Current File Folder'}</option>
                      <option value="current">{isChinese ? '\u5f53\u524d\u6587\u6863' : 'Current Document'}</option>
                    </select>
                  </label>
                  <label>
                    <span>{isChinese ? '\u6587\u4ef6\u7c7b\u578b' : 'File types:'}</span>
                    <input
                      value={fileTypes}
                      onChange={(event) => {
                        setFileTypes(event.currentTarget.value);
                        setFilesSearchCommitted(false);
                      }}
                    />
                  </label>
                  <label>
                    <span>{isChinese ? '\u6392\u9664' : 'Exclude:'}</span>
                    <input
                      value={excludePatterns}
                      onChange={(event) => {
                        setExcludePatterns(event.currentTarget.value);
                        setFilesSearchCommitted(false);
                      }}
                    />
                  </label>
                </>
              ) : null}
            </div>

            <fieldset className="find-options">
              <legend>{isChinese ? '\u67e5\u627e\u9009\u9879' : 'Find options'}</legend>
              <label>
                <input type="checkbox" checked={matchCase} onChange={(event) => setMatchCase(event.currentTarget.checked)} />
                {isChinese ? '\u533a\u5206\u5927\u5c0f\u5199' : 'Match case'}
              </label>
              <label>
                <input type="checkbox" checked={wholeWord} onChange={(event) => setWholeWord(event.currentTarget.checked)} />
                {isChinese ? '\u5168\u5b57\u5339\u914d' : 'Match whole word'}
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={regularExpression}
                  onChange={(event) => setRegularExpression(event.currentTarget.checked)}
                />
                {isChinese ? '\u4f7f\u7528\u6b63\u5219' : 'Regular expression'}
              </label>
              {mode !== 'find-in-files' ? (
                <div className="find-direction">
                  <span>{isChinese ? '\u65b9\u5411' : 'Direction'}</span>
                  <label>
                    <input type="radio" name="find-direction" checked={!searchUp} onChange={() => setSearchUp(false)} />
                    {isChinese ? '\u5411\u4e0b' : 'Down'}
                  </label>
                  <label>
                    <input type="radio" name="find-direction" checked={searchUp} onChange={() => setSearchUp(true)} />
                    {isChinese ? '\u5411\u4e0a' : 'Up'}
                  </label>
                </div>
              ) : null}
            </fieldset>
          </div>

          <div className="find-dialog-side-actions">
            {mode === 'find-in-files' ? (
              <button type="button" className="panel-inline-button find-all-button" disabled={!trimmedQuery} onClick={runFindAll}>
                {isChinese ? '\u5168\u90e8\u67e5\u627e' : 'Find All'}
              </button>
            ) : (
              <>
                <button type="button" className="panel-inline-button primary" disabled={!trimmedQuery} onClick={() => revealMatch(1)}>
                  {isChinese ? '\u4e0b\u4e00\u4e2a' : 'Find Next'}
                </button>
                <button type="button" className="panel-inline-button" disabled={!trimmedQuery} onClick={() => revealMatch(-1)}>
                  {isChinese ? '\u4e0a\u4e00\u4e2a' : 'Find Previous'}
                </button>
              </>
            )}
            {mode === 'replace' ? (
              <>
                <button type="button" className="panel-inline-button" disabled={matches.length === 0} onClick={replaceCurrent}>
                  {isChinese ? '\u66ff\u6362' : 'Replace'}
                </button>
                <button type="button" className="panel-inline-button" disabled={matches.length === 0} onClick={replaceAll}>
                  {isChinese ? '\u5168\u90e8\u66ff\u6362' : 'Replace All'}
                </button>
              </>
            ) : null}
            {mode !== 'find-in-files' ? (
              <button type="button" className="panel-inline-button" disabled={matches.length === 0} onClick={bookmarkAll}>
                {isChinese ? '\u6807\u8bb0\u5168\u90e8' : 'Bookmark All'}
              </button>
            ) : null}
            <button type="button" className="panel-inline-button" onClick={() => void onHelp()}>
              {isChinese ? '\u5e2e\u52a9' : 'Help'}
            </button>
            <button type="button" className="panel-inline-button" onClick={onClose}>
              {isChinese ? '\u5173\u95ed' : 'Cancel'}
            </button>
          </div>

          <div className="find-dialog-status">
            <span className="find-summary">{statusMessage || findSummary}</span>
          </div>

          {mode === 'find-in-files' ? (
            <div className="find-empty find-in-files-hint">
              {isChinese
                ? '\u70b9\u51fb\u300c\u5168\u90e8\u67e5\u627e\u300d\u540e\uff0c\u7ed3\u679c\u4f1a\u663e\u793a\u5728\u5e95\u90e8\u300c\u67e5\u627e\u300d\u9762\u677f\uff0c\u53ef\u53cc\u51fb\u8df3\u8f6c\u3002'
                : 'Click Find All to list matches in the bottom Find panel. Double-click a result to jump.'}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}

export function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compareFindMatches(
  left: FindMatch,
  right: FindMatch
): number {
  const leftPath = left.path.replace(/\\/g, '/').toLowerCase();
  const rightPath = right.path.replace(/\\/g, '/').toLowerCase();
  if (leftPath !== rightPath) return leftPath.localeCompare(rightPath);
  if (left.line !== right.line) return left.line - right.line;
  return left.column - right.column;
}

function parseGlobList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function matchesAnyGlob(path: string, baseName: string, patterns: string[]): boolean {
  return patterns.some((pattern) => {
    if (!pattern.includes('*') && !pattern.includes('?')) {
      return path.includes(pattern) || baseName === pattern;
    }
    const regex = new RegExp(
      `^${pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.')}$`,
      'i'
    );
    return regex.test(baseName) || regex.test(path);
  });
}
