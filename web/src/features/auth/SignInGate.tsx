import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EntryFrame } from '@/components/entry/EntryFrame'
import { LoadingState } from '@/components/feedback/LoadingState'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useSignInMode } from '@/lib/auth/oidc'

/** Shows the page for the sign-in this server offers: `children` with the login service, `password` without. */
export function SignInGate({ password, children }: { password: ReactNode; children: ReactNode }) {
  const { t } = useTranslation()
  const { mode, retry, retrying } = useSignInMode()
  if (mode === 'password') return password
  if (mode === 'oidc') return children
  return (
    <EntryFrame scene="signin" title={t('auth.signIn')}>
      {mode === 'loading' ? <LoadingState className="h-auto" label={t('common.loading')} /> : (
        <>
          <Alert>{t('auth.offline')}</Alert>
          <Button size="lg" className="h-12 text-base" loading={retrying} onClick={retry} data-testid="sso-retry">{t('common.retry')}</Button>
        </>
      )}
    </EntryFrame>
  )
}
