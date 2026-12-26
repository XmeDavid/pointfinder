import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Moon, Settings, Sun, type LucideIcon } from 'lucide-react'
import { BrandMark } from '@/components/brand'
import { useIsDark } from '@/hooks/useIsDark'
import { setThemePreference } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { useWorkspaceStore } from '@/stores/workspace'
import { UserAvatarMenu } from './UserAvatarMenu'
import { NAV_MODES, navModeOf } from './workspaceModes'

const item = 'flex w-full min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg text-[11px] max-[379px]:text-[10px] font-medium leading-none text-muted-foreground transition-colors hover:bg-accent hover:text-foreground'

function RailButton({ Icon, label, active, onClick, testId, className }: {
  Icon: LucideIcon
  label: string
  active: boolean
  onClick: () => void
  testId: string
  className: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      data-testid={testId}
      className={cn(item, className, active && 'bg-primary/10 font-semibold text-primary hover:bg-primary/10 hover:text-primary')}
    >
      <Icon size={20} aria-hidden />
      <span className="max-w-full truncate max-md:tracking-tight" aria-hidden>{label}</span>
    </button>
  )
}

/** The game workspace's navigation: a rail beside the map, or a bar under it on a phone. Every item says its name. */
export function IconRail() {
  const { t } = useTranslation()
  const { mode, setMode, settingsPanelOpen, toggleSettingsPanel } = useWorkspaceStore()
  const isDark = useIsDark()
  // Results are reached from Monitor, so Monitor stays marked while they show.
  const activeMode = navModeOf(mode)
  const themeLabel = t(isDark ? 'workspace.themeLight' : 'workspace.themeDark')
  const modes = (className: string) => NAV_MODES.map(({ mode: target, Icon, labelKey }) => (
    <RailButton key={target} Icon={Icon} label={t(labelKey)} active={activeMode === target} onClick={() => setMode(target)} testId={`mode-${target}`} className={className} />
  ))
  const settings = (className: string) => (
    <RailButton Icon={Settings} label={t('workspace.settings')} active={settingsPanelOpen} onClick={toggleSettingsPanel} testId="settings-btn" className={className} />
  )

  return (
    <>
      <div className="operator-rail z-40 hidden w-[4.75rem] shrink-0 flex-col items-center gap-1 border-r border-border bg-card px-1.5 py-3 md:flex" data-testid="icon-rail-desktop">
        <BrandMark size={24} data-testid="rail-brand" />
        <Link to="/dashboard?view=organize" data-testid="all-games-btn" className={cn(item, 'mt-1 h-12 shrink-0')}>
          <ArrowLeft size={20} aria-hidden />
          <span className="max-w-full truncate">{t('workspace.allGames')}</span>
        </Link>
        <div className="my-1 h-px w-10 bg-border" />
        <nav className="flex w-full flex-1 flex-col gap-1" aria-label={t('workspace.modes.label')}>
          {modes('h-14 shrink-0')}
        </nav>
        {settings('h-14')}
        <button
          type="button"
          onClick={() => setThemePreference(isDark ? 'light' : 'dark')}
          title={themeLabel}
          aria-label={themeLabel}
          data-testid="theme-toggle-btn"
          className={cn(item, 'h-11')}
        >
          {isDark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
        </button>
        <UserAvatarMenu className="h-10 w-10" />
      </div>

      <div className="safe-bottom-nav fixed inset-x-0 bottom-0 z-50 grid auto-cols-fr grid-flow-col items-center border-t border-border bg-card md:hidden" data-testid="icon-rail-mobile">
        {modes('h-12')}
        {/* General game settings are available in every game mode. */}
        {settings('h-12')}
        <UserAvatarMenu className="mx-auto h-11 w-11" showDashboard />
      </div>
    </>
  )
}
