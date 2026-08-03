import type { KunGuiApi } from '../shared/kun-gui-api'

export type * from '../shared/kun-gui-api'

type HkIdeBridgeResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: string; message: string; diagnostics?: unknown } }

interface HkIdeBridgeApi {
  available: boolean
  initialProjectPath: string
  getCurrentProject: () => Promise<HkIdeBridgeResult<{ projectPath: string }>>
  openProject: (projectPath: string) => Promise<HkIdeBridgeResult<unknown>>
  showProjectLocation: (projectPath: string) => Promise<HkIdeBridgeResult<unknown>>
  buildProject: (projectPath: string) => Promise<HkIdeBridgeResult<unknown>>
  programMtp: (projectPath: string) => Promise<HkIdeBridgeResult<unknown>>
  programOffline: (projectPath: string) => Promise<HkIdeBridgeResult<unknown>>
  resetTarget: (projectPath: string) => Promise<HkIdeBridgeResult<unknown>>
}

declare global {
  interface Window {
    kunGui: KunGuiApi
    hkIdeBridge?: HkIdeBridgeApi
  }
}
