import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { PageRow, PageSection } from '@/components/layout/PageSection'
import { StatusBadge } from '@/components/status'
import { formatBytes } from '@/lib/utils/formatBytes'
import type { QuotaResponse } from '@/types/billing'

interface Props {
  query: { data?: QuotaResponse | null; isLoading: boolean; isError: boolean; refetch: () => void }
  /** Rows about the plan itself, above what it allows. */
  children?: ReactNode
  testId?: string
}

function quotaState(used: number | null | undefined, limit: number | null) {
  if (used == null || limit == null) return null
  if (used > limit) return 'over'
  if (used === limit) return 'at'
  return used >= 0.75 * limit ? 'near' : null
}

function QuotaRows({ quota }: { quota: QuotaResponse }) {
  const { t, i18n } = useTranslation()
  const { limits, usage } = quota
  const format = (value: number, bytes: boolean) => bytes ? formatBytes(value, i18n.language) : value.toLocaleString(i18n.language)
  const row = (key: string, limit: number | null | undefined, used?: number | null, bytes = false) => {
    if (limit === undefined) return null
    const maximum = limit === null ? t('billingProgress.unlimited') : format(limit, bytes)
    const state = quotaState(used, limit)
    return (
      <PageRow
        label={t(`billing.${key}`)}
        action={state && <StatusBadge tone={state === 'over' ? 'destructive' : 'warning'} label={t(`billingProgress.${state}`)} />}
      >
        {used == null ? maximum : limit == null
          ? t('billingProgress.usedUnlimited', { used: format(used, bytes) })
          : t('billingProgress.usedOf', { used: format(used, bytes), limit: maximum })}
      </PageRow>
    )
  }
  return (
    <>
      {row('activeGames', limits.maxActiveGames, usage.currentActiveGames)}
      {quota.context === 'org' && row('members', limits.maxMembers, usage.currentMembers)}
      {quota.context === 'org' && row('liveGames', limits.maxLiveGames, usage.currentLiveGames)}
      {row('resourceStorage', limits.maxResourceStorageBytes, usage.currentResourceStorageBytes, true)}
      {row('playersPerGame', limits.maxPlayersPerGame)}
      {row('basesPerGame', limits.maxBasesPerGame)}
      {row('operatorsPerGame', limits.maxOperatorsPerGame)}
      {row('maxFileSize', limits.maxFileSizeBytes, undefined, true)}
      {limits.locationCheckIn != null && (
        <PageRow label={t('billing.locationCheckIn')} data-testid="billing-location-checkin">
          {t(limits.locationCheckIn ? 'billing.included' : 'billing.notIncluded')}
        </PageRow>
      )}
    </>
  )
}

/** What a workspace's plan is, what it allows, and how much of that is used. */
export function QuotaSummary({ query, children, testId }: Props) {
  const { t } = useTranslation()
  return (
    <PageSection title={t('billingProgress.usageTitle')} data-testid={testId}>
      {children}
      {query.isError && <ErrorState title={t('billingProgress.error')} onRetry={() => query.refetch()} retryLabel={t('common.retry')} />}
      {query.isLoading && <LoadingState label={t('common.loading')} />}
      {query.data && <QuotaRows quota={query.data} />}
      {!query.data && !query.isLoading && !query.isError && <EmptyState density="compact" title={t('billingProgress.empty')} />}
    </PageSection>
  )
}
