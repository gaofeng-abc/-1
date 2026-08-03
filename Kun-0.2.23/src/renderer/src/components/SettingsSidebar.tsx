import type { Dispatch, ReactElement, SetStateAction } from 'react'
import { Archive, AudioLines, Bot, BrainCircuit, GitBranch, Bug, ChevronLeft, Globe, Keyboard, Mic, Palette, PencilLine, RefreshCw, ServerCog, Settings, ShieldCheck, Smartphone, Sparkles, TerminalSquare } from 'lucide-react'
import { getHkIdeSettingsCategories, type HkIdeSettingsCategory } from '../lib/hk-ide-integration'

type SettingsCategory = HkIdeSettingsCategory

export function SettingsSidebar({
  category,
  goBack,
  setCategory,
  t
}: {
  category: SettingsCategory
  goBack: () => void
  setCategory: Dispatch<SetStateAction<SettingsCategory>>
  t: (key: string) => string
}): ReactElement {
  const navItems = getHkIdeSettingsCategories()
  const iconMap: Record<SettingsCategory, ReactElement> = {
    general: <Globe className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    providers: <ServerCog className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    write: <PencilLine className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    design: <Palette className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    mediaGeneration: <AudioLines className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    speechToText: <Mic className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    agents: <Bot className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    archives: <Archive className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    permissions: <ShieldCheck className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    worktree: <GitBranch className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    memory: <BrainCircuit className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    shortcuts: <Keyboard className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    easterEgg: <Sparkles className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    claw: <Smartphone className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    updates: <RefreshCw className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    debug: <Bug className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />,
    terminal: <TerminalSquare className="h-4 w-4 shrink-0 opacity-70" strokeWidth={1.75} />
  }
  const catCls = (c: SettingsCategory): string =>
    `flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] font-medium transition ${
      category === c
        ? 'bg-ds-subtle text-ds-ink shadow-sm ring-1 ring-ds-border-muted'
        : 'text-ds-muted hover:bg-ds-hover'
    }`

  return (
    <aside className="ds-drag flex h-full min-h-0 w-[248px] shrink-0 flex-col border-r border-ds-border bg-ds-sidebar backdrop-blur-md">
      <div className="shrink-0 px-3 pb-3 pt-3">
        <div aria-hidden className="ds-titlebar-safe-block" />
        <button
          type="button"
          data-cursor-spotlight-target
          onClick={goBack}
          className="ds-no-drag flex items-center gap-2 rounded-xl px-2 py-2 text-[14px] text-ds-muted hover:bg-ds-hover hover:text-ds-ink"
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
          {t('back')}
        </button>
      </div>
      <nav className="ds-no-drag flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-2 pb-2">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            data-cursor-spotlight-target
            className={catCls(item.id)}
            onClick={() => setCategory(item.id)}
          >
            {iconMap[item.icon]}
            {t(item.labelKey)}
          </button>
        ))}
      </nav>
      <div className="ds-no-drag shrink-0 border-t border-ds-border p-3">
        <div className="flex items-center gap-2 rounded-xl px-2 py-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-ds-subtle text-ds-muted">
            <Settings className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div className="min-w-0 text-[12px] text-ds-muted">
            <div className="truncate font-medium text-ds-ink">Kun</div>
            <div className="truncate">{t('settingsFooter')}</div>
          </div>
        </div>
      </div>
    </aside>
  )
}
