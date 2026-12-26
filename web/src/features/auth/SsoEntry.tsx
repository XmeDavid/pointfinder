import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { EntryFrame } from '@/components/entry/EntryFrame'
import { LoadingState } from '@/components/feedback/LoadingState'
import { Alert } from '@/components/ui/alert'
import { mayJump, startSignIn, type SignInRequest } from '@/lib/auth/oidc'
import { isNative } from '@/platform/runtime'
import { ssoFailure } from './ssoFailure'
import { SsoButton } from './SsoButton'

interface SsoEntryProps {
  title: string
  request: SignInRequest
  /** Why the last try failed, from the address. */
  failure: string | null
  ways: ReactNode
}

/**
 * Passes people on to the login service without a stop. After a failed try, a sign-out or two trips
 * within half a minute it stays and shows a button instead, so nobody goes round in circles.
 */
export function SsoEntry({ title, request, failure, ways }: SsoEntryProps) {
  const { t } = useTranslation()
  const [stage, setStage] = useState<'leaving' | 'inBrowser' | 'waiting' | 'failed'>(() => (!failure && navigator.onLine !== false && mayJump() ? 'leaving' : 'waiting'))
  const left = useRef(false)

  useEffect(() => {
    if (stage !== 'leaving' || left.current) return
    left.current = true
    startSignIn(request, true).then(
      () => { if (isNative()) setStage('inBrowser') },
      () => setStage('failed'),
    )
  }, [stage, request])

  if (stage === 'leaving') return <EntryFrame scene="signin" title={title}><LoadingState className="h-auto" label={t('auth.sso.opening')} /></EntryFrame>
  if (stage === 'inBrowser') {
    return (
      <EntryFrame scene="signin" title={t('auth.sso.browserTitle')} intro={t('auth.sso.browserHint')} ways={ways}>
        <SsoButton request={request} variant="outline" data-testid="sso-continue">{t('auth.sso.browserAgain')}</SsoButton>
      </EntryFrame>
    )
  }
  const reason = stage === 'failed' ? '1' : failure
  return (
    <EntryFrame scene="signin" title={title} ways={ways}>
      {reason && <Alert>{t(ssoFailure(reason))}</Alert>}
      <SsoButton request={{ ...request, anotherAccount: reason === 'blocked' }} data-testid="sso-continue">
        {reason === 'blocked' ? t('auth.sso.otherAccount') : reason ? t('common.retry') : title}
      </SsoButton>
    </EntryFrame>
  )
}
