import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import axios from '@/platform/axios'
import { API_URL } from '@/platform/config'
import { EntryFrame, EntryLink, EntryWay } from '@/components/entry/EntryFrame'
import { LoadingState } from '@/components/feedback/LoadingState'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { SsoButton } from './SsoButton'
import { ssoFailure } from './ssoFailure'

interface Invite { email: string | null; orgName: string | null; inviterName: string | null; gameName: string | null }

/** An invitation, shown before anybody has to sign in: who invited you, and to what. */
export function InvitePage({ token }: { token: string }) {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const failure = params.get('authError')
  const invite = useQuery({
    queryKey: ['invite', token],
    queryFn: () => axios.get<Invite>(`${API_URL}/auth/invite/${encodeURIComponent(token)}`).then((r) => r.data),
    retry: false,
  })
  const ways = (
    <EntryWay ask={t('auth.playing')}>
      <EntryLink to="/join">{t('auth.haveTeamCode')}</EntryLink>
    </EntryWay>
  )

  if (invite.isPending) return <EntryFrame scene="welcome" title={t('auth.sso.inviteTitle')}><LoadingState className="h-auto" label={t('common.loading')} /></EntryFrame>
  if (invite.isError) {
    const refused = axios.isAxiosError(invite.error) && !!invite.error.response && invite.error.response.status < 500 && invite.error.response.status !== 429
    return (
      <EntryFrame
        scene="signin"
        title={t(refused ? 'auth.sso.inviteGoneTitle' : 'auth.sso.inviteTitle')}
        intro={refused ? t('auth.sso.inviteGone') : undefined}
        ways={<>
          <EntryWay ask={t('auth.haveAccount')}><EntryLink to="/login">{t('auth.signIn')}</EntryLink></EntryWay>
          {ways}
        </>}
      >
        {!refused && (
          <>
            <Alert>{t(axios.isAxiosError(invite.error) && !invite.error.response ? 'auth.offline' : 'auth.serverError')}</Alert>
            <Button size="lg" className="h-12 text-base" loading={invite.isFetching} onClick={() => void invite.refetch()} data-testid="sso-retry">{t('common.retry')}</Button>
          </>
        )}
      </EntryFrame>
    )
  }

  const { email, orgName, inviterName, gameName } = invite.data
  const place = gameName ? t('auth.sso.inviteGame', { game: gameName }) : orgName ? t('auth.sso.inviteOrg', { org: orgName }) : t('auth.sso.inviteAny')
  const wrongAddress = failure === 'inviteAddress'
  return (
    <EntryFrame scene="welcome" title={inviterName ? t('auth.sso.inviteFrom', { name: inviterName }) : t('auth.sso.inviteTitle')} intro={place} ways={ways}>
      <div className="contents" data-testid="invite-preview">
        {email && !wrongAddress && <p className="text-pretty text-sm text-muted-foreground">{t('auth.sso.inviteFor')} <span className="break-words font-medium text-foreground">{email}</span></p>}
        {failure && <Alert>{wrongAddress ? t('auth.sso.inviteAddress', { email: email ?? '' }) : t(ssoFailure(failure))}</Alert>}
        <SsoButton request={{ intent: 'invite', inviteToken: token, anotherAccount: wrongAddress || failure === 'blocked' }} data-testid="invite-accept">
          {wrongAddress || failure === 'blocked' ? t('auth.sso.otherAccount') : t('auth.sso.inviteAccept')}
        </SsoButton>
      </div>
    </EntryFrame>
  )
}
