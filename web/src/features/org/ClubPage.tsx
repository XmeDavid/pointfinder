import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/feedback/EmptyState'
import { FrozenBlocker } from '@/components/feedback/FrozenBlocker'
import { LoadingState } from '@/components/feedback/LoadingState'
import { ClubNav } from '@/components/layout/ClubNav'
import { WorkspaceSwitcher } from '@/components/layout/WorkspaceSwitcher'
import { PageHeader } from '@/components/layout/PageHeader'
import { buttonVariants } from '@/components/ui/button'
import { useWorkspaces } from '@/hooks/queries/useWorkspaces'
import { cn } from '@/lib/utils/cn'
import { useWorkspaceContext, type ActiveWorkspace } from '@/stores/workspaceContext'

type Club = Extract<ActiveWorkspace, { type: 'org' }>

/** A page only a club has. With the personal workspace open it asks for a club instead of showing nothing. */
export function ClubPage({ title, intro, children }: { title: string; intro: (club: Club) => ReactNode; children: (club: Club) => ReactNode }) {
  const { t } = useTranslation()
  const active = useWorkspaceContext((s) => s.active)
  const { data: workspaces, isPending } = useWorkspaces()
  if (active.type === 'org') {
    return (
      <>
        <ClubNav />
        <FrozenBlocker>
          <PageHeader title={title} intro={intro(active)} />
          {children(active)}
        </FrozenBlocker>
      </>
    )
  }
  const hasClubs = !!workspaces?.organizations.length
  return (
    <>
      <PageHeader title={title} back={{ to: '/dashboard?view=organize', label: t('dashboard.yourGames') }} />
      {isPending ? <LoadingState /> : <EmptyState
        scene="club"
        title={t(hasClubs ? 'org.chooseClub' : 'org.noClub')}
        description={t(hasClubs ? 'org.chooseClubHint' : 'org.noClubHint')}
        action={hasClubs ? <WorkspaceSwitcher className="mt-2 justify-center" /> : <Link to="/org/create" className={cn(buttonVariants(), 'mt-2 h-11')}>{t('workspace.createOrg')}</Link>}
      />}
    </>
  )
}
