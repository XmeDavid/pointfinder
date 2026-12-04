import { useIsMutating, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import { useAuthStore } from '@/lib/auth/store'
import { hasSetupDraft, useDraftStore } from './drafts/draftStore'
import { getReadiness, readinessKey, readinessLifetime, readinessTargets, setupWrites, type ReadinessIssue } from '@/lib/api/readiness'

export type ReadinessStatus = 'loading' | 'error' | 'stale' | 'ready'
export interface ReadinessCheck {
  label: string
  issue?: ReadinessIssue
  passed: boolean
}

export function useReadinessChecks(gameId: string) {
  const { t, i18n } = useTranslation()
  const online = useOnlineStatus()
  const writing = useIsMutating(setupWrites(gameId)) > 0
  const accountId = useAuthStore(state => state.user?.id)
  const draftPending = useDraftStore(state => hasSetupDraft(state, accountId, gameId))
  const query = useQuery({
    queryKey: readinessKey(gameId),
    queryFn: ({ signal }) => getReadiness(gameId, signal),
    enabled: !!gameId,
    staleTime: readinessLifetime,
    refetchInterval: readinessLifetime,
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
  })
  const status: ReadinessStatus = !online || writing || draftPending || query.isPaused ? 'stale' : query.isError ? 'error'
    : !query.data ? 'loading' : query.isFetching || query.isStale ? 'stale' : 'ready'
  const checks = (query.data?.issues ?? []).map(issue => {
    const params = { ...issue.params }
    if (readinessTargets[issue.code] === 'recheck') {
      params.start = new Date(params.start).toLocaleString(i18n.language)
    }
    return { issue, label: t(`readiness.issues.${issue.code}`, params), passed: false }
  })
  return { checks, total: query.data?.totalRules ?? 0, status, allPassed: status === 'ready' && checks.length === 0,
    legacyNote: query.data?.legacyNote ?? false, legacyChoiceNote: query.data?.legacyChoiceNote ?? false,
    retry: query.refetch }
}
