import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '@/app/player/services'
import { EntryFrame, EntryLink, EntryWay } from '@/components/entry/EntryFrame'
import { LoadingState } from '@/components/feedback/LoadingState'
import { Alert } from '@/components/ui/alert'
import { buttonVariants } from '@/components/ui/button'
import { isSigningOut, useSignInMode } from '@/lib/auth/oidc'
import { openExternal } from '@/platform/navigation'
import { cn } from '@/lib/utils/cn'
import { SsoButton } from './SsoButton'

/** Where a sign-out ends, here and coming back from the login service. Nothing on it signs anybody in by itself. */
export function SignedOutPage() {
  const { t } = useTranslation()
  const player = useAuth()
  const state = useLocation().state as { signingOut?: boolean; unreachable?: boolean } | null
  const { mode, accountUrl } = useSignInMode()

  // The mark in the history outlives a reload; the sign-out itself does not.
  if (state?.signingOut && isSigningOut()) {
    return <EntryFrame scene="signin" title={t('auth.sso.signingOut')}><LoadingState className="h-auto" label={t('common.loading')} /></EntryFrame>
  }
  const playing = player.kind === 'player'
  const again = mode === 'password'
    ? <Link to="/login" className={cn(buttonVariants({ size: 'lg' }), 'h-12 text-base')} data-testid="sign-in-again">{t('auth.sso.signInAgain')}</Link>
    : <SsoButton request={playing ? { intent: 'account', next: '/dashboard' } : { intent: 'login', next: '/dashboard' }} variant={playing ? 'outline' : 'default'} data-testid="sign-in-again">{t('auth.sso.signInAgain')}</SsoButton>
  return (
    <EntryFrame
      scene="signin"
      title={t('auth.sso.signedOutTitle')}
      intro={playing ? t('auth.sso.signedOutPlaying') : undefined}
      ways={playing ? undefined : <EntryWay ask={t('auth.playing')}><EntryLink to="/join">{t('auth.haveTeamCode')}</EntryLink></EntryWay>}
    >
      {state?.unreachable && (
        <Alert variant="warning">
          {t('auth.sso.signedOutUnreachable')}{' '}
          {accountUrl && <button type="button" className="min-h-11 font-semibold underline" onClick={() => void openExternal(accountUrl)}>{t('auth.sso.manage')}</button>}
        </Alert>
      )}
      {playing && <Link to="/map" className={cn(buttonVariants({ size: 'lg' }), 'h-12 text-base')} data-testid="back-to-game">{t('auth.sso.backToGame')}</Link>}
      {again}
    </EntryFrame>
  )
}
