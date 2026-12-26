import { useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Send } from 'lucide-react'
import { InspectorPanel } from '@/components/layout/InspectorPanel'
import { useWorkspaceStore } from '@/stores/workspace'
import { useIsMobile } from '@/hooks/ui/useMediaQuery'
import { useNow } from '@/hooks/ui/useNow'
import { useTeams } from '@/hooks/queries/useTeams'
import { useNotifications } from '@/hooks/queries/useNotifications'
import { useSendNotification } from '@/hooks/mutations/useNotificationMutations'
import { getApiErrorMessage } from '@/lib/api/errors'
import { cn } from '@/lib/utils'
import { relativeTime } from '@/features/player/relativeTime'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { sidePanelClass } from './sidePanel'

/** A message to every team, or to the one the organizer is looking at. */
export function NotificationSender({ gameId }: { gameId: string }) {
  const toggleNotificationSender = useWorkspaceStore((s) => s.toggleNotificationSender)
  const inspectedTeamId = useWorkspaceStore((s) => s.inspectedTeamId)
  const isMobile = useIsMobile()
  const now = useNow()

  const { t, i18n } = useTranslation()
  const { data: teams = [] } = useTeams(gameId)
  const { data: notifications = [] } = useNotifications(gameId)
  const sendMutation = useSendNotification(gameId)

  const [recipientMode, setRecipientMode] = useState<'all' | 'specific'>(inspectedTeamId ? 'specific' : 'all')
  const [selectedTeamId, setSelectedTeamId] = useState(inspectedTeamId ?? '')
  const [message, setMessage] = useState('')

  const recentNotifications = useMemo(() => [...notifications].reverse().slice(0, 3), [notifications])
  // "One team" without a team would reach everyone, so it has to be chosen first.
  const missingTeam = recipientMode === 'specific' && !selectedTeamId

  function handleSend() {
    if (!message.trim() || missingTeam) return
    sendMutation.mutate(
      { message: message.trim(), targetTeamId: recipientMode === 'specific' ? selectedTeamId : undefined },
      { onSuccess: () => setMessage('') },
    )
  }

  return (
    <InspectorPanel
      data-testid="notification-sender"
      title={t('command.notify.title')}
      onClose={toggleNotificationSender}
      closeButtonTestId="notif-close"
      shape={isMobile ? 'sheet' : 'default'}
      className={cn(sidePanelClass(isMobile), 'z-40 md:bottom-auto md:max-h-[calc(100%-var(--workspace-top)-0.75rem)]')}
    >
      <div className="space-y-3">
        <Tabs value={recipientMode} onValueChange={(value) => setRecipientMode(value as 'all' | 'specific')}>
          <TabsList className="h-11 w-full md:h-10">
            <TabsTrigger value="all" data-testid="recipient-all" className="h-full flex-1">{t('command.feed.allTeams')}</TabsTrigger>
            <TabsTrigger value="specific" data-testid="recipient-specific" className="h-full flex-1">{t('command.notify.oneTeam')}</TabsTrigger>
          </TabsList>
        </Tabs>
        {recipientMode === 'specific' && (
          <Select data-testid="notif-team-select" aria-label={t('command.rescue.teamLabel')} className="h-11 md:h-10" value={selectedTeamId} onChange={(e) => setSelectedTeamId(e.target.value)}>
            <option value="">{t('command.notify.selectTeam')}</option>
            {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </Select>
        )}
        <Textarea
          data-testid="notif-message"
          aria-label={t('command.notify.placeholder')}
          value={message}
          onChange={(e) => { setMessage(e.target.value); sendMutation.reset() }}
          placeholder={t('command.notify.placeholder')}
          rows={3}
        />
        <Button data-testid="notif-send" onClick={handleSend} disabled={!message.trim() || missingTeam} loading={sendMutation.isPending} className="h-11 w-full md:h-10">
          {!sendMutation.isPending && <Send size={16} aria-hidden />}
          {t('command.notify.send')}
        </Button>
        <p role="status" className="text-sm text-success empty:hidden">{sendMutation.isSuccess && t('command.notify.sent')}</p>
        {sendMutation.isError && <p role="alert" className="text-sm text-destructive">{getApiErrorMessage(sendMutation.error, t('common.serverError'))}</p>}

        {recentNotifications.length > 0 && (
          <section aria-labelledby="recent-messages" className="border-t border-border pt-3">
            <h3 id="recent-messages" className="text-sm font-semibold">{t('command.notify.recent')}</h3>
            <ul className="mt-1.5 space-y-2">
              {recentNotifications.map((n) => (
                <li key={n.id} data-testid="recent-notification" className="text-sm">
                  <p className="[overflow-wrap:anywhere]">{n.message}</p>
                  <p className="text-xs text-muted-foreground">
                    {(n.targetTeamId && teams.find((team) => team.id === n.targetTeamId)?.name) || t('command.feed.allTeams')}
                    {' · '}
                    {relativeTime(n.sentAt, now, i18n.language, t('command.feed.justNow'))}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </InspectorPanel>
  )
}
