import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { adminApi } from '@/lib/api/admin'
import type { AdminUserDetail as AdminUserDetailModel } from '@/types/admin'
import { formatBytes } from '@/lib/utils/formatBytes'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { PageHeader } from '@/components/layout/PageHeader'
import { PageRow, PageSection } from '@/components/layout/PageSection'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { AdminGames, PlanLabel } from './AdminRows'
import { ClubLimitsFields } from './ClubLimitsFields'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import {
  PERSONAL_LIMIT_FIELDS,
  invalidLimitKeys,
  limitsFromOverrides,
  limitsToOverrides,
  unmanagedOverrides,
  type LimitState,
} from './clubLimits'

const USER_TIERS = ['free', 'pro']
const SUBSCRIPTION_STATUSES = ['active', 'past_due', 'grace_period', 'frozen', 'cancelled']

interface Props {
  userId: string
}

export function AdminUserDetail({ userId }: Props) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()

  const { data: user, isLoading, refetch } = useQuery({
    queryKey: ['admin', 'user', userId],
    queryFn: () => adminApi.getUserDetail(userId),
  })

  const { data: games } = useQuery({
    queryKey: ['admin', 'user', userId, 'games'],
    queryFn: () => adminApi.getUserGames(userId),
    enabled: !!user,
  })

  const [tier, setTier] = useState('')
  const [status, setStatus] = useState('')
  const [limits, setLimits] = useState<LimitState>({})
  const [blockReason, setBlockReason] = useState('')
  const [confirmBlock, setConfirmBlock] = useState(false)
  const [adminNote, setAdminNote] = useState('')
  const [saved, setSaved] = useState(false)

  // Initialise form once data loads
  const [formInit, setFormInit] = useState(false)
  if (user && !formInit) {
    setTier(user.subscriptionTier)
    setStatus(user.subscriptionStatus)
    setLimits(limitsFromOverrides(user.quotaOverrides, PERSONAL_LIMIT_FIELDS))
    setAdminNote(user.adminNote ?? '')
    setFormInit(true)
  }

  const override = useMutation({
    mutationFn: (data: Record<string, unknown>) =>
      adminApi.overrideUserSubscription(userId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'user', userId] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] })
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    },
  })

  // Owner decision 2026-09-24: admins can block abusive accounts.
  const accountChanged = (next: AdminUserDetailModel) => {
    queryClient.setQueryData(['admin', 'user', userId], next)
    void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] })
    void queryClient.invalidateQueries({ queryKey: ['admin', 'publications'] })
    setBlockReason('')
  }
  const block = useMutation({ mutationFn: (reason: string) => adminApi.blockUser(userId, reason), onSuccess: accountChanged })
  const unblock = useMutation({ mutationFn: () => adminApi.unblockUser(userId), onSuccess: accountChanged })

  // Keys the form cannot show (set by hand before it existed) survive a save.
  const invalidLimits = invalidLimitKeys(limits, PERSONAL_LIMIT_FIELDS)
  const handleSave = () => {
    if (invalidLimits.length > 0) return
    // Always send the map: the server reads null as "leave unchanged", so resetting the last
    // override to the tier default needs an explicit empty map.
    const merged = { ...unmanagedOverrides(user?.quotaOverrides, PERSONAL_LIMIT_FIELDS), ...limitsToOverrides(limits, PERSONAL_LIMIT_FIELDS) }
    override.mutate({ tier, status, quotaOverrides: merged, adminNote: adminNote || null })
  }

  const back = { to: '/admin?tab=users', label: t('admin.users') }
  if (isLoading) return <LoadingState label={t('common.loading')} />
  if (!user) {
    return (
      <>
        <PageHeader title={t('admin.users')} back={back} />
        <ErrorState title={t('admin.listError')} retryLabel={t('common.retry')} onRetry={() => void refetch()} />
      </>
    )
  }
  const day = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, { dateStyle: 'long' })

  return (
    <>
      <PageHeader title={user.name} intro={user.email} back={back} />

      <PageSection title={t('admin.about')}>
        <PageRow label={t('admin.subscription')}><span className="flex flex-wrap items-center gap-2"><PlanLabel tier={user.subscriptionTier} status={user.subscriptionStatus} /></span></PageRow>
        {user.billingCycle && <PageRow label={t('admin.billingCycle')}>{t(`billingProgress.cycle.${user.billingCycle}`, user.billingCycle)}</PageRow>}
        {user.currentPeriodEnd && <PageRow label={t('admin.periodEnd')}>{day(user.currentPeriodEnd)}</PageRow>}
        {user.gracePeriodEnd && <PageRow label={t('admin.gracePeriodEnd')}>{day(user.gracePeriodEnd)}</PageRow>}
        <PageRow label={t('profile.role')}>{t(`profile.roles.${user.role}`, user.role)}</PageRow>
        <PageRow label={t('admin.joined')}>{day(user.createdAt)}</PageRow>
        <PageRow label={t('admin.games')}>{user.gameCount}</PageRow>
        <PageRow label={t('admin.organizations')}>{user.orgCount}</PageRow>
        <PageRow label={t('admin.storage')}>{formatBytes(user.resourceStorageBytes, i18n.language)}</PageRow>
      </PageSection>

      <PageSection title={t('admin.overrides')}>
        <div className="grid gap-5 py-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="admin-user-tier">{t('admin.tier')}</Label>
              <Select id="admin-user-tier" value={tier} onChange={(e) => setTier(e.target.value)} className="h-11">
                {USER_TIERS.map((value) => <option key={value} value={value}>{t(`club.tier.${value}`)}</option>)}
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="admin-user-status">{t('admin.status')}</Label>
              <Select id="admin-user-status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-11">
                {SUBSCRIPTION_STATUSES.map((value) => <option key={value} value={value}>{t(`club.status.${value}`)}</option>)}
              </Select>
            </div>
          </div>

          <div>
            <h3 className="mb-3 font-semibold">{t('admin.limits.title')}</h3>
            <ClubLimitsFields
              value={limits}
              onChange={setLimits}
              invalidKeys={invalidLimits}
              disabled={override.isPending}
              fields={PERSONAL_LIMIT_FIELDS}
              data-testid="user-limits"
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="admin-user-note">{t('admin.adminNote')}</Label>
            <Textarea id="admin-user-note" value={adminNote} onChange={(e) => setAdminNote(e.target.value)} rows={2} className="min-h-0" />
          </div>

          <div className="flex items-center gap-3">
            <Button
              className="h-11"
              onClick={handleSave}
              disabled={override.isPending || invalidLimits.length > 0}
              loading={override.isPending}
            >
              {override.isPending ? t('common.saving', 'Saving...') : t('admin.saveOverrides', 'Save Overrides')}
            </Button>
            {saved && (
              <span className="text-sm text-success">{t('admin.overridesSaved', 'Overrides saved')}</span>
            )}
            {override.isError && (
              <span className="text-sm text-destructive">{t('common.serverError', 'An error occurred.')}</span>
            )}
          </div>
        </div>
      </PageSection>

      {/* Blocking (owner decision 2026-09-24) */}
      <PageSection title={t('admin.block.title')}>
        <div className="py-5">
        {user.role === 'admin' ? (
          <p className="text-sm text-muted-foreground">{t('admin.block.notForAdmins')}</p>
        ) : user.blockedAt ? (
          <div className="space-y-3" data-testid="admin-user-blocked">
            <p className="text-sm text-foreground break-words">
              {t('admin.block.blocked', {
                date: new Date(user.blockedAt).toLocaleDateString(i18n.language),
                reason: user.blockedReason ?? '',
              })}
            </p>
            <p className="text-xs text-muted-foreground">{t('admin.block.unblockHint')}</p>
            <Button variant="outline" className="min-h-11" onClick={() => unblock.mutate()} loading={unblock.isPending} disabled={unblock.isPending}>
              {t('admin.block.unblock')}
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t('admin.block.intro')}</p>
            <div>
              <label htmlFor="admin-block-reason" className="block text-sm font-medium text-foreground mb-1">{t('admin.block.reason')}</label>
              <Textarea
                id="admin-block-reason"
                value={blockReason}
                maxLength={500}
                rows={2}
                onChange={(e) => setBlockReason(e.target.value)}
                disabled={block.isPending}
              />
            </div>
            <Button
              variant="destructive"
              className="min-h-11"
              disabled={!blockReason.trim() || block.isPending}
              loading={block.isPending}
              onClick={() => setConfirmBlock(true)}
              data-testid="admin-user-block"
            >
              {t('admin.block.block')}
            </Button>
          </div>
        )}
        {(block.isError || unblock.isError) && (
          <p role="alert" className="mt-2 text-sm text-destructive">{t('admin.block.error')}</p>
        )}
        <ConfirmDeleteDialog
          open={confirmBlock}
          title={t('admin.block.confirmTitle', { name: user.name })}
          description={t('admin.block.confirmDescription')}
          confirmLabel={t('admin.block.block')}
          onCancel={() => setConfirmBlock(false)}
          onConfirm={() => {
            setConfirmBlock(false)
            block.mutate(blockReason.trim())
          }}
        />
        </div>
      </PageSection>

      <AdminGames games={games} />
    </>
  )
}
