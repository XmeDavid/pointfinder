import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router-dom'
import { EntryFrame } from '@/components/entry/EntryFrame'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils/cn'

/** A phone only hands a link to the app when it leads to another site, so .pt offers .ch and .ch offers .pt. */
function appLink(host: string, path: string): string {
  if (host === 'pointfinder.pt') return `https://pointfinder.ch${path}`
  if (host === 'pointfinder.ch') return `https://pointfinder.pt${path}`
  return path
}

/** The app opens by itself on this address. This is what its browser shows when the phone does not switch. */
export function NativeCallbackPage() {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  const failed = new URLSearchParams(search).has('error')
  return (
    <EntryFrame scene="signin" title={t(failed ? 'auth.sso.failedTitle' : 'auth.sso.appTitle')} intro={t(failed ? 'auth.sso.appFailed' : 'auth.sso.appHint')}>
      <a href={appLink(window.location.hostname, pathname + search)} className={cn(buttonVariants({ size: 'lg' }), 'h-12 text-base')} data-testid="open-app">{t('auth.sso.openApp')}</a>
    </EntryFrame>
  )
}
