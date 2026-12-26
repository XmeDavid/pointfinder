import { useTranslation } from 'react-i18next'
import { ExternalLink, FileText } from 'lucide-react'
import { StatusBadge } from '@/components/status'
import { EmptyState } from '@/components/feedback/EmptyState'
import { formatCents, formatClubDate } from '@/lib/clubBilling'
import type { OrgInvoice } from '@/types/billing'
import { invoiceTone } from './standing'

interface Props {
  invoices: OrgInvoice[]
  /** Distinguishes the admin copy from the club's own, for tests and anchors. */
  testId?: string
}

/**
 * A club's invoices, as the admin panel and the club's own billing tab both
 * show them: what was billed, whether it is paid, and the two Stripe links a
 * treasurer needs. Rows are read-only — an invoice's life is Stripe's.
 */
export function OrgInvoiceList({ invoices, testId = 'org-invoices' }: Props) {
  const { t, i18n } = useTranslation()

  if (invoices.length === 0) {
    return <EmptyState density="compact" title={t('club.invoices.empty')} />
  }

  const link = 'grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground'
  return (
    <ul className="divide-y divide-border" data-testid={testId}>
      {invoices.map((invoice) => {
        const paid = formatClubDate(invoice.paidAt, i18n.language)
        const due = formatClubDate(invoice.dueAt, i18n.language)
        return (
          <li key={invoice.id} data-testid={`${testId}-row`} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <div className="min-w-0 grow basis-56">
              <p className="break-words font-medium">{invoice.description}</p>
              <p className="text-sm text-muted-foreground">
                {paid
                  ? t('club.invoices.paidOn', { date: paid })
                  : due
                    ? t('club.invoices.dueOn', { date: due })
                    : t('club.invoices.noDueDate')}
                {' · '}
                {t('club.invoices.term', { count: invoice.termMonths })}
              </p>
            </div>
            <span className="font-medium tabular-nums">{formatCents(invoice.amountCents, invoice.currency, i18n.language)}</span>
            <StatusBadge tone={invoiceTone[invoice.status] ?? 'muted'} label={t(`billing.invoiceStatus.${invoice.status}`, invoice.status)} />
            <div className="-mr-3 ml-auto flex sm:ml-0">
              {invoice.hostedInvoiceUrl && (
                <a href={invoice.hostedInvoiceUrl} target="_blank" rel="noreferrer" aria-label={t('club.invoices.openHosted')} title={t('club.invoices.openHosted')} className={link}>
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
              {invoice.invoicePdf && (
                <a href={invoice.invoicePdf} target="_blank" rel="noreferrer" aria-label={t('club.invoices.openPdf')} title={t('club.invoices.openPdf')} className={link}>
                  <FileText className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
