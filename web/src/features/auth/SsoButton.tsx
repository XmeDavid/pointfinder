import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '@/components/ui/alert'
import { Button, type ButtonProps } from '@/components/ui/button'
import { startSignIn, type SignInRequest } from '@/lib/auth/oidc'
import { isNative } from '@/platform/runtime'

/** Leaves for the login service. On a phone the browser opens, so the page stays and says where to go on. */
export function SsoButton({ request, children, className = 'h-12 text-base', size = 'lg', ...props }: Omit<ButtonProps, 'onClick' | 'loading'> & { request: SignInRequest; children: ReactNode }) {
  const { t } = useTranslation()
  const [state, setState] = useState<'ready' | 'leaving' | 'inBrowser' | 'offline' | 'failed'>('ready')

  async function go() {
    if (navigator.onLine === false) return setState('offline')
    setState('leaving')
    try {
      await startSignIn(request)
      if (isNative()) setState('inBrowser')
    } catch {
      setState('failed')
    }
  }

  return (
    <>
      <Button type="button" size={size} className={className} loading={state === 'leaving'} onClick={() => void go()} {...props}>{children}</Button>
      {state === 'inBrowser' && <p role="status" className="text-sm text-muted-foreground">{t('auth.sso.browserHint')}</p>}
      {(state === 'offline' || state === 'failed') && <Alert>{t(state === 'offline' ? 'auth.offline' : 'auth.sso.failed')}</Alert>}
    </>
  )
}
