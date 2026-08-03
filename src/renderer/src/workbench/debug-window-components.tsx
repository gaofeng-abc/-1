import { useMemo, useState, type Dispatch, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { WorkbenchAction, WorkbenchState, BuildSourceMapInfo } from './workbench-state';
import {
  buildCodeWordRows,
  buildDebugVariableRows,
  buildMemoryHexRows,
  buildRegisterTreeRows,
  buildWatchRows,
  collectDebugVariableSymbols,
  formatHexWord,
  formatMemoryDumpAddress,
  formatMemoryHexLine,
  normalizeWatchExpression,
  parseMemoryAddressInput,
  type DebugSfrRegister,
  type MemoryRegionId
} from './debug-windows-model';

export function RegistersWindow({
  state,
  registers
}: {
  state: WorkbenchState;
  registers: DebugSfrRegister[];
}): JSX.Element {
  const [selectedAddress, setSelectedAddress] = useState<number | null>(null);
  const rows = useMemo(
    () => buildRegisterTreeRows(registers, state.debugSfrBytes, state.debugPreviousSfrBytes),
    [registers, state.debugSfrBytes, state.debugPreviousSfrBytes]
  );
  return (
    <div className="keil-debug-window register-tree">
      <div className="keil-debug-header register-tree-header">
        <span>Property</span>
        <span>Value</span>
      </div>
      <div className="keil-debug-body register-tree-body">
        {rows.length === 0 ? (
          <div className="keil-debug-empty">No SFR registers</div>
        ) : (
          rows.map((row) => (
            <button
              type="button"
              key={`${row.addressInt}:${row.name}`}
              className={`register-tree-row${selectedAddress === row.addressInt ? ' selected' : ''}${row.changed ? ' changed' : ''}`}
              onClick={() => setSelectedAddress(row.addressInt)}
              title={row.property}
            >
              <code>{row.property}</code>
              <code>{row.value}</code>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

export function MemoryWindow({
  state,
  dispatch
}: {
  state: WorkbenchState;
  dispatch: Dispatch<WorkbenchAction>;
}): JSX.Element {
  const regionBase = 0x80;
  const viewBase = parseMemoryAddressInput(state.memoryAddressInput, regionBase);
  const rows = buildMemoryHexRows({
    bytes: state.debugSramBytes,
    previousBytes: state.debugPreviousSramBytes,
    regionBase,
    viewBase: Number.isFinite(viewBase) ? viewBase : regionBase,
    maxRows: 16
  });
  const isChinese = state.interfaceSettings.language === 'zh-CN';

  return (
    <div className="keil-debug-window memory-window">
      <div className="memory-window-toolbar">
        <label>
          Address:
          <input
            value={state.memoryAddressInput}
            spellCheck={false}
            onChange={(event) =>
              dispatch({ type: 'memory-address-input-changed', value: event.currentTarget.value })}
            onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') {
                dispatch({ type: 'memory-address-applied' });
              }
            }}
          />
        </label>
        <button
          type="button"
          className={`memory-lock-button${state.memoryAddressLocked ? ' active' : ''}`}
          aria-pressed={state.memoryAddressLocked}
          title={isChinese ? '\u9501\u5b9a\u5730\u5740' : 'Lock address'}
          onClick={() => dispatch({ type: 'memory-address-lock-toggled' })}
        >
          Lock
        </button>
      </div>
      <div className="keil-debug-body memory-window-body">
        {rows.length === 0 ? (
          <div className="keil-debug-empty">No snapshot</div>
        ) : (
          rows.map((row) => (
            <div className="memory-hex-row" key={row.address} title={formatMemoryHexLine(row)}>
              <code className="memory-hex-address">{formatMemoryDumpAddress(row.address)}:</code>
              <code className="memory-hex-bytes">
                {row.bytes.map((value, index) => (
                  <span key={`${row.address}:${index}`} className={row.changedFlags[index] ? 'changed' : ''}>
                    {(value & 0xff).toString(16).toUpperCase().padStart(2, '0')}
                  </span>
                ))}
              </code>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function CodeWindow({
  state,
  dispatch
}: {
  state: WorkbenchState;
  dispatch: Dispatch<WorkbenchAction>;
}): JSX.Element {
  const codeBytes = getDebugCodeBytes(state.buildSourceMap);
  const viewAddress = parseMemoryAddressInput(state.codeAddressInput, 0x0000);
  const rows = buildCodeWordRows({ bytes: codeBytes, viewAddress, maxRows: 16 });
  const isChinese = state.interfaceSettings.language === 'zh-CN';

  return (
    <div className="keil-debug-window code-window">
      <div className="memory-window-toolbar">
        <label>
          Address:
          <input
            value={state.codeAddressInput}
            spellCheck={false}
            onChange={(event) => dispatch({ type: 'code-address-input-changed', value: event.currentTarget.value })}
            onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') dispatch({ type: 'code-address-applied' });
            }}
          />
        </label>
        <button
          type="button"
          className={`memory-lock-button${state.codeAddressLocked ? ' active' : ''}`}
          aria-pressed={state.codeAddressLocked}
          title={isChinese ? '\u9501\u5b9a\u5730\u5740' : 'Lock address'}
          onClick={() => dispatch({ type: 'code-address-lock-toggled' })}
        >
          Lock
        </button>
      </div>
      <div className="keil-debug-body code-window-body">
        {rows.length === 0 ? (
          <div className="keil-debug-empty">
            {isChinese ? '\u5148\u7f16\u8bd1\u9879\u76ee\u4ee5\u67e5\u770b\u7a0b\u5e8f\u4ee3\u7801' : 'Build the project to view program code'}
          </div>
        ) : (
          rows.map((row) => (
            <div className="code-word-row" key={row.address}>
              <code className="memory-hex-address">{formatHexWord(row.address)}:</code>
              <code className="code-word-values">
                {row.words.map((word, index) => (
                  <span key={`${row.address}:${index}`}>{word.toString(16).toUpperCase().padStart(4, '0')}</span>
                ))}
              </code>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function WatchWindow({
  state,
  dispatch,
  registers
}: {
  state: WorkbenchState;
  dispatch: Dispatch<WorkbenchAction>;
  registers: DebugSfrRegister[];
}): JSX.Element {
  const [draft, setDraft] = useState('');
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const rows = useMemo(
    () =>
      buildWatchRows(state.watchExpressions, {
        registers,
        sfrBytes: state.debugSfrBytes,
        cursorAddress: state.debugCursorAddress,
        enableRegisterWatch: state.project.debug.enableRegisterWatch
      }),
    [
      registers,
      state.watchExpressions,
      state.debugSfrBytes,
      state.debugCursorAddress,
      state.project.debug.enableRegisterWatch
    ]
  );
  const variableSymbols = useMemo(
    () => collectDebugVariableSymbols(state.buildSourceMap),
    [state.buildSourceMap]
  );
  const variableRows = useMemo(
    () => buildDebugVariableRows({
      symbols: variableSymbols,
      sfrBytes: state.debugSfrBytes,
      sramBytes: state.debugSramBytes,
      previousSfrBytes: state.debugPreviousSfrBytes,
      previousSramBytes: state.debugPreviousSramBytes
    }),
    [
      state.debugPreviousSfrBytes,
      state.debugPreviousSramBytes,
      state.debugSfrBytes,
      state.debugSramBytes,
      variableSymbols
    ]
  );

  const isChinese = state.interfaceSettings.language === 'zh-CN';
  const commitDraft = (): void => {
    const expression = normalizeWatchExpression(draft);
    if (!expression) return;
    dispatch({ type: 'watch-expression-added', expression });
    setDraft('');
  };

  return (
    <div className="keil-debug-window watch-window">
      <div className="keil-debug-header watch-window-header">
        <span>Name</span>
        <span>Value</span>
        <span>Type</span>
      </div>
      <div className="keil-debug-body watch-window-body">
        {variableRows.map((row) => (
          <div
            key={`variable:${row.name}:${row.addressInt}`}
            className={`watch-row variable-row${row.changed ? ' changed' : ''}${row.known ? '' : ' unknown'}`}
            title={`0x${row.addressInt.toString(16).toUpperCase().padStart(2, '0')}`}
          >
            <code>{row.name}</code>
            <code>{row.value}</code>
            <code>{row.type}</code>
          </div>
        ))}
        {rows.map((row, index) => (
            <button
              type="button"
              key={`${row.name}:${index}`}
              className={`watch-row${selectedIndex === index ? ' selected' : ''}${row.known ? '' : ' unknown'}`}
              onClick={() => setSelectedIndex(index)}
              onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) => {
                if (event.key === 'Delete' || event.key === 'Backspace') {
                  dispatch({ type: 'watch-expression-removed', index });
                }
              }}
            >
              <code>{row.name}</code>
              <code>{row.value}</code>
              <code>{row.type}</code>
            </button>
          ))}
        <div className="watch-entry-row">
          <input
            value={draft}
            placeholder="<Enter expression>"
            aria-label={isChinese ? '\u65b0\u5efa\u53d8\u91cf\u8868\u8fbe\u5f0f' : 'New watch expression'}
            spellCheck={false}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitDraft();
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}

function getDebugCodeBytes(sourceMap: BuildSourceMapInfo[]): number[] {
  return [...sourceMap]
    .sort((left, right) => (left.address & 0xffff) - (right.address & 0xffff))
    .flatMap((entry) => entry.machineBytes.map((value) => value & 0xff));
}

export type { MemoryRegionId };
