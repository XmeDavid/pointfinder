import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAccountSession, useServices } from '@/app/player/services'
import { getDeviceId } from '@/app/player/device'
import { describeError } from '@/app/player/errors'
import { Alert, Button, buttonVariants, cn } from '@/components'
import { EntryFrame, EntryLink, EntryWay } from '@/components/entry/EntryFrame'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { useSignOut } from '@/lib/auth/useSignOut'
import { GameStatusBadge } from '@/components/status'

/** PF-01: the signed-in account's games, each one a tap away on this phone. */
export default function RecoverScreen() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const session = useAccountSession()
  const { client, account } = useServices()
  const { signOutAccount } = useSignOut()
  const navigate = useNavigate()
  const me = useQuery({ queryKey: ['account', 'me'], queryFn: () => account.api.account.me(), enabled: session.kind === 'operator' })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function recover(gameId: string) {
    setBusy(gameId)
    setError(null)
    try {
      const res = await account.api.account.recover(gameId, await getDeviceId())
      await client.session.setPlayer(res)
      navigate('/map', { replace: true })
    } catch (err) {
      setError(describeError(err, t))
    } finally {
      setBusy(null)
    }
  }

  return (
    <EntryFrame
      scene="signin"
      title={t('recover.title')}
      intro={session.kind === 'operator' ? undefined : t('recover.subtitle')}
      back={{ to: '/join' }}
      ways={
        <EntryWay ask={t('recover.noAccount')}>
          <EntryLink to="/join">{t('recover.rejoinCode')}</EntryLink>
        </EntryWay>
      }
    >
      {session.kind !== 'operator' && (
        <Link to="/join/account?mode=signIn&next=/join/recover" className={cn(buttonVariants({ size: 'lg' }), 'h-12 text-base')} data-testid="recover-sign-in">{t('account.signIn')}</Link>
      )}

      {session.kind === 'operator' && (
        <>
          <p className="text-sm"><span className="text-muted-foreground">{t('account.signedInAs')}</span> <span className="font-medium">{session.email}</span></p>
          {me.isLoading && <LoadingState label={t('common.loading')} />}
          {me.isError && <ErrorState title={describeError(me.error, t)} retryLabel={t('common.retry')} onRetry={() => void me.refetch()} />}
          {me.data && me.data.participations.length === 0 && <EmptyState title={t('account.noGames')} data-testid="recover-empty" />}
          {me.data && me.data.participations.length > 0 && (
            <ul className="divide-y divide-border rounded-lg border border-border" aria-label={t('account.myGames')} data-testid="recover-list">
              {me.data.participations.map((p) => (
                <li key={p.playerId} className="flex items-center justify-between gap-3 px-4 py-3" data-testid={`recover-game-${p.gameId}`}>
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{p.gameName}</span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground"><span className="inline-block h-2.5 w-2.5 rounded-full border border-border" style={{ background: p.teamColor }} aria-hidden />{p.teamName} <GameStatusBadge status={p.gameStatus} /></span>
                  </span>
                  <Button type="button" className="h-11" disabled={busy !== null || p.gameStatus === 'ended'} onClick={() => void recover(p.gameId)} data-testid={`recover-btn-${p.gameId}`}>{t('account.getBack')}</Button>
                </li>
              ))}
            </ul>
          )}
          {error && <Alert variant="destructive" role="alert">{error}</Alert>}
          <Button type="button" variant="ghost" className="h-11" onClick={() => void signOutAccount()} data-testid="recover-sign-out">{t('account.notYou')}</Button>
        </>
      )}
    </EntryFrame>
  )
}
