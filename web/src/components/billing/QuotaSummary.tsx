import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { SurfacePanel } from '@/components/layout/SurfacePanel'
import { StatusBadge } from '@/components/status'
import type { QuotaResponse } from '@/types/billing'

interface Props {
  query: { data?: QuotaResponse | null; isLoading: boolean; isError: boolean; refetch: () => void }
  children?: ReactNode
  testId?: string
  className?: string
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
  const number = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 })
  const format = (value: number, bytes: boolean) => {
    if (!bytes) return number.format(value)
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
    const index = value < 1 ? 0 : Math.min(Math.floor(Math.log2(value) / 10), units.length - 1)
    return `${number.format(value / 1024 ** index)} ${units[index]}`
  }
  const row = (key: string, limit: number | null | undefined, used?: number | null, bytes = false) => {
    if (limit === undefined) return null
    const maximum = limit === null ? t('billingProgress.unlimited') : format(limit, bytes)
    const state = quotaState(used, limit)
    return (
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
        <dt className="text-muted-foreground">{t(`billing.${key}`)}</dt>
        <dd className="flex flex-wrap items-center gap-2 font-medium tabular-nums">
          {used == null ? maximum : limit == null
            ? t('billingProgress.usedUnlimited', { used: format(used, bytes) })
            : t('billingProgress.usedOf', { used: format(used, bytes), limit: maximum })}
          {state && <StatusBadge size="sm" tone={state === 'over' ? 'destructive' : 'warning'} label={t(`billingProgress.${state}`)} />}
        </dd>
      </div>
    )
  }
  return (
    <dl className="divide-y divide-border text-sm">
      {row('activeGames', limits.maxActiveGames, usage.currentActiveGames)}
      {quota.context === 'org' && row('members', limits.maxMembers, usage.currentMembers)}
      {quota.context === 'org' && row('liveGames', limits.maxLiveGames, usage.currentLiveGames)}
      {row('resourceStorage', limits.maxResourceStorageBytes, usage.currentResourceStorageBytes, true)}
      {row('playersPerGame', limits.maxPlayersPerGame)}
      {row('basesPerGame', limits.maxBasesPerGame)}
      {row('operatorsPerGame', limits.maxOperatorsPerGame)}
      {row('maxFileSize', limits.maxFileSizeBytes, undefined, true)}
      {limits.locationCheckIn != null && (
        <div className="flex flex-wrap justify-between gap-x-4 py-2" data-testid="billing-location-checkin">
          <dt className="text-muted-foreground">{t('billing.locationCheckIn')}</dt>
          <dd className="font-medium">{t(limits.locationCheckIn ? 'billing.included' : 'billing.notIncluded')}</dd>
        </div>
      )}
    </dl>
  )
}

export function QuotaSummary({ query, children, testId, className }: Props) {
  const { t } = useTranslation()
  const heading = useId()
  return (
    <SurfacePanel aria-labelledby={heading} data-testid={testId} className={className}>
      <h2 id={heading} className="text-lg font-semibold">{t('billingProgress.usageTitle')}</h2>
      {children}
      {query.isError && <ErrorState title={t('billingProgress.error')} onRetry={() => query.refetch()} retryLabel={t('common.retry')} />}
      {query.isLoading && <LoadingState label={t('common.loading')} />}
      {query.data && <QuotaRows quota={query.data} />}
      {!query.data && !query.isLoading && !query.isError && <EmptyState density="compact" title={t('billingProgress.empty')} />}
    </SurfacePanel>
  )
}
