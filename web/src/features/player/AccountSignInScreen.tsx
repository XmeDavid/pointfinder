import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { tagState } from '@/app/player/tagJoin'
import { EntryFrame, EntryLink, EntryWay } from '@/components/entry/EntryFrame'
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
  return (
    <EntryFrame
      scene="join"
      title={t(mode === 'signIn' ? 'account.signInTitle' : 'account.createAccountTitle')}
      intro={t('account.joinSubtitle')}
      back={{ to: '/join', state }}
      ways={
        <EntryWay ask={t('account.ratherNot')}>
          <EntryLink to="/join" state={state}>{t('account.justCode')}</EntryLink>
        </EntryWay>
      }
    >
      <AccountCredentialsForm initialMode={initialMode} onModeChange={setMode} onDone={() => navigate(next, { replace: true, state: next === '/join' ? state : null })} />
    </EntryFrame>
  )
}
