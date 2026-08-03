import { useEffect, useState, type ReactElement } from 'react'

type BridgeResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string; diagnostics?: unknown } }

type BridgeAction = 'open' | 'location' | 'build' | 'flash' | 'reset' | 'auto'

const LABEL_TITLE = 'HK64S8x_C_IDE'
const LABEL_PLACEHOLDER = '\u8f93\u5165 .hkproj \u5de5\u7a0b\u8def\u5f84'
const LABEL_OPEN = '\u6253\u5f00\u5de5\u7a0b'
const LABEL_LOCATION = '\u6253\u5f00\u5de5\u7a0b\u4f4d\u7f6e'
const LABEL_BUILD = '\u7f16\u8bd1'
const LABEL_FLASH = '\u70e7\u5f55'
const LABEL_AUTO = '\u6253\u5f00+\u7f16\u8bd1+\u70e7\u5f55'
const LABEL_RESET = '\u590d\u4f4d'
const STATUS_READY = '\u5df2\u8fde\u63a5\u5230\u822a\u987a C IDE\u3002'
const STATUS_NEED_PROJECT = '\u8bf7\u5148\u751f\u6210\u6216\u8f93\u5165 .hkproj \u5de5\u7a0b\u8def\u5f84\u3002'
const STATUS_AUTO_OK = '\u5df2\u6253\u5f00\u3001\u7f16\u8bd1\u5e76\u53d1\u8d77\u70e7\u5f55\u3002'

function summarizeResult(action: BridgeAction, result: BridgeResult<unknown>): string {
  if (!result.ok) return `${action}: ${result.error.code} - ${result.error.message}`

  const value = result.value
  if (value && typeof value === 'object' && 'message' in value && typeof value.message === 'string') {
    return `${action}: ${value.message}`
  }
  return `${action}: completed`
}

export function HkIdeBridgeBar(): ReactElement | null {
  const bridge = typeof window !== 'undefined' ? window.hkIdeBridge : undefined
  const [projectPath, setProjectPath] = useState(bridge?.initialProjectPath ?? '')
  const [busyAction, setBusyAction] = useState<BridgeAction | null>(null)
  const [status, setStatus] = useState(bridge?.available ? STATUS_READY : '')

  useEffect(() => {
    if (!bridge?.available) return
    let canceled = false
    void bridge.getCurrentProject().then((result) => {
      if (canceled || !result.ok) return
      setProjectPath(result.value.projectPath)
    })
    return () => {
      canceled = true
    }
  }, [bridge])

  if (!bridge?.available) return null

  const runSingleAction = async (action: Exclude<BridgeAction, 'auto'>, target: string): Promise<BridgeResult<unknown>> => {
    return action === 'open'
      ? await bridge.openProject(target)
      : action === 'location'
        ? await bridge.showProjectLocation(target)
      : action === 'build'
        ? await bridge.buildProject(target)
        : action === 'flash'
          ? await bridge.programMtp(target)
          : await bridge.resetTarget(target)
  }

  const runAction = async (action: BridgeAction): Promise<void> => {
    const target = projectPath.trim()
    if (!target) {
      setStatus(STATUS_NEED_PROJECT)
      return
    }

    setBusyAction(action)
    try {
      if (action === 'auto') {
        const openResult = await runSingleAction('open', target)
        if (!openResult.ok) {
          setStatus(summarizeResult('open', openResult))
          return
        }

        const buildResult = await runSingleAction('build', target)
        if (!buildResult.ok) {
          setStatus(summarizeResult('build', buildResult))
          return
        }

        const flashResult = await runSingleAction('flash', target)
        setStatus(flashResult.ok ? STATUS_AUTO_OK : summarizeResult('flash', flashResult))
        return
      }

      const result = await runSingleAction(action, target)
      setStatus(summarizeResult(action, result))
    } catch (error) {
      setStatus(`${action}: ${error instanceof Error ? error.message : 'failed'}`)
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <div className="sticky top-0 z-[70] flex min-h-[42px] items-center gap-2 border-b border-ds-border bg-ds-card px-3 text-[12px] text-ds-fg shadow-sm">
      <span className="font-semibold text-ds-fg">{LABEL_TITLE}</span>
      <input
        className="min-w-0 flex-1 rounded border border-ds-border bg-ds-main px-2 py-1 text-[12px] text-ds-fg outline-none focus:border-accent"
        value={projectPath}
        placeholder={LABEL_PLACEHOLDER}
        onChange={(event) => setProjectPath(event.currentTarget.value)}
      />
      <button className="rounded border border-ds-border px-2 py-1 hover:bg-ds-hover disabled:opacity-60" disabled={busyAction !== null} onClick={() => void runAction('open')}>{LABEL_OPEN}</button>
      <button className="rounded border border-ds-border px-2 py-1 hover:bg-ds-hover disabled:opacity-60" disabled={busyAction !== null} onClick={() => void runAction('location')}>{LABEL_LOCATION}</button>
      <button className="rounded border border-ds-border px-2 py-1 hover:bg-ds-hover disabled:opacity-60" disabled={busyAction !== null} onClick={() => void runAction('build')}>{LABEL_BUILD}</button>
      <button className="rounded border border-ds-border px-2 py-1 hover:bg-ds-hover disabled:opacity-60" disabled={busyAction !== null} onClick={() => void runAction('flash')}>{LABEL_FLASH}</button>
      <button className="rounded border border-ds-border px-2 py-1 hover:bg-ds-hover disabled:opacity-60" disabled={busyAction !== null} onClick={() => void runAction('auto')}>{LABEL_AUTO}</button>
      <button className="rounded border border-ds-border px-2 py-1 hover:bg-ds-hover disabled:opacity-60" disabled={busyAction !== null} onClick={() => void runAction('reset')}>{LABEL_RESET}</button>
      <span className="max-w-[280px] truncate text-ds-muted">{busyAction ? `${busyAction}...` : status}</span>
    </div>
  )
}
