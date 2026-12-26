import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi } from '@/lib/api/admin'
import { workspacesApi } from '@/lib/api/workspaces'
import { getApiErrorMessage } from '@/lib/api/errors'
import { formatClubDate, fromDateInputValue, toDateInputValue } from '@/lib/clubBilling'
import { formatBytes } from '@/lib/utils/formatBytes'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { PageHeader } from '@/components/layout/PageHeader'
import { PageRow, PageSection } from '@/components/layout/PageSection'
import { standingTone } from '@/components/billing/standing'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { FormLabel } from '@/components/ui/form-label'
import { QuotaSummary } from '@/components/billing/QuotaSummary'
import { StatusBadge } from '@/components/status'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { OrgInvoiceList } from '@/components/billing/OrgInvoiceList'
import { AdminGames } from './AdminRows'
import { IssueInvoiceDialog } from './IssueInvoiceDialog'
import { ClubLimitsFields } from './ClubLimitsFields'
import {
  invalidLimitKeys,
  limitsFromOverrides,
  limitsToOverrides,
  unmanagedOverrides,
  type LimitState,
} from './clubLimits'
import type { AdminOrgDetail as AdminOrgDetailModel, UpdateClubRequest } from '@/types/admin'
import type { OrgTier, SubscriptionStatus } from '@/types/organization'

const ORG_TIERS: OrgTier[] = ['free', 'club']
const SUBSCRIPTION_STATUSES: SubscriptionStatus[] = [
  'active',
  'past_due',
  'grace_period',
  'frozen',
  'cancelled',
]

interface Props {
  orgId: string
}

interface FormState {
  name: string
  tier: OrgTier
  status: SubscriptionStatus
  termEnd: string
  adminNote: string
  limits: LimitState
}

function formFrom(org: AdminOrgDetailModel): FormState {
  return {
    name: org.name,
    tier: org.subscriptionTier,
    status: org.subscriptionStatus,
    termEnd: toDateInputValue(org.termEnd),
    adminNote: org.adminNote ?? '',
    limits: limitsFromOverrides(org.quotaOverrides),
  }
}

export function AdminOrgDetail({ orgId }: Props) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()

  const { data: org, isLoading, refetch } = useQuery({
    queryKey: ['admin', 'org', orgId],
    queryFn: () => adminApi.getOrgDetail(orgId),
  })

  const { data: games } = useQuery({
    queryKey: ['admin', 'org', orgId, 'games'],
    queryFn: () => adminApi.getOrgGames(orgId),
    enabled: !!org,
  })

  const { data: invoices } = useQuery({
    queryKey: ['admin', 'org', orgId, 'invoices'],
    queryFn: () => adminApi.listOrgInvoices(orgId),
    enabled: !!org,
  })

  const quota = useQuery({
    queryKey: ['quota', orgId],
    queryFn: () => workspacesApi.getOrgQuota(orgId),
    enabled: !!org,
    retry: false,
  })

  const [form, setForm] = useState<FormState | null>(null)
  const [saved, setSaved] = useState(false)
  const [issuing, setIssuing] = useState(false)
  const [transferTarget, setTransferTarget] = useState('')
  const [confirmingTransfer, setConfirmingTransfer] = useState(false)

  // Seed the form the first time the club arrives, then leave it to the admin.
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  if (org && loadedFor !== org.id) {
    setForm(formFrom(org))
    setLoadedFor(org.id)
  }

  const save = useMutation({
    mutationFn: (data: UpdateClubRequest) => adminApi.updateClub(orgId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'org', orgId] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'orgs'] })
      queryClient.invalidateQueries({ queryKey: ['quota', orgId] })
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    },
  })

  const transfer = useMutation({
    mutationFn: (userId: string) => adminApi.transferOrgOwnership(orgId, userId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'org', orgId] })
      setConfirmingTransfer(false)
      setTransferTarget('')
    },
  })

  const back = { to: '/admin?tab=orgs', label: t('admin.organizations') }
  if (isLoading) return <LoadingState label={t('common.loading')} />
  if (!org || !form) {
    return (
      <>
        <PageHeader title={t('admin.organizations')} back={back} />
        <ErrorState title={t('admin.listError')} retryLabel={t('common.retry')} onRetry={() => void refetch()} />
      </>
    )
  }

  const invalid = invalidLimitKeys(form.limits)
  // Per-deal keys outside the club shape survive a save untouched.
  const extraOverrides = unmanagedOverrides(org.quotaOverrides)
  const resolvedOverrides = { ...extraOverrides, ...limitsToOverrides(form.limits) }
  const canSave = form.name.trim().length >= 2 && invalid.length === 0 && !save.isPending

  const handleSave = () => {
    if (!canSave) return
    save.mutate({
      name: form.name.trim(),
      tier: form.tier,
      status: form.status,
      termEnd: fromDateInputValue(form.termEnd),
      quotaOverrides: resolvedOverrides,
      adminNote: form.adminNote.trim() || null,
    })
  }

  const set = (patch: Partial<FormState>) => setForm({ ...form, ...patch })

  const transferTargetName = org.members.find((m) => m.userId === transferTarget)?.name ?? ''
  const transferCandidates = org.members.filter((m) => m.userId !== org.createdBy)

  return (
    <>
      <PageHeader
        title={org.name}
        back={back}
        intro={
          <span className="flex flex-wrap items-center gap-2" data-testid="admin-org-paid-until">
            <StatusBadge tone={standingTone[org.subscriptionStatus]} label={t(`club.status.${org.subscriptionStatus}`)} />
            {org.termEnd && t('club.paidUntil', { date: formatClubDate(org.termEnd, i18n.language) })}
          </span>
        }
      />

      <PageSection title={t('admin.about')}>
        <PageRow label={t('admin.createdBy')}>{org.createdByName}</PageRow>
        <PageRow label={t('admin.joined')}>{formatClubDate(org.createdAt, i18n.language)}</PageRow>
        <PageRow label={t('admin.address')}>{`/${org.slug}`}</PageRow>
        <PageRow label={t('club.members')}>{org.memberCount}</PageRow>
        <PageRow label={t('admin.games')}>{org.gameCount}</PageRow>
        <PageRow label={t('admin.storage')}>{formatBytes(org.resourceStorageBytes, i18n.language)}</PageRow>
        {org.gracePeriodEnd && <PageRow label={t('admin.gracePeriodEnd')}>{formatClubDate(org.gracePeriodEnd, i18n.language)}</PageRow>}
        {org.stripeCustomerId && <PageRow label={t('admin.stripeCustomerId')}><span className="break-all font-mono text-xs">{org.stripeCustomerId}</span></PageRow>}
      </PageSection>

      <QuotaSummary query={quota} testId="admin-org-overrides-json">
        {org.termEnd && <PageRow label={t('admin.club.termEnd')}>{formatClubDate(org.termEnd, i18n.language)}</PageRow>}
      </QuotaSummary>

      <PageSection title={t('admin.club.dealTitle')}>
        <div className="grid gap-5 py-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <FormLabel htmlFor="admin-org-name">{t('admin.club.name')}</FormLabel>
              <Input id="admin-org-name" data-testid="admin-org-name" value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} className="h-11" />
            </div>
            <div className="grid gap-1.5">
              <FormLabel htmlFor="admin-org-term-end">{t('admin.club.termEnd')}</FormLabel>
              <Input id="admin-org-term-end" data-testid="admin-org-term-end" type="date" value={form.termEnd} onChange={(e) => set({ termEnd: e.target.value })} className="h-11 dark:[color-scheme:dark]" />
            </div>
            <div className="grid gap-1.5">
              <FormLabel htmlFor="admin-org-tier">{t('admin.tier')}</FormLabel>
              <Select id="admin-org-tier" data-testid="admin-org-tier" value={form.tier} onChange={(e) => set({ tier: e.target.value as OrgTier })} className="h-11">
                {ORG_TIERS.map((tier) => <option key={tier} value={tier}>{t(`club.tier.${tier}`)}</option>)}
              </Select>
            </div>
            <div className="grid gap-1.5">
              <FormLabel htmlFor="admin-org-status">{t('admin.status')}</FormLabel>
              <Select id="admin-org-status" data-testid="admin-org-status" value={form.status} onChange={(e) => set({ status: e.target.value as SubscriptionStatus })} className="h-11">
                {SUBSCRIPTION_STATUSES.map((status) => <option key={status} value={status}>{t(`club.status.${status}`)}</option>)}
              </Select>
            </div>
          </div>

          <div className="grid gap-1.5">
            <FormLabel htmlFor="admin-org-note" optional>
              {t('admin.adminNote', 'Admin Note')}
            </FormLabel>
            <Textarea
              id="admin-org-note"
              data-testid="admin-org-note"
              value={form.adminNote}
              onChange={(e) => set({ adminNote: e.target.value })}
              rows={2}
              className="min-h-0"
            />
          </div>

          <section>
            <h3 className="mb-3 font-semibold">{t('admin.limits.title')}</h3>
            <ClubLimitsFields
              value={form.limits}
              onChange={(limits) => set({ limits })}
              invalidKeys={invalid}
              disabled={save.isPending}
            />
          </section>

          <div className="flex items-center gap-3">
            <Button className="h-11" onClick={handleSave} disabled={!canSave} loading={save.isPending} data-testid="admin-org-save">
              {save.isPending ? t('common.saving', 'Saving...') : t('common.save')}
            </Button>
            {saved && (
              <span className="text-sm text-success" data-testid="admin-org-saved">
                {t('common.saved')}
              </span>
            )}
            {save.isError && (
              <span className="text-sm text-destructive" role="alert">
                {getApiErrorMessage(save.error, t('common.serverError'))}
              </span>
            )}
          </div>
        </div>
      </PageSection>

      <PageSection title={t('club.invoices.title')}>
        <OrgInvoiceList invoices={invoices ?? []} testId="admin-org-invoices" />
        <div className="py-3">
          <Button variant="outline" className="h-11" onClick={() => setIssuing(true)} data-testid="admin-org-issue-invoice">{t('admin.invoice.issueAction')}</Button>
        </div>
      </PageSection>

      <PageSection title={t('club.members')}>
        {org.members.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">{t('admin.noMembers')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {org.members.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                <div className="min-w-0 grow basis-48">
                  <p className="break-words font-medium">
                    {member.name}
                    {member.userId === org.createdBy && <span className="ml-2 text-sm font-normal text-muted-foreground">{t('club.owner')}</span>}
                  </p>
                  <p className="break-words text-sm text-muted-foreground">{member.email}</p>
                </div>
                <p className="text-sm text-muted-foreground">{t('admin.joinedOn', { date: formatClubDate(member.joinedAt, i18n.language) })}</p>
              </li>
            ))}
          </ul>
        )}

        <div className="py-4" data-testid="admin-org-transfer">
          <p className="font-medium">{t('club.transfer.title')}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t('club.transfer.desc')}</p>
          {transferCandidates.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t('club.transfer.noCandidates')}</p>
          ) : (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Select
                value={transferTarget}
                onChange={(e) => setTransferTarget(e.target.value)}
                aria-label={t('club.transfer.pickMember')}
                data-testid="admin-org-transfer-target"
                className="h-11 max-w-sm"
              >
                <option value="">{t('club.transfer.pickMember')}</option>
                {transferCandidates.map((m) => (
                  <option key={m.userId} value={m.userId}>{m.name} — {m.email}</option>
                ))}
              </Select>
              <Button
                variant="outline"
                className="h-11"
                disabled={!transferTarget || transfer.isPending}
                onClick={() => setConfirmingTransfer(true)}
                data-testid="admin-org-transfer-btn"
              >
                {t('club.transfer.action')}
              </Button>
            </div>
          )}
          {transfer.isError && (
            <p className="mt-2 text-sm text-destructive" role="alert" data-testid="admin-org-transfer-error">
              {getApiErrorMessage(transfer.error, t('common.serverError'))}
            </p>
          )}
        </div>
      </PageSection>

      <AdminGames games={games} />

      <IssueInvoiceDialog orgId={orgId} open={issuing} onClose={() => setIssuing(false)} />

      <ConfirmDeleteDialog
        open={confirmingTransfer}
        variant="default"
        onConfirm={() => transfer.mutate(transferTarget)}
        onCancel={() => setConfirmingTransfer(false)}
        title={t('club.transfer.title')}
        description={t('club.transfer.confirm', { name: transferTargetName, club: org.name })}
        confirmLabel={t('club.transfer.action')}
      />
    </>
  )
}
