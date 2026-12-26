import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ClubTermSummary } from '@/components/billing/ClubTermSummary'
import { OrgInvoiceList } from '@/components/billing/OrgInvoiceList'
import { QuotaSummary } from '@/components/billing/QuotaSummary'
import { standingTone } from '@/components/billing/standing'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { PageRow, PageSection } from '@/components/layout/PageSection'
import { StatusBadge } from '@/components/status'
import { BillingCycleToggle } from '@/components/ui/billing-cycle-toggle'
import { Button, buttonVariants } from '@/components/ui/button'
import { useCreateCheckout, useCreatePortal } from '@/hooks/mutations/useBillingMutations'
import { useBillingStatus } from '@/hooks/queries/useBillingStatus'
import { useInvoices } from '@/hooks/queries/useInvoices'
import { useOrgInvoices } from '@/hooks/queries/useOrganization'
import { useQuota } from '@/hooks/queries/useQuota'
import { useWorkspaces } from '@/hooks/queries/useWorkspaces'
import { contactHref } from '@/lib/contact'
import { CHECKOUT_CYCLE, formatPrice, PERSONAL_PRICE_EUR, type BillingCycleOption } from '@/lib/pricing'
import { cn } from '@/lib/utils/cn'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import { hasPermission, OrgPermission } from '@/types/organization'
import { InvoiceRow } from './InvoiceRow'

function ProUpgrade() {
  const { t, i18n } = useTranslation()
  const checkout = useCreateCheckout()
  const [cycle, setCycle] = useState<BillingCycleOption>('monthly')
  const yearly = cycle === 'yearly'
  return (
    <PageSection title={t('billing.proPlan')} hint={t('billing.proDesc')} data-testid="billing-personal-upgrade">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 py-5">
        <div>
          <BillingCycleToggle value={cycle} onChange={setCycle} label={t('billing.billingCycleLabel')} monthlyLabel={t('billing.monthly')} yearlyLabel={t('billing.yearly')} className="mb-3 [&>button]:min-h-10 [&>button]:px-4" />
          <p className="font-display text-3xl font-bold" data-testid="billing-pro-price">
            {formatPrice(PERSONAL_PRICE_EUR[cycle], i18n.language)}
            <span className="font-sans text-base font-normal text-muted-foreground"> {t(yearly ? 'billing.perYear' : 'billing.perMonth')}</span>
          </p>
          <p className="text-sm text-muted-foreground" data-testid="billing-pro-savings">{t(yearly ? 'billing.yearlySavings' : 'billing.yearlyOffer')}</p>
        </div>
        <Button size="lg" loading={checkout.isPending} data-testid="billing-subscribe-pro" onClick={() => checkout.mutate({ plan: 'pro', cycle: CHECKOUT_CYCLE[cycle] })}>
          {t('billing.subscribe')}
        </Button>
        {checkout.isError && <p className="w-full text-sm text-destructive" role="alert">{t('common.serverError')}</p>}
      </div>
    </PageSection>
  )
}

function PersonalInvoices() {
  const { t } = useTranslation()
  const query = useInvoices()
  const invoices = query.data?.pages.flatMap((page) => page.invoices) ?? []
  return (
    <PageSection title={t('billing.history')}>
      {query.isLoading && <LoadingState label={t('common.loading')} />}
      {query.isError && <ErrorState title={t('billing.invoicesError')} retryLabel={t('common.retry')} onRetry={() => void query.refetch()} />}
      {query.isSuccess && invoices.length === 0 && <p className="py-4 text-sm text-muted-foreground">{t('billing.noInvoices')}</p>}
      {invoices.map((invoice) => <InvoiceRow key={invoice.id} invoice={invoice} />)}
      {query.hasNextPage && (
        <div className="py-2">
          <Button variant="ghost" className="-ml-3 h-11" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{t('billing.loadMore')}</Button>
        </div>
      )}
    </PageSection>
  )
}

export function BillingTab() {
  const { t, i18n } = useTranslation()
  const active = useWorkspaceContext((s) => s.active)
  const quotaQuery = useQuota()
  const { data: billing } = useBillingStatus()
  const { data: workspaces } = useWorkspaces()
  const portal = useCreatePortal()
  const orgId = active.type === 'org' ? active.orgId : undefined
  const quota = quotaQuery.data
  const tier = quota?.tier

  // A club is invoiced by us. Its invoices are readable by a member who holds MANAGE_BILLING, and
  // by nobody else in the workspace; only a personal subscription has a Stripe portal.
  const club = orgId ? workspaces?.organizations.find((org) => org.id === orgId) : undefined
  const seesClubInvoices = club != null && hasPermission(club.permissions, OrgPermission.MANAGE_BILLING)
  const clubInvoices = useOrgInvoices(orgId, seesClubInvoices)

  return (
    <>
      <QuotaSummary query={quotaQuery}>
        {tier && (
          <PageRow
            label={t('billing.currentPlan')}
            action={!orgId && tier === 'pro' && (
              <Button variant="outline" className="h-11" loading={portal.isPending} onClick={() => portal.mutate()} data-testid="billing-manage-subscription">
                {t('billing.manageSub')}
              </Button>
            )}
          >
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-display text-lg font-bold">{t(`club.tier.${tier}`, tier)}</span>
              {!orgId && tier !== 'free' && billing && <StatusBadge tone={standingTone[billing.status]} label={t(`club.status.${billing.status}`, billing.status)} />}
              {orgId && <ClubTermSummary status={club?.status ?? quota?.status} termEnd={club?.termEnd ?? quota?.termEnd} testId="billing-club-term" />}
            </span>
          </PageRow>
        )}
        {!orgId && billing?.billingCycle && (
          <PageRow label={t('billing.billingPeriod')}>{t(`billingProgress.cycle.${billing.billingCycle}`, billing.billingCycle)}</PageRow>
        )}
        {!orgId && billing?.currentPeriodEnd && (
          <PageRow label={t('admin.periodEnd')}>{new Date(billing.currentPeriodEnd).toLocaleDateString(i18n.language, { dateStyle: 'long' })}</PageRow>
        )}
      </QuotaSummary>

      {!orgId && tier === 'free' && <ProUpgrade />}

      {/* Clubs are sales-led: no self-serve club checkout lives in the product. */}
      <PageSection title={t('billing.clubPlan')} hint={t('billing.clubDesc')} data-testid="billing-club-info">
        <div className="py-5">
          <ul className="grid list-disc gap-1.5 pl-5 text-sm marker:text-muted-foreground">
            <li>{t('billing.clubIncludesMembers')}</li>
            <li>{t('billing.clubIncludesResources')}</li>
            <li>{t('billing.clubIncludesInvoice')}</li>
          </ul>
          <a href={contactHref()} data-testid="billing-club-contact" className={cn(buttonVariants({ variant: 'outline' }), 'mt-4 h-11')}>{t('billing.clubContact')}</a>
        </div>
      </PageSection>

      {!orgId && <PersonalInvoices />}
      {seesClubInvoices && (
        <PageSection title={t('club.invoices.title')} data-testid="billing-club-invoices">
          {clubInvoices.isLoading && <LoadingState label={t('common.loading')} />}
          {clubInvoices.isError && <ErrorState title={t('billing.invoicesError')} retryLabel={t('common.retry')} onRetry={() => void clubInvoices.refetch()} />}
          {clubInvoices.data && <OrgInvoiceList invoices={clubInvoices.data} testId="club-invoices" />}
        </PageSection>
      )}
    </>
  )
}
