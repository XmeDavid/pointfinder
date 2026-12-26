import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { PageHeader } from '@/components/layout/PageHeader'
import { PageTabs } from '@/components/layout/PageTabs'
import { StatusBadge } from '@/components/status'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { adminApi, ADMIN_REPORTS_QUERY_KEY } from '@/lib/api/admin'
import { formatClubDate } from '@/lib/clubBilling'
import type { AdminOrg, AdminUser } from '@/types/admin'
import { AdminOrgDetail } from './AdminOrgDetail'
import { AdminPublications } from './AdminPublications'
import { AdminRealtime } from './AdminRealtime'
import { AdminReports } from './AdminReports'
import { AdminRow, PlanLabel } from './AdminRows'
import { AdminUserDetail } from './AdminUserDetail'
import { NewClubDialog } from './NewClubDialog'

const TABS = ['users', 'orgs', 'publications', 'reports', 'realtime'] as const
type Tab = (typeof TABS)[number]

const PAGE_SIZE = 50

interface ListState {
  search: string
  page: number
}

interface AdminListProps<T> {
  kind: 'users' | 'orgs'
  state: ListState
  onState: (state: ListState) => void
  load: (params: { search: string; page: number; size: number }) => Promise<{ content: T[]; totalElements: number }>
  row: (item: T) => ReactNode
  searchLabel: string
  emptyLabel: string
  action?: ReactNode
}

/** A searchable list, fifty at a time. */
function AdminList<T>({ kind, state, onState, load, row, searchLabel, emptyLabel, action }: AdminListProps<T>) {
  const { t } = useTranslation()
  const { search, page } = state
  const query = useQuery({
    queryKey: ['admin', kind, search, page],
    queryFn: () => load({ search, page, size: PAGE_SIZE }),
  })
  const items = query.data?.content ?? []
  const total = query.data?.totalElements ?? 0
  const to = page * PAGE_SIZE + items.length
  const pager = `admin-${kind}-pagination`
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input type="search" value={search} onChange={(event) => onState({ search: event.target.value, page: 0 })} aria-label={searchLabel} placeholder={searchLabel} className="h-11 min-w-56 max-w-md flex-1" />
        {action}
      </div>
      {query.isLoading && <LoadingState label={t('common.loading')} />}
      {query.isError && <ErrorState title={t('admin.listError')} retryLabel={t('common.retry')} onRetry={() => void query.refetch()} />}
      {query.isSuccess && items.length === 0 && <EmptyState density="compact" title={emptyLabel} />}
      {items.length > 0 && <ul className="divide-y divide-border rounded-lg border border-border bg-card px-4">{items.map(row)}</ul>}
      {total > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3" data-testid={pager}>
          <Button variant="outline" className="h-11" disabled={page === 0} onClick={() => onState({ search, page: page - 1 })} data-testid={`${pager}-prev`}>{t('admin.previousPage')}</Button>
          <Button variant="outline" className="h-11" disabled={to >= total} onClick={() => onState({ search, page: page + 1 })} data-testid={`${pager}-next`}>{t('admin.nextPage')}</Button>
          <p className="text-sm text-muted-foreground" data-testid={`${pager}-range`}>{t('admin.pageRange', { from: page * PAGE_SIZE + 1, to, total })}</p>
        </div>
      )}
    </>
  )
}

export function AdminPanel() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [users, setUsers] = useState<ListState>({ search: '', page: 0 })
  const [orgs, setOrgs] = useState<ListState>({ search: '', page: 0 })
  const [creatingClub, setCreatingClub] = useState(false)

  // OW-06: the open-report count on the tab keeps new reports visible from any tab.
  const { data: reports } = useQuery({ queryKey: ADMIN_REPORTS_QUERY_KEY, queryFn: adminApi.listReports })
  const openReports = reports?.length ?? 0

  const userId = params.get('user')
  const orgId = params.get('org')
  if (userId) return <AdminUserDetail key={userId} userId={userId} />
  if (orgId) return <AdminOrgDetail key={orgId} orgId={orgId} />

  const requested = params.get('tab') as Tab
  const tab = TABS.includes(requested) ? requested : 'users'
  const tabs = [
    { value: 'users', label: t('admin.users') },
    { value: 'orgs', label: t('admin.organizations') },
    { value: 'publications', label: t('admin.publications.tab'), testId: 'admin-tab-publications' },
    {
      value: 'reports',
      testId: 'admin-tab-reports',
      label: (
        <>
          {t('admin.reports.tab')}
          {openReports > 0 && <StatusBadge size="sm" tone="warning" label={openReports} className="ml-1.5" data-testid="admin-reports-count" />}
        </>
      ),
    },
    { value: 'realtime', label: t('admin.realtime.tab'), testId: 'admin-tab-realtime' },
  ] satisfies { value: Tab; label: ReactNode; testId?: string }[]

  return (
    <>
      <PageHeader title={t('admin.title')} back={{ to: '/dashboard?view=organize', label: t('dashboard.yourGames'), testId: 'admin-back-to-games' }} />
      <PageTabs tabs={tabs} value={tab} onChange={(next) => setParams({ tab: next }, { replace: true })}>
        {tab === 'users' && (
          <AdminList<AdminUser>
            kind="users"
            state={users}
            onState={setUsers}
            load={adminApi.listUsers}
            searchLabel={t('admin.searchUsers')}
            emptyLabel={t('admin.noUsers')}
            row={(user) => (
              <AdminRow key={user.id} to={`/admin?user=${user.id}`} name={user.name} detail={user.email}>
                <PlanLabel tier={user.subscriptionTier} status={user.subscriptionStatus} />
                {user.blockedAt && <StatusBadge tone="destructive" label={t('admin.block.badge')} />}
              </AdminRow>
            )}
          />
        )}
        {tab === 'orgs' && (
          <AdminList<AdminOrg>
            kind="orgs"
            state={orgs}
            onState={setOrgs}
            load={adminApi.listOrgs}
            searchLabel={t('admin.searchOrgs')}
            emptyLabel={t('admin.noOrgs')}
            action={<Button className="h-11" onClick={() => setCreatingClub(true)} data-testid="admin-new-club">{t('admin.club.newAction')}</Button>}
            row={(org) => (
              <AdminRow
                key={org.id}
                to={`/admin?org=${org.id}`}
                name={org.name}
                detail={[t('admin.memberCount', { count: org.memberCount }), org.termEnd && t('club.paidUntil', { date: formatClubDate(org.termEnd, i18n.language) })].filter(Boolean).join(' · ')}
              >
                <PlanLabel tier={org.subscriptionTier} status={org.subscriptionStatus} />
              </AdminRow>
            )}
          />
        )}
        {tab === 'publications' && <AdminPublications />}
        {tab === 'reports' && <AdminReports />}
        {tab === 'realtime' && <AdminRealtime />}
      </PageTabs>
      <NewClubDialog
        open={creatingClub}
        onClose={() => setCreatingClub(false)}
        onCreated={(id) => {
          setCreatingClub(false)
          navigate(`/admin?org=${id}`)
        }}
      />
    </>
  )
}
