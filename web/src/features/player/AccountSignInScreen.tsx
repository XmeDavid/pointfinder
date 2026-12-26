import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { tagState } from '@/app/player/tagJoin'
import { EntryFrame, EntryLink, EntryWay } from '@/components/entry/EntryFrame'
import { Alert } from '@/components'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { useAuth } from '@/app/player/services'
import { SsoButton } from '@/features/auth/SsoButton'
import { ssoFailure } from '@/features/auth/ssoFailure'
import { useSignInMode } from '@/lib/auth/oidc'
import { AccountCredentialsForm, type AccountMode } from '@/features/player/components/AccountCredentialsForm'

/** Sign in or create an account before joining; `next` says where to continue. */
export default function AccountSignInScreen() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const navigate = useNavigate()
  const state = tagState(useLocation().state)
  const [params] = useSearchParams()
  // Same-origin paths only: a second slash or a backslash would resolve to another host.
  const next = /^\/(?![/\\])/.test(params.get('next') ?? '') ? params.get('next')! : '/join'
  const initialMode: AccountMode = params.get('mode') === 'signIn' ? 'signIn' : 'create'
  const [mode, setMode] = useState(initialMode)
  const { t: tAll } = useTranslation()
  const player = useAuth()
  const signIn = useSignInMode()
  const failure = params.get('authError')
  // The try began on the save page of a game that is still open here, so that is where it goes on.
  if (failure && next === '/account' && player.kind === 'player') return <Navigate to={`/account?authError=${encodeURIComponent(failure)}`} replace />
  return (
    <EntryFrame
      scene="join"
      title={t(signIn.mode === 'oidc' ? 'account.signInTitle' : mode === 'signIn' ? 'account.signInTitle' : 'account.createAccountTitle')}
      intro={t('account.joinSubtitle')}
      back={{ to: '/join', state }}
      ways={
        <EntryWay ask={t('account.ratherNot')}>
          <EntryLink to="/join" state={state}>{t('account.justCode')}</EntryLink>
        </EntryWay>
      }
    >
      {signIn.mode === 'password' && <AccountCredentialsForm initialMode={initialMode} onModeChange={setMode} onDone={() => navigate(next, { replace: true, state: next === '/join' ? state : null })} />}
      {signIn.mode === 'loading' && <LoadingState className="h-auto" label={t('common.loading')} />}
      {signIn.mode === 'unreachable' && <ErrorState className="h-auto" title={t('common.offline')} retryLabel={t('common.retry')} retrying={signIn.retrying} onRetry={signIn.retry} />}
      {signIn.mode === 'oidc' && (
        <div className="flex flex-col gap-3" data-testid="account-sso">
          {failure && <Alert>{tAll(ssoFailure(failure))}</Alert>}
          <SsoButton request={{ intent: 'account', next, state: next === '/join' ? state : null, anotherAccount: failure === 'blocked' }} data-testid="account-sso-continue">{tAll('auth.sso.accountButton')}</SsoButton>
          <p className="text-sm text-muted-foreground">{tAll('auth.sso.accountHint')}</p>
        </div>
      )}
    </EntryFrame>
  )
}
