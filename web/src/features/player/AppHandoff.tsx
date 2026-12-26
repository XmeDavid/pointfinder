import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { buildBaseEntryLink, buildJoinLink } from '@pointfinder/game-core'
import { BrandLockup } from '@/components/brand'
import { Alert, buttonVariants, cn } from '@/components'
import { useAccountSession, useAuth } from '@/app/player/services'
import { appStoreUrl, GOOGLE_PLAY_URL } from '@/lib/appDownloads'
import { Screen } from './components/Screen'

export function AppHandoff({ code = null, baseId = null, invalid = false, rescan = false }: { code?: string | null; baseId?: string | null; invalid?: boolean; rescan?: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp.handoff' })
  const auth = useAuth()
  const account = useAccountSession()
  const { t: accountText } = useTranslation(undefined, { keyPrefix: 'playerApp.account' })
  const [attempted, setAttempted] = useState(false)
  const host = window.location.hostname === 'pointfinder.pt' ? 'pointfinder.ch' : 'pointfinder.pt'
  const action = (secondary = false) => cn(buttonVariants({ variant: secondary ? 'outline' : 'default', size: 'lg' }), 'h-auto min-h-12 whitespace-normal break-words py-3 text-center')
  return <Screen>
    <BrandLockup size={28} />
    <h1 className="text-2xl font-semibold text-balance" data-testid="player-app-handoff">{t('title')}</h1>
    <p className="text-muted-foreground">{t(rescan ? 'rescan' : 'description')}</p>
    {invalid && <Alert variant="warning" role="alert">{t('invalid')}</Alert>}
    {code && <p>{t('manual')} <strong className="block break-all font-mono text-xl">{code}</strong></p>}
    {!code && !invalid && !rescan && <p>{t('ask')}</p>}
    <a href={baseId ? buildBaseEntryLink(baseId, host) : buildJoinLink(code, host)} referrerPolicy="no-referrer" onClick={() => setAttempted(true)} className={action()}>{t('open')}</a>
    <p role="status" className="text-muted-foreground">{t(attempted ? 'notOpened' : 'install')}</p>
    <a href={appStoreUrl()} referrerPolicy="no-referrer" className={action(true)}>{t('ios')}</a>
    <a href={GOOGLE_PLAY_URL} referrerPolicy="no-referrer" className={action(true)}>{t('android')}</a>
    {auth.kind === 'player' && <Link className={action(true)} to="/map">{t('continue')}</Link>}
    {account.kind === 'operator' && <>
      <p className="break-words" data-testid="join-signed-in">{accountText('signedInAs')} {account.email}</p>
      <Link className={action(true)} to="/join/recover" data-testid="player-join-recover-link">{accountText('myGames')}</Link>
    </>}
  </Screen>
}
