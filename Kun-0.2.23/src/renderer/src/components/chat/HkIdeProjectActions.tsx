import { useEffect, useState, type ReactElement } from 'react'
import { FolderOpen, Loader2, MonitorUp } from 'lucide-react'

type BridgeAction = 'open' | 'location'

const LABEL_OPEN = '\u6253\u5f00\u5de5\u7a0b'
const LABEL_LOCATION = '\u6253\u5f00\u5de5\u7a0b\u4f4d\u7f6e'
const STATUS_NEED_PROJECT = '\u6b63\u5728\u8bfb\u53d6\u521a\u751f\u6210\u7684\u5de5\u7a0b\u2026'
const STATUS_BRIDGE_FAILED = '\u65e0\u6cd5\u8fde\u63a5 C \u4ee3\u7801\u7f16\u8bd1\u5668\uff0c\u8bf7\u786e\u8ba4\u4e3b\u7a0b\u5e8f\u4ecd\u5728\u8fd0\u884c\u3002'

function isProjectPath(value: string): boolean {
  return value.trim().toLowerCase().endsWith('.hkproj')
}

export function resolveHkIdeProjectPath(initialPath: string, currentPath: string): string {
  if (isProjectPath(currentPath)) return currentPath.trim()
  return isProjectPath(initialPath) ? initialPath.trim() : ''
}

function resultMessage(
  action: BridgeAction,
  result: Awaited<ReturnType<NonNullable<Window['hkIdeBridge']>['openProject']>>
): string {
  if (!result.ok) return result.error.message
  return action === 'open'
    ? '\u5de5\u7a0b\u5df2\u5728 C \u4ee3\u7801\u7f16\u8bd1\u5668\u4e2d\u6253\u5f00\u3002'
    : '\u5df2\u6253\u5f00\u5de5\u7a0b\u6240\u5728\u6587\u4ef6\u5939\u3002'
}

/**
 * Result actions exposed by the standalone Kun window after it creates C code
 * or updates files in the active HK IDE project.
 */
export function HkIdeProjectActions(): ReactElement | null {
  const bridge = typeof window !== 'undefined' ? window.hkIdeBridge : undefined
  const [projectPath, setProjectPath] = useState(() => bridge?.initialProjectPath?.trim() ?? '')
  const [busyAction, setBusyAction] = useState<BridgeAction | null>(null)
  const [status, setStatus] = useState('')
  const hasProject = isProjectPath(projectPath)

  useEffect(() => {
    if (!bridge?.available) return
    let disposed = false
    void bridge.getCurrentProject().then((result) => {
      if (!disposed && result.ok) {
        setProjectPath((current) => resolveHkIdeProjectPath(current, result.value.projectPath))
      }
    }).catch(() => undefined)
    return () => {
      disposed = true
    }
  }, [bridge])

  if (!bridge?.available) return null

  const runAction = async (action: BridgeAction): Promise<void> => {
    setStatus('')
    setBusyAction(action)
    try {
      const current = await bridge.getCurrentProject()
      const target = current.ok
        ? resolveHkIdeProjectPath(projectPath, current.value.projectPath)
        : projectPath

      if (!isProjectPath(target)) {
        setStatus(STATUS_NEED_PROJECT)
        return
      }

      const result = action === 'open'
        ? await bridge.openProject(target)
        : await bridge.showProjectLocation(target)
      setStatus(resultMessage(action, result))
    } catch {
      setStatus(STATUS_BRIDGE_FAILED)
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <div className="flex min-w-0 flex-col items-start gap-2 border-t border-ds-border-muted/70 pt-3">
      <div className="flex min-w-0 flex-wrap gap-2">
        <button
          type="button"
          disabled={busyAction !== null || !hasProject}
          onClick={() => void runAction('open')}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-accent/35 bg-accent/10 px-2.5 py-1.5 text-[12.5px] font-medium text-accent transition hover:bg-accent/15 disabled:cursor-wait disabled:opacity-60"
        >
          {busyAction === 'open' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MonitorUp className="h-3.5 w-3.5" />}
          <span>{LABEL_OPEN}</span>
        </button>
        <button
          type="button"
          disabled={busyAction !== null || !hasProject}
          onClick={() => void runAction('location')}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-ds-border bg-ds-card px-2.5 py-1.5 text-[12.5px] font-medium text-ds-ink transition hover:bg-ds-hover disabled:cursor-wait disabled:opacity-60"
        >
          {busyAction === 'location' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FolderOpen className="h-3.5 w-3.5" />}
          <span>{LABEL_LOCATION}</span>
        </button>
      </div>
      {status || !hasProject ? <p className="text-[12px] text-ds-muted" role="status">{status || STATUS_NEED_PROJECT}</p> : null}
    </div>
  )
}
