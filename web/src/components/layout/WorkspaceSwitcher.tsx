import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { UserRound, UsersRound, type LucideIcon } from 'lucide-react'
import { useWorkspaces } from '@/hooks/queries/useWorkspaces'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import { cn } from '@/lib/utils/cn'

/** A workspace's games live on the Organize page; Home is not the destination. */
const ORGANIZE = '/dashboard?view=organize'

function Choice({ icon: Icon, name, active, onClick }: { icon: LucideIcon; name: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex min-h-11 min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors',
        active ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon size={16} className={cn('shrink-0', active && 'text-primary')} aria-hidden />
      <span className="truncate">{name}</span>
    </button>
  )
}

/** Whose games am I looking at: my own, or a club's. Hidden while there is nothing to choose. */
export function WorkspaceSwitcher({ className }: { className?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const { data: workspaces } = useWorkspaces()
  const { active, setActive } = useWorkspaceContext()
  const clubs = workspaces?.organizations ?? []
  if (!clubs.length) return null

  const choose = (workspace: typeof active) => {
    setActive(workspace)
    if (location.pathname + location.search !== ORGANIZE) navigate(ORGANIZE)
  }
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)} role="group" aria-label={t('workspace.choose')}>
      <Choice icon={UserRound} name={t('workspace.personal')} active={active.type === 'personal'} onClick={() => choose({ type: 'personal' })} />
      {clubs.map((club) => (
        <Choice
          key={club.id}
          icon={UsersRound}
          name={club.name}
          active={active.type === 'org' && active.orgId === club.id}
          onClick={() => choose({ type: 'org', orgId: club.id, orgName: club.name })}
        />
      ))}
    </div>
  )
}
