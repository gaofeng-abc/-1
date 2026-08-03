/**
 * IDE-hosted Kun bootstrap: registers Kun IPC/SSE against the parent IDE
 * Electron process and manages the Kun HTTP runtime child — without creating
 * a nested Electron GUI or tray.
 */
import { Notification, app, ipcMain, type BrowserWindow } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import {
  getActiveAgentApiKey,
  getKunRuntimeSettings,
  type AppSettingsPatch,
  type AppSettingsV1
} from '../shared/app-settings'
import type {
  GuiUpdateChannel,
  GuiUpdateDownloadResult,
  GuiUpdateInfo,
  GuiUpdateInstallResult,
  GuiUpdateState
} from '../shared/gui-update'
import type {
  ClawImInstallPollResult,
  ClawImInstallQrResult,
  RuntimeRequestResult,
  SystemNotificationResult,
  TurnCompleteNotificationPayload,
  UpstreamModelsResult
} from '../shared/kun-gui-api'
import { registerAppIpcHandlers } from './ipc/register-app-ipc-handlers'
import { registerRuntimeSseIpc } from './runtime-sse-ipc'
import { JsonSettingsStore } from './settings-store'
import {
  getRuntimeBaseUrlForSettings,
  kunRuntimeAdapter,
  runtimeRequestViaHost
} from './runtime/kun-adapter'
import { resolveLogDirectory } from './main-paths'
import { configureLogger, logError as writeLogError, logWarn } from './logger'
import { isKunHealthResponseBody } from './kun-health'
import { existsSync } from 'node:fs'

export type KunIdeHostOptions = {
  kunRoot: string
  getKunWindow: () => BrowserWindow | null
  logError?: (category: string, message: string, detail?: unknown) => void
}

export type KunIdeHostHandle = {
  store: JsonSettingsStore
  ensureRuntime: (settings: AppSettingsV1) => Promise<AppSettingsV1>
  stop: () => Promise<void>
}

let bootstrapped = false

export async function bootstrapKunIdeHost(options: KunIdeHostOptions): Promise<KunIdeHostHandle> {
  if (bootstrapped) {
    throw new Error('Kun IDE host was already bootstrapped in this process.')
  }
  bootstrapped = true

  const kunRoot = options.kunRoot
  if (!existsSync(join(kunRoot, 'out', 'renderer', 'index.html'))) {
    throw new Error(`Kun renderer is missing under ${kunRoot}`)
  }

  process.env.HK_KUN_APP_ROOT = kunRoot
  process.env.HK_IDE_INTEGRATION = '1'

  const userDataPath = join(app.getPath('userData'), 'kun-gui')
  mkdirSync(userDataPath, { recursive: true })

  const store = new JsonSettingsStore(userDataPath)
  let settings = await store.load()

  const serveEntry = join(kunRoot, 'kun', 'dist', 'cli', 'serve-entry.js')
  const runtime = getKunRuntimeSettings(settings)
  const patch: AppSettingsPatch = {
    agents: {
      kun: {
        ...(runtime.binaryPath.trim() ? {} : { binaryPath: serveEntry }),
        autoStart: true
      }
    }
  }
  if (!runtime.binaryPath.trim() || !runtime.autoStart) {
    settings = await store.patch(patch)
  }
  if (!getKunRuntimeSettings(settings).runtimeToken.trim()) {
    settings = await store.patch({
      agents: { kun: { runtimeToken: randomBytes(32).toString('base64url') } }
    })
  }

  configureLogger({
    dir: resolveLogDirectory({ getPath: () => userDataPath }),
    enabled: settings.log.enabled,
    retentionDays: settings.log.retentionDays
  })

  const logError =
    options.logError ??
    ((category: string, message: string, detail?: unknown) => {
      console.error(`[kun-ide-host:${category}] ${message}`, detail ?? '')
      writeLogError(category, message, detail)
    })

  let ensurePromise: Promise<AppSettingsV1> | null = null

  async function ensureRuntime(input: AppSettingsV1): Promise<AppSettingsV1> {
    if (ensurePromise) return ensurePromise
    ensurePromise = ensureRuntimeOnce(input).finally(() => {
      ensurePromise = null
    })
    return ensurePromise
  }

  async function ensureRuntimeOnce(input: AppSettingsV1): Promise<AppSettingsV1> {
    let current = input
    const token = getKunRuntimeSettings(current).runtimeToken.trim()
    if (!token) {
      current = await store.patch({
        agents: { kun: { runtimeToken: randomBytes(32).toString('base64url') } }
      })
    }

    if (await waitForKunHealth(current, 1500)) {
      return current
    }

    if (!getActiveAgentApiKey(current) && !process.env.DEEPSEEK_API_KEY?.trim()) {
      // Still allow the shell to open; chat actions will fail with a clear error.
      logWarn('ide-host', 'Kun runtime not started: API key is not configured.')
      return current
    }

    await kunRuntimeAdapter.ensureRunning(current)
    const ready = await waitForKunHealth(current, 20_000)
    if (!ready) {
      throw new Error('Kun local runtime failed to become healthy.')
    }
    return store.load()
  }

  async function runtimeRequest(
    path: string,
    method?: string,
    body?: string
  ): Promise<RuntimeRequestResult> {
    const loaded = await store.load()
    try {
      return await runtimeRequestViaHost(loaded, path, { method, body }, ensureRuntime)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      logError('runtime-request', `HTTP request to ${path} failed`, { message })
      return { ok: false, status: 0, body: message }
    }
  }

  async function applySettingsPatch(partial: AppSettingsPatch): Promise<AppSettingsV1> {
    return store.patch(partial)
  }

  async function saveSettingsPatch(partial: AppSettingsPatch): Promise<AppSettingsV1> {
    return store.patch(partial)
  }

  async function restartRuntime(): Promise<void> {
    await kunRuntimeAdapter.stopAndWait()
    const loaded = await store.load()
    await ensureRuntime(loaded)
  }

  async function fetchUpstreamModels(): Promise<UpstreamModelsResult> {
    return { ok: false, message: 'Upstream model listing is not available in IDE-hosted Kun.' }
  }

  const unavailableInstall = async (
    message: string
  ): Promise<ClawImInstallQrResult | ClawImInstallPollResult> => ({
    ok: false,
    message
  })

  registerAppIpcHandlers({
    store,
    getMainWindow: options.getKunWindow,
    applySettingsPatch,
    saveSettingsPatch,
    runtimeRequest,
    restartRuntime,
    fetchUpstreamModels,
    getClawRuntime: () => null,
    getScheduleRuntime: () => null,
    getWorkflowRuntime: () => null,
    startFeishuInstallQrcode: async () =>
      unavailableInstall('Feishu install is not available in IDE-hosted Kun.') as Promise<ClawImInstallQrResult>,
    pollFeishuInstall: async () =>
      unavailableInstall('Feishu install is not available in IDE-hosted Kun.') as Promise<ClawImInstallPollResult>,
    startWeixinInstallQrcode: async () =>
      unavailableInstall('Weixin install is not available in IDE-hosted Kun.') as Promise<ClawImInstallQrResult>,
    pollWeixinInstall: async () =>
      unavailableInstall('Weixin install is not available in IDE-hosted Kun.') as Promise<ClawImInstallPollResult>,
    resolveKunConfigPath: () => join(userDataPath, 'mcp.json'),
    showTurnCompleteNotification: async (payload: TurnCompleteNotificationPayload) =>
      showNotification(payload.title || 'Kun', payload.body || ''),
    getAppVersion: () => app.getVersion(),
    readGuiUpdateState: async (): Promise<GuiUpdateState> => ({ status: 'idle' }),
    loadGuiUpdaterModule: async () => createNoopGuiUpdaterModule(),
    resolveLogDirectory: () => resolveLogDirectory({ getPath: () => userDataPath }),
    logError
  })

  registerRuntimeSseIpc({
    ipcMain,
    store,
    ensureRuntime,
    logError
  })

  void ensureRuntime(settings).catch((error) => {
    logWarn('ide-host', 'Background Kun runtime prewarm failed', {
      message: error instanceof Error ? error.message : String(error)
    })
  })

  return {
    store,
    ensureRuntime,
    stop: async () => {
      await kunRuntimeAdapter.stopAndWait()
      bootstrapped = false
    }
  }
}

async function waitForKunHealth(settings: AppSettingsV1, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  const base = getRuntimeBaseUrlForSettings(settings)
  const token = getKunRuntimeSettings(settings).runtimeToken.trim()
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/health`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        signal: AbortSignal.timeout(1500)
      })
      if (response.ok) {
        const body = await response.text()
        if (isKunHealthResponseBody(body)) return true
      }
    } catch {
      // keep polling
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

function showNotification(title: string, body: string): SystemNotificationResult {
  try {
    if (!Notification.isSupported()) {
      return { ok: false, message: 'Notifications are not supported.' }
    }
    new Notification({ title, body }).show()
    return { ok: true, shown: true }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

function createNoopGuiUpdaterModule() {
  const disabledUpdateResult = () => ({
    ok: false as const,
    currentVersion: app.getVersion(),
    message: 'GUI updater is disabled in IDE host.'
  })

  return {
    setGuiUpdateChannel: (_channel: GuiUpdateChannel): void => undefined,
    initializeGuiUpdater: () => undefined,
    checkForGuiUpdates: async () => null,
    checkGuiUpdate: async (_channel?: GuiUpdateChannel): Promise<GuiUpdateInfo> => disabledUpdateResult(),
    downloadGuiUpdate: async (_channel?: GuiUpdateChannel): Promise<GuiUpdateDownloadResult> => disabledUpdateResult(),
    installGuiUpdate: async (): Promise<GuiUpdateInstallResult> => disabledUpdateResult(),
    quitAndInstallGuiUpdate: async () => disabledUpdateResult(),
    showPostUpdateReleaseNotes: async () => undefined,
    getGuiUpdateState: (): GuiUpdateState => ({ status: 'idle' })
  }
}
