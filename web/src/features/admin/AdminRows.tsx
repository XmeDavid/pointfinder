import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronRight } from 'lucide-react'
import { standingTone } from '@/components/billing/standing'
import { PageSection } from '@/components/layout/PageSection'
import { GameStatusBadge, StatusBadge } from '@/components/status'
import type { GameStatus } from '@/types'

/** One account or club in a list. The whole line opens it, and its words wrap instead of being cut. */
export function AdminRow({ to, name, detail, children }: { to: string; name: string; detail?: ReactNode; children?: ReactNode }) {
  return (
    <li>
      <Link to={to} className="-mx-4 flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-accent">
        <span className="flex min-w-0 grow flex-wrap items-center gap-x-4 gap-y-1">
          <span className="min-w-0 grow basis-48">
            <span className="block break-words font-medium">{name}</span>
            {detail && <span className="block break-words text-sm text-muted-foreground">{detail}</span>}
          </span>
          {children && <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{children}</span>}
        </span>
        <ChevronRight size={18} aria-hidden className="shrink-0 text-muted-foreground" />
      </Link>
    </li>
  )
}

/** The plan in words; its standing only when something is wrong with it. */
export function PlanLabel({ tier, status }: { tier: string; status: string }) {
  const { t } = useTranslation()
  return (
    <>
      {t(`club.tier.${tier}`, tier)}
      {status !== 'active' && <StatusBadge tone={standingTone[status]} label={t(`club.status.${status}`, status)} />}
    </>
  )
}

export function AdminGames({ games }: { games: { id: string; name: string; status: string }[] | undefined }) {
  const { t } = useTranslation()
  return (
    <PageSection title={t('admin.games')}>
      {games?.length === 0 && <p className="py-4 text-sm text-muted-foreground">{t('admin.noGames')}</p>}
      {!!games?.length && (
        <ul className="divide-y divide-border">
          {games.map((game) => (
            <AdminRow key={game.id} to={`/game/${game.id}`} name={game.name}><GameStatusBadge status={game.status as GameStatus} /></AdminRow>
          ))}
        </ul>
      )}
    </PageSection>
  )
}
