import { useTranslation } from 'react-i18next'
import { Scene } from '@/components/illustration/Scene'
import { PageHeader } from '@/components/layout/PageHeader'
import { buttonVariants } from '@/components/ui/button'
import { contactHref } from '@/lib/contact'
import { cn } from '@/lib/utils/cn'

const includes = ['org.clubIncludesMembers', 'org.clubIncludesResources', 'org.clubIncludesLimits', 'org.clubIncludesInvoice']

/**
 * Clubs are sales-led: this page explains what a club is and hands the reader a way to reach us
 * instead of offering a self-serve checkout.
 */
export function CreateOrgPage() {
  const { t } = useTranslation()
  return (
    <div data-testid="create-org-page" className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div>
        <PageHeader title={t('org.clubTitle')} intro={t('org.clubIntro')} back={{ to: '/dashboard?view=organize', label: t('dashboard.yourGames') }} />
        <h2 className="font-display text-xl font-bold">{t('org.clubIncludesTitle')}</h2>
        <ul className="mt-3 grid list-disc gap-2 pl-5 marker:text-muted-foreground">
          {includes.map((item) => <li key={item}>{t(item)}</li>)}
        </ul>
        <a href={contactHref()} data-testid="create-org-contact" className={cn(buttonVariants({ size: 'lg' }), 'mt-7')}>{t('org.clubContact')}</a>
        <p className="mt-3 max-w-md text-sm text-muted-foreground">{t('org.clubContactHint')}</p>
      </div>
      <Scene name="club" size={360} className="mx-auto max-w-full max-lg:w-48" />
    </div>
  )
}
