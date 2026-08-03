export type HkIdeSettingsCategory =
  | 'general'
  | 'providers'
  | 'write'
  | 'design'
  | 'mediaGeneration'
  | 'speechToText'
  | 'agents'
  | 'archives'
  | 'permissions'
  | 'worktree'
  | 'memory'
  | 'shortcuts'
  | 'easterEgg'
  | 'claw'
  | 'updates'
  | 'debug'
  | 'terminal'

export type HkIdeActiveView = 'chat' | 'write' | 'claw' | 'schedule' | 'workflow' | 'subagents'

export type HkIdeSettingsNavItem = {
  id: HkIdeSettingsCategory
  icon: HkIdeSettingsCategory
  labelKey: string
}

/** Settings categories available when running inside HK IDE. */
export const HK_IDE_SETTINGS_CATEGORY_IDS: HkIdeSettingsCategory[] = [
  'general',
  'providers',
  'archives',
  'memory',
  'updates'
]

/** Categories folded into the General page when running inside HK IDE. */
export const HK_IDE_GENERAL_NESTED_CATEGORY_IDS: HkIdeSettingsCategory[] = []

export const SETTINGS_NAV_ITEMS: HkIdeSettingsNavItem[] = [
  { id: 'general', icon: 'general', labelKey: 'general' },
  { id: 'providers', icon: 'providers', labelKey: 'providers' },
  { id: 'write', icon: 'write', labelKey: 'write' },
  { id: 'design', icon: 'design', labelKey: 'design' },
  { id: 'mediaGeneration', icon: 'mediaGeneration', labelKey: 'mediaGeneration' },
  { id: 'speechToText', icon: 'speechToText', labelKey: 'speechToText' },
  { id: 'agents', icon: 'agents', labelKey: 'agents' },
  { id: 'archives', icon: 'archives', labelKey: 'archives' },
  { id: 'worktree', icon: 'worktree', labelKey: 'worktree' },
  { id: 'memory', icon: 'memory', labelKey: 'memory' },
  { id: 'shortcuts', icon: 'shortcuts', labelKey: 'keyboardShortcuts' },
  { id: 'easterEgg', icon: 'easterEgg', labelKey: 'easterEgg' },
  { id: 'updates', icon: 'updates', labelKey: 'updates' },
  { id: 'claw', icon: 'claw', labelKey: 'claw' },
  { id: 'terminal', icon: 'terminal', labelKey: 'terminal' },
  { id: 'debug', icon: 'debug', labelKey: 'debug' }
]

const HK_IDE_SETTINGS_NAV_ITEMS: HkIdeSettingsNavItem[] = SETTINGS_NAV_ITEMS.filter((item) =>
  HK_IDE_SETTINGS_CATEGORY_IDS.includes(item.id)
)

export function isHkIdeIntegrationMode(): boolean {
  return typeof window !== 'undefined' && Boolean(window.hkIdeBridge)
}

export function resolveHkIdeActiveView<T extends HkIdeActiveView>(
  activeView: T,
  hkIdeMode = isHkIdeIntegrationMode()
): HkIdeActiveView {
  return hkIdeMode ? 'chat' : activeView
}

export function getHkIdeSettingsCategories(
  hkIdeMode = isHkIdeIntegrationMode()
): HkIdeSettingsNavItem[] {
  if (!hkIdeMode) return SETTINGS_NAV_ITEMS
  return HK_IDE_SETTINGS_NAV_ITEMS
}

export function isHkIdeSettingsCategoryAllowed(
  category: HkIdeSettingsCategory,
  hkIdeMode = isHkIdeIntegrationMode()
): boolean {
  return !hkIdeMode || HK_IDE_SETTINGS_CATEGORY_IDS.includes(category)
}

export function isHkIdeGeneralNestedCategory(
  category: HkIdeSettingsCategory,
  hkIdeMode = isHkIdeIntegrationMode()
): boolean {
  return hkIdeMode && HK_IDE_GENERAL_NESTED_CATEGORY_IDS.includes(category)
}

export function normalizeHkIdeSettingsCategory(
  category: HkIdeSettingsCategory,
  hkIdeMode = isHkIdeIntegrationMode()
): HkIdeSettingsCategory {
  if (!hkIdeMode) return category
  if (isHkIdeGeneralNestedCategory(category, hkIdeMode)) return 'general'
  return isHkIdeSettingsCategoryAllowed(category, hkIdeMode) ? category : 'general'
}
