import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Download } from 'lucide-react'
import { StatusBadge } from '@/components/status'
import { invoiceTone } from '@/components/billing/standing'
import { formatCents } from '@/lib/clubBilling'
import type { Invoice } from '@/types/billing'

/** One personal invoice: what, when and how much on the line, the rest behind it. */
export function InvoiceRow({ invoice }: { invoice: Invoice }) {
  const { t, i18n } = useTranslation()
  const day = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, { dateStyle: 'medium' })
  const money = (cents: number) => formatCents(cents, invoice.currency, i18n.language)
  const line = (label: ReactNode, value: ReactNode) => (
    <div className="flex flex-wrap justify-between gap-x-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
  return (
    <details className="group">
      <summary className="-mx-4 flex min-h-16 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-accent [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 grow">
          <span className="block font-medium">{invoice.planName ?? t('billing.invoice')}</span>
          <span className="block text-sm text-muted-foreground">{day(invoice.date)}</span>
        </span>
        <span className="font-medium tabular-nums">{money(invoice.amount)}</span>
        <StatusBadge tone={invoiceTone[invoice.status] ?? 'muted'} label={t(`billing.invoiceStatus.${invoice.status}`, invoice.status)} />
        <ChevronDown size={18} aria-hidden className="text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <dl className="grid gap-2 pb-4 text-sm">
        {invoice.billingPeriodStart && invoice.billingPeriodEnd && line(t('billing.billingPeriodLabel'), `${day(invoice.billingPeriodStart)} – ${day(invoice.billingPeriodEnd)}`)}
        {invoice.lineItems.map((item, index) => (
          <div key={index}>{line(item.quantity > 1 ? `${item.description} × ${item.quantity}` : item.description, money(item.amount))}</div>
        ))}
        {invoice.tax > 0 && line(t('billing.tax'), money(invoice.tax))}
        {invoice.refundedAmount > 0 && line(t('billing.refunded'), `−${money(invoice.refundedAmount)}`)}
        {invoice.paymentMethodBrand && invoice.paymentMethodLast4 && line(t('billing.paymentMethodLabel'), <span className="capitalize">{invoice.paymentMethodBrand} ···· {invoice.paymentMethodLast4}</span>)}
        {invoice.pdfUrl && (
          <a href={invoice.pdfUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 justify-self-start font-medium text-primary hover:underline">
            <Download size={16} aria-hidden />
            {t('billing.downloadPdf')}
          </a>
        )}
      </dl>
    </details>
  )
}
