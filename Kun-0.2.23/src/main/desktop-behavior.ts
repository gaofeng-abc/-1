import { app } from 'electron'
import type { AppSettingsV1 } from '../shared/app-settings'
import { logWarn } from './logger'

export const HIDDEN_START_ARG = '--hidden'
export const HK_IDE_PREWARM_HIDDEN_ENV = 'HK_IDE_PREWARM_HIDDEN'

export function shouldShowImmediatelyForHkIde(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  // Hidden IDE prewarm must never steal focus / cover the IDE shell.
  if (env[HK_IDE_PREWARM_HIDDEN_ENV] === '1') return false
  return env.HK_IDE_INTEGRATION === '1' || env.HK_IDE_FULLSCREEN === '1'
}

export function resolveHkIdeWindowBounds(
  env: NodeJS.ProcessEnv = process.env
): { width: number; height: number; x?: number; y?: number } | null {
  const width = parsePositiveInteger(env.HK_IDE_WINDOW_WIDTH)
  const height = parsePositiveInteger(env.HK_IDE_WINDOW_HEIGHT)
  if (width < 960 || height < 640) return null

  const x = parseOptionalInteger(env.HK_IDE_WINDOW_X)
  const y = parseOptionalInteger(env.HK_IDE_WINDOW_Y)
  return {
    width,
    height,
    ...(typeof x === 'number' ? { x } : {}),
    ...(typeof y === 'number' ? { y } : {})
  }
}

export function shouldMaximizeForHkIde(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  return env.HK_IDE_FULLSCREEN === '1'
}

function parsePositiveInteger(value: string | undefined): number {
  if (!value) return 0
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

function parseOptionalInteger(value: string | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : undefined
}

export function shouldStartHidden(
  settings: AppSettingsV1,
  platform = process.platform,
  argv: readonly string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (env[HK_IDE_PREWARM_HIDDEN_ENV] === '1') return true
  return (
    platform === 'win32' &&
    settings.appBehavior.openAtLogin &&
    settings.appBehavior.startMinimized &&
    argv.includes(HIDDEN_START_ARG)
  )
}

export function syncLoginItemSettings(
  settings: AppSettingsV1,
  platform = process.platform
): void {
  if (platform !== 'win32' && platform !== 'darwin') return
  const behavior = settings.appBehavior
  try {
    app.setLoginItemSettings({
      openAtLogin: behavior.openAtLogin,
      args:
        platform === 'win32' && behavior.openAtLogin && behavior.startMinimized
          ? [HIDDEN_START_ARG]
          : []
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.warn('[kun-gui] failed to update login item settings:', error)
    logWarn('desktop-behavior', 'Failed to update login item settings.', { message })
  }
}
