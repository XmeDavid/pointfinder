import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@pointfinder/api'
import { useAccountSession, useAuth, useServices } from '@/app/player/services'
import { getDeviceId } from '@/app/player/device'
import { describeError } from '@/app/player/errors'
import { Button, ConfirmDeleteDialog, Scene } from '@/components'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { Notice } from '@/features/player/components/Notice'
import { Screen } from '@/features/player/components/Screen'
import { AccountCredentialsForm } from '@/features/player/components/AccountCredentialsForm'
import { SsoButton } from '@/features/auth/SsoButton'
import { ssoFailure } from '@/features/auth/ssoFailure'
import { takeGuestToSave, useSignInMode } from '@/lib/auth/oidc'
import { useSignOut } from '@/lib/auth/useSignOut'

type Conflict = { teamName: string; sameTeam: boolean }

/**
 * PF-02: save the current participation to the phone's account, in place. The
 * phone signs in (or creates the account) once and stays signed in; the player
 * session never changes. When the account already plays this game elsewhere,
 * the player can switch this phone to that participation once the queue is empty.
 */
export default function AccountScreen() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { t: tAuth } = useTranslation(undefined, { keyPrefix: 'auth' })
  const { t: tAll } = useTranslation()
  const auth = useAuth()
  const session = useAccountSession()
  const { client, queue, account: accountServices } = useServices()
  const queries = useQueryClient()
  const navigate = useNavigate()
  const link = useQuery({ queryKey: ['account', 'link'], queryFn: () => client.api.player.account(), enabled: auth.kind === 'player' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const { mode, retry, retrying } = useSignInMode()
  const { signOutAccount } = useSignOut()
  const failure = useSearchParams()[0].get('authError')

  const signedInEmail = session.kind === 'operator' ? session.email : null

  /** Read at the moment it matters: right after a page load the screen does not know its queue yet. */
  const unsynced = async () => (auth.kind === 'player' ? (await queue.view(auth.gameId)).pending.length : 0)

  /** Link the current row to the phone's account, by session token. */
  async function save() {
    setBusy(true)
    setError(null)
    try {
      const token = await accountServices.accessToken()
      if (!token) throw new Error('No account session')
      const linked = await client.api.player.linkAccount({ accountAccessToken: token, createAccount: false })
      if (accountServices.session.current.kind !== 'operator') {
        // Signed out while the link was in flight: do not leave the game attached to an account this phone no longer holds.
        await client.api.player.unlinkAccount(token).catch(() => {})
        return
      }
      queries.setQueryData(['account', 'link'], linked)
      void queries.invalidateQueries({ queryKey: ['account', 'me'] })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACCOUNT_ALREADY_IN_GAME') {
        // Switching phones replaces the session, which would orphan anything still queued here.
        const waiting = await unsynced().catch(() => null)
        if (waiting === null) setError(t('common.unknownError'))
        else if (waiting > 0) setError(t('account.switchBlocked', { count: waiting }))
        else setConflict({ teamName: err.fieldErrors.teamName ?? '', sameTeam: err.fieldErrors.sameTeam === 'true' })
      } else if (err instanceof ApiError && err.code === 'PLAYER_ALREADY_LINKED') {
        setError(t('account.alreadyLinked'))
      } else {
        setError(describeError(err, t))
      }
    } finally {
      setBusy(false)
    }
  }

  // Back from the login service: the person asked to save this game before they left, so it happens
  // without a second tap. Only for that guest, and only once.
  const playerId = auth.kind === 'player' ? auth.playerId : null
  const saveNow = useRef(save)
  useEffect(() => { saveNow.current = save })
  const ready = !!playerId && link.data?.linked === false && signedInEmail !== null
  useEffect(() => {
    if (!ready) return
    void takeGuestToSave(playerId).then((wanted) => { if (wanted) return saveNow.current() })
  }, [ready, playerId])

  /** Replace this phone's guest session with the account's existing participation. */
  async function switchDevice() {
    if (auth.kind !== 'player') return
    setConflict(null)
    setBusy(true)
    setError(null)
    try {
      const waiting = await unsynced()
      if (waiting > 0) return setError(t('account.switchBlocked', { count: waiting }))
      const recovered = await accountServices.api.account.recover(auth.gameId, await getDeviceId(), auth.token)
      await client.session.setPlayer(recovered)
      navigate('/map', { replace: true })
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setBusy(false)
    }
  }

  if (auth.kind !== 'player') return null

  return (
    <Screen back={{ to: '/settings', label: t('settings.title') }} title={link.data?.linked ? t('account.linked') : t('account.title')}>
      {link.isLoading && <LoadingState label={t('common.loading')} />}
      {link.isError && <ErrorState title={describeError(link.error, t)} retryLabel={t('common.retry')} onRetry={() => void link.refetch()} />}

      {link.data?.linked && (
        <div className="flex flex-col gap-4" data-testid="account-linked">
          <Scene name="approved" size={180} className="self-center" />
          <p className="text-lg text-muted-foreground">{t('account.linkedHint')} <span className="font-medium text-foreground">{link.data.email}</span>.</p>
          {!link.data.emailVerified && <p className="text-base text-muted-foreground" data-testid="account-unverified">{t('settings.emailUnverified')}</p>}
          <Button type="button" size="lg" className="h-12 text-base" onClick={() => navigate('/map')}>{t('result.backToMap')}</Button>
        </div>
      )}

      {link.data && !link.data.linked && signedInEmail && (
        <div className="flex flex-col gap-4" data-testid="account-save-to">
          <p className="text-lg"><span className="text-muted-foreground">{t('account.signedInAs')}</span> <span className="font-medium">{signedInEmail}</span></p>
          <p className="text-base text-muted-foreground">{t('account.saveToAccountHint')}</p>
          {error && <Notice tone="destructive">{error}</Notice>}
          <Button type="button" className="h-auto min-h-12 whitespace-normal text-base" disabled={busy} onClick={() => void save()} data-testid="account-save">{t('account.saveToAccount', { email: signedInEmail })}</Button>
          <Button type="button" size="lg" variant="ghost" className="text-base" disabled={busy} onClick={() => void signOutAccount()} data-testid="account-not-you">{t('account.notYou')}</Button>
        </div>
      )}

      {link.data && !link.data.linked && !signedInEmail && (
        <>
          <p className="-mt-1 text-lg text-muted-foreground">{t('account.subtitle')}</p>
          {mode === 'password' && <AccountCredentialsForm initialName={auth.displayName} onDone={save} />}
          {mode === 'loading' && <LoadingState label={t('common.loading')} />}
          {mode === 'unreachable' && <ErrorState title={t('common.offline')} retryLabel={t('common.retry')} retrying={retrying} onRetry={retry} />}
          {mode === 'oidc' && (
            <div className="flex flex-col gap-3" data-testid="account-sso">
              {failure && <Notice tone="destructive">{tAll(ssoFailure(failure))}</Notice>}
              <SsoButton request={{ intent: 'account', next: '/account', guest: auth.playerId, anotherAccount: failure === 'blocked' }} data-testid="account-sso-continue">{tAuth('sso.accountButton')}</SsoButton>
              <p className="text-base text-muted-foreground">{tAuth('sso.accountHint')}</p>
            </div>
          )}
        </>
      )}

      <ConfirmDeleteDialog
        open={conflict !== null}
        onCancel={() => setConflict(null)}
        onConfirm={() => void switchDevice()}
        title={t('account.alreadyInGameTitle')}
        description={conflict?.sameTeam ? t('account.alreadyInGameSameTeam', { team: conflict.teamName }) : t('account.alreadyInGame', { team: conflict?.teamName ?? '' })}
        confirmLabel={t('account.switchDevice')}
        variant="default"
      />
    </Screen>
  )
}
