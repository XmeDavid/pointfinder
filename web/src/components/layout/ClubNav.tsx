import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import { cn } from '@/lib/utils/cn'
import { WorkspaceSwitcher } from './WorkspaceSwitcher'

/** The top of every page about a workspace: which one it is, and a club's own pages. */
export function ClubNav() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const active = useWorkspaceContext((s) => s.active)
  const pages = [
    { to: '/dashboard?view=organize', label: t('org.games'), testId: 'org-games-btn', current: pathname === '/dashboard' },
    { to: '/org/members', label: t('org.members'), testId: 'org-members-btn', current: pathname === '/org/members' },
    { to: '/org/resources', label: t('org.resources'), testId: 'org-resources-btn', current: pathname === '/org/resources' },
  ]
  return (
    <>
      <WorkspaceSwitcher className={active.type === 'org' ? 'mb-3' : 'mb-6 md:mb-8'} />
      {active.type === 'org' && (
        <nav aria-label={active.orgName} className="mb-6 flex gap-5 border-b border-border md:mb-8">
          {pages.map(({ to, label, testId, current }) => (
            <Link
              key={to}
              to={to}
              data-testid={testId}
              aria-current={current ? 'page' : undefined}
              className={cn(
                '-mb-px flex min-h-11 items-center border-b-2 border-transparent text-sm font-medium text-muted-foreground hover:text-foreground',
                current && 'border-primary font-semibold text-foreground',
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
    </>
  )
}
