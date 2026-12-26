import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth, useServices } from '@/app/player/services'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { Screen } from '@/features/player/components/Screen'
import { relativeTime } from '@/features/player/relativeTime'

/** Messages from the organizers: broadcasts to everyone and messages aimed at this team. */
export default function InboxScreen() {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const auth = useAuth()
  const { client } = useServices()
  const queries = useQueryClient()
  const list = useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: () => client.api.player.notifications(),
    enabled: auth.kind === 'player',
  })
  const markSeen = useMutation({
    mutationFn: () => client.api.player.markNotificationsSeen(),
    onSuccess: () => queries.setQueryData(['notifications', 'unseen'], { count: 0 }),
  })
  const { mutate: markAllSeen } = markSeen

  useEffect(() => {
    if (list.data && list.data.length > 0) markAllSeen()
  }, [list.data, markAllSeen])

  const [now] = useState(() => Date.now())
  const teamId = auth.kind === 'player' ? auth.teamId : null

  return (
    <Screen back={{ to: '/map', label: t('map.title') }} title={t('inbox.title')}>
      {list.isLoading && <LoadingState label={t('common.loading')} />}
      {list.error && <ErrorState title={t('inbox.loadFailed')} retryLabel={t('common.retry')} onRetry={() => void list.refetch()} />}
      {list.data && list.data.length === 0 && (
        <EmptyState scene="inbox" title={t('inbox.empty')} description={t('inbox.emptyHint')} />
      )}
      {list.data && list.data.length > 0 && (
        <ol className="flex flex-col gap-3" aria-label={t('inbox.title')}>
          {[...list.data].sort((a, b) => b.sentAt.localeCompare(a.sentAt)).map((n) => (
            <li key={n.id} className="rounded-xl border border-border bg-card px-4 py-3">
              <p className="flex justify-between gap-3 text-sm text-muted-foreground">
                <span>{n.targetTeamId && n.targetTeamId === teamId ? t('inbox.toTeam', { team: auth.kind === 'player' ? auth.teamName : '' }) : t('inbox.toAll')}</span>
                <time className="shrink-0" dateTime={n.sentAt}>{relativeTime(n.sentAt, now, i18n.resolvedLanguage ?? 'en', t('inbox.justNow'))}</time>
              </p>
              <p className="mt-1 whitespace-pre-wrap text-lg leading-snug [overflow-wrap:anywhere]">{n.message}</p>
            </li>
          ))}
        </ol>
      )}
    </Screen>
  )
}
