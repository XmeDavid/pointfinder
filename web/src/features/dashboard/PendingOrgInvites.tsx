import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useMyOrgInvites } from '@/hooks/queries/useOrganization'
import { useAcceptOrgInvite, useDeclineOrgInvite } from '@/hooks/mutations/useOrgMutations'
import { InviteRow } from './InviteRow'
import { useWorkspaceContext } from '@/stores/workspaceContext'

export function PendingOrgInvites() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data: invites, isLoading } = useMyOrgInvites()
  const acceptInvite = useAcceptOrgInvite()
  const declineInvite = useDeclineOrgInvite()
  const { setActive } = useWorkspaceContext()

  if (isLoading || !invites || invites.length === 0) return null

  const handleAccept = (inviteId: string, orgId: string, orgName: string) => {
    acceptInvite.mutate(inviteId, {
      onSuccess: () => {
        setActive({ type: 'org', orgId, orgName })
        navigate('/dashboard?view=organize')
      },
    })
  }

  const busy = acceptInvite.isPending || declineInvite.isPending

  return (
    <div className="mb-6 space-y-2">
      {invites.map((invite) => (
        <InviteRow
          key={invite.id}
          testId="org-invite"
          accept={{ label: t('org.acceptInvite'), onClick: () => handleAccept(invite.id, invite.orgId, invite.orgName), disabled: busy, testId: 'org-invite-accept' }}
          decline={{ label: t('org.declineInvite'), onClick: () => declineInvite.mutate(invite.id), disabled: busy, testId: 'org-invite-decline' }}
        >
          {t(invite.inviterName ? 'org.invitation' : 'org.invitationPlain', { name: invite.inviterName, club: invite.orgName })}
        </InviteRow>
      ))}
      {declineInvite.isError && (
        <p className="text-sm text-destructive" role="alert" data-testid="org-invite-error">
          {t('common.serverError')}
        </p>
      )}
    </div>
  )
}
