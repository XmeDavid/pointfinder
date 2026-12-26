import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ClubTermSummary } from '@/components/billing/ClubTermSummary'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { PageRow, PageSection } from '@/components/layout/PageSection'
import { StatusBadge } from '@/components/status'
import { Button } from '@/components/ui/button'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useCreateOrgInvite, useRemoveOrgMember, useRevokeOrgInvite } from '@/hooks/mutations/useOrgMutations'
import { useOrg, useOrgInvites, useOrgMembers } from '@/hooks/queries/useOrganization'
import { useQuota } from '@/hooks/queries/useQuota'
import { getApiErrorMessage } from '@/lib/api/errors'
import { useAuthStore } from '@/lib/auth/store'
import { initialsOf } from '@/lib/utils/initials'
import { hasPermission, OrgPermission, type OrgMember } from '@/types/organization'
import { ClubMembershipActions } from './ClubMembershipActions'
import { ClubPage } from './ClubPage'
import { MemberPermissionsDialog } from './MemberPermissionsDialog'
import { OrgSettingsSection } from './OrgSettingsSection'
import { permissionLabels } from './permissions'

function MembersOfClub({ orgId, orgName }: { orgId: string; orgName: string }) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const members = useOrgMembers(orgId)
  const { data: club } = useOrg(orgId)
  const { data: invites } = useOrgInvites(orgId)
  const { data: quota } = useQuota()
  const invite = useCreateOrgInvite(orgId)
  const revoke = useRevokeOrgInvite(orgId)
  const remove = useRemoveOrgMember(orgId)
  const [email, setEmail] = useState('')
  const [editing, setEditing] = useState<OrgMember | null>(null)
  const [removing, setRemoving] = useState<OrgMember | null>(null)

  const mine = members.data?.find((member) => member.userId === user?.id)?.permissions ?? 0
  const canInvite = hasPermission(mine, OrgPermission.INVITE_MEMBERS)
  const canManagePerms = hasPermission(mine, OrgPermission.MANAGE_PERMS)
  const isCreator = club != null && club.createdBy === user?.id
  const limit = quota?.limits.maxMembers ?? null
  const full = limit !== null && quota?.usage.currentMembers != null && quota.usage.currentMembers >= limit
  const failed = invite.error ?? remove.error ?? revoke.error

  function handleInvite(event: FormEvent) {
    event.preventDefault()
    if (email.trim() && !full) invite.mutate(email.trim(), { onSuccess: () => setEmail('') })
  }

  const may = (permissions: number) => {
    const labels = permissionLabels.filter(({ permission }) => hasPermission(permissions, permission))
    return labels.length === permissionLabels.length ? t('org.allPermissions') : labels.map(({ label }) => t(label)).join(' · ')
  }

  return (
    <>
      {canInvite && (
        <PageSection title={t('org.inviteTitle')} hint={t('org.inviteHint')} sheet={false}>
          <form onSubmit={handleInvite} className="grid max-w-lg gap-2">
            <Label htmlFor="invite-email">{t('org.inviteLabel')}</Label>
            <div className="flex flex-wrap gap-2">
              <Input id="invite-email" type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} placeholder={t('org.inviteEmail')} disabled={full} className="h-11 min-w-52 flex-1" />
              <Button type="submit" className="h-11" loading={invite.isPending} disabled={full || !email.trim()}>{t('org.invite')}</Button>
            </div>
            {full && <p className="text-sm text-muted-foreground">{t('org.memberLimit', { count: limit })}</p>}
            {invite.isSuccess && !email && <p role="status" className="text-sm text-muted-foreground">{t('org.inviteSent')}</p>}
          </form>
        </PageSection>
      )}

      <PageSection title={t('org.people')} hint={t('org.peopleHint')}>
        {members.isLoading && <LoadingState label={t('common.loading')} />}
        {members.isError && <ErrorState title={t('org.membersError')} retryLabel={t('common.retry')} onRetry={() => void members.refetch()} />}
        {members.data?.map((member) => {
          const self = member.userId === user?.id
          return (
            <div key={member.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
              <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-tile font-display text-sm font-bold text-brand-tile-foreground">{initialsOf(member.name)}</span>
              <div className="min-w-0 grow basis-48">
                <p className="flex flex-wrap items-center gap-x-2">
                  <span className="min-w-0 break-words font-medium">{member.name}</span>
                  {club?.createdBy === member.userId && <span className="text-sm text-muted-foreground">{t('club.owner')}</span>}
                </p>
                <p className="break-words text-sm text-muted-foreground">{member.email}</p>
                <p className="text-sm text-muted-foreground">{may(member.permissions)}</p>
              </div>
              {!self && (canManagePerms || canInvite) && (
                <div className="-mr-3 ml-auto flex">
                  {canManagePerms && <Button variant="ghost" className="h-11 px-3" onClick={() => setEditing(member)}>{t('org.permissions')}</Button>}
                  {canInvite && <Button variant="ghost" className="h-11 px-3 text-destructive hover:text-destructive" onClick={() => setRemoving(member)}>{t('common.remove')}</Button>}
                </div>
              )}
            </div>
          )
        })}
        {failed && <p role="alert" className="py-3 text-sm text-destructive">{getApiErrorMessage(failed, t('common.serverError'))}</p>}
      </PageSection>

      {canInvite && !!invites?.length && (
        <PageSection title={t('org.pendingInvites')}>
          {invites.map((entry) => (
            <div key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
              <div className="min-w-0 grow basis-48">
                <p className="break-words font-medium">{entry.email}</p>
                {entry.inviterName && <p className="text-sm text-muted-foreground">{t('org.invitedByName', { name: entry.inviterName })}</p>}
              </div>
              <StatusBadge tone={entry.status === 'expired' || entry.status === 'declined' ? 'muted' : 'warning'} label={t(`org.inviteStatus.${entry.status}`)} />
              {entry.status === 'pending' && (
                <Button variant="ghost" className="-mr-3 h-11 px-3 text-destructive hover:text-destructive" disabled={revoke.isPending} onClick={() => revoke.mutate(entry.id)}>{t('org.revokeInvite')}</Button>
              )}
            </div>
          ))}
        </PageSection>
      )}

      {/* What the club has paid for, where its membership is managed. */}
      <PageSection title={t('org.settings')}>
        <PageRow label={t('org.standing')}>
          <ClubTermSummary status={club?.subscriptionStatus ?? quota?.status} termEnd={club?.termEnd ?? quota?.termEnd} testId="org-members-term" />
        </PageRow>
        {(canManagePerms || isCreator) && <OrgSettingsSection orgId={orgId} orgName={orgName} canDelete={isCreator} />}
      </PageSection>

      {club && <ClubMembershipActions orgId={orgId} orgName={orgName} members={members.data ?? []} currentUserId={user?.id} isCreator={isCreator} />}

      {editing && <MemberPermissionsDialog orgId={orgId} member={editing} onClose={() => setEditing(null)} />}
      <ConfirmDeleteDialog
        open={removing !== null}
        title={t('org.removeTitle', { name: removing?.name ?? '' })}
        description={t('org.removeConfirm', { club: orgName })}
        confirmLabel={t('common.remove')}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) remove.mutate(removing.userId)
          setRemoving(null)
        }}
      />
    </>
  )
}

export function OrgMembersPage() {
  const { t } = useTranslation()
  return (
    <ClubPage title={t('org.members')} intro={({ orgName }) => t('org.membersIntro', { club: orgName })}>
      {({ orgId, orgName }) => <MembersOfClub key={orgId} orgId={orgId} orgName={orgName} />}
    </ClubPage>
  )
}
