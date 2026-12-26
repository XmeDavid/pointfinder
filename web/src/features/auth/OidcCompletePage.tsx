import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { useServices } from '@/app/player/services'
import { EntryFrame } from '@/components/entry/EntryFrame'
import { LoadingState } from '@/components/feedback/LoadingState'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { failurePath, pendingSignIn } from '@/lib/auth/oidc'
import { finishFailure, finishSignIn, type FinishFailure } from './finishSignIn'

/** Where the login service brings people back. Usually gone before anybody reads it. */
export function OidcCompletePage() {
  const { t } = useTranslation()
  const services = useServices()
  const navigate = useNavigate()
  const { search, hash } = useLocation()
  const [failure, setFailure] = useState<FinishFailure | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let shown = true
    finishSignIn(services, search, hash).then(
      ({ to, state }) => { if (shown) navigate(to, { replace: true, state }) },
      async (error) => {
        const kind = finishFailure(error)
        // Nothing left to repeat: the page this began on offers a new start.
        const start = kind === 'gone' ? failurePath('1', await pendingSignIn()) : null
        if (!shown) return
        if (start) navigate(start, { replace: true })
        else setFailure(kind)
      },
    )
    return () => { shown = false }
  }, [services, navigate, search, hash, attempt])

  if (!failure) return <EntryFrame scene="signin" title={t('auth.signingIn')}><LoadingState className="h-auto" label={t('common.loading')} /></EntryFrame>
  return (
    <EntryFrame scene="signin" title={t('auth.sso.failedTitle')}>
      <Alert>{t(failure === 'offline' ? 'auth.offline' : 'auth.serverError')}</Alert>
      <Button size="lg" className="h-12 text-base" data-testid="sso-retry" onClick={() => { setFailure(null); setAttempt((n) => n + 1) }}>
        {t('common.retry')}
      </Button>
    </EntryFrame>
  )
}
