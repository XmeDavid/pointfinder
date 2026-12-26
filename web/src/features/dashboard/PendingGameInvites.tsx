import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { invitesApi } from '@/lib/api/invites'
import { useAuthStore } from '@/lib/auth/store'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { InviteRow } from './InviteRow'
import { useToast } from '@/hooks/useToast'

export function PendingGameInvites() {
  const { t } = useTranslation()
  const toast = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { isAuthenticated, accessToken } = useAuthStore()
  const [pendingDeclineId, setPendingDeclineId] = useState<string | null>(null)

  const { data: invites, isLoading } = useQuery({
    queryKey: ['invites', 'my'],
    queryFn: () => invitesApi.getMyInvites(),
    enabled: isAuthenticated && !!accessToken,
  })

  const acceptMutation = useMutation({
    mutationFn: (inviteId: string) => invitesApi.accept(inviteId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invites', 'my'] })
      queryClient.invalidateQueries({ queryKey: ['games'] })
    },
  })

  const declineMutation = useMutation({
    mutationFn: (inviteId: string) => invitesApi.delete(inviteId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['invites', 'my'] })
      toast.success(t('invites.declined'))
    },
    onError: () => {
      toast.error(t('invites.declineFailed'))
    },
  })

  // Only show game invites (those with a gameId)
  const gameInvites = invites?.filter((inv) => inv.gameId && inv.status === 'pending') ?? []

  if (isLoading || gameInvites.length === 0) return null

  const handleAccept = (inviteId: string, gameId: string) => {
    acceptMutation.mutate(inviteId, {
      onSuccess: () => {
        navigate(`/game/${gameId}`)
      },
    })
  }

  const handleDeclineConfirm = () => {
    if (!pendingDeclineId) return
    const inviteId = pendingDeclineId
    setPendingDeclineId(null)
    declineMutation.mutate(inviteId)
  }

  return (
    <div className="mb-6 space-y-2">
      {gameInvites.map((invite) => (
        <InviteRow
          key={invite.id}
          accept={{ label: t('invites.accept'), onClick: () => handleAccept(invite.id, invite.gameId!), disabled: acceptMutation.isPending, testId: `accept-invite-${invite.id}` }}
          decline={{ label: t('invites.decline'), onClick: () => setPendingDeclineId(invite.id), disabled: declineMutation.isPending, testId: `decline-invite-${invite.id}` }}
        >
          {t(invite.inviterName ? 'invites.invitation' : 'invites.invitationPlain', { name: invite.inviterName, game: invite.gameName ?? t('invites.aGame') })}
        </InviteRow>
      ))}

      <ConfirmDeleteDialog
        open={pendingDeclineId !== null}
        onCancel={() => setPendingDeclineId(null)}
        onConfirm={handleDeclineConfirm}
        title={t('invites.declineConfirmTitle')}
        description={t('invites.declineConfirmDescription')}
        confirmLabel={t('invites.decline')}
      />
    </div>
  )
}
