import { useCallback, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BrandLockup } from '@/components/brand'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { SUPPORTED_LANGUAGES, type Language } from '@pointfinder/i18n'
import { Button, ConfirmDeleteDialog, Label, Select, buttonVariants } from '@/components'
import { GameStatusBadge } from '@/components/status'
import { useAccountSession, useAuth, useServices } from '@/app/player/services'
import { getDeviceId } from '@/app/player/device'
import { describeError } from '@/app/player/errors'
import { useSignOut } from '@/lib/auth/useSignOut'
import { getThemePreference, setThemePreference, type ThemePreference } from '@/lib/theme'
import { onPushPermissionChange, pushPermission, requestPushPermission } from '@/platform/push'
import { usePlayerGame } from '@/features/player/usePlayerGame'
import { Notice } from '@/features/player/components/Notice'
import { Screen } from '@/features/player/components/Screen'
import { usePlayerTour } from '@/features/player/components/PlayerTour'
import { contentLanguageName } from '@/lib/contentLanguage'

const LANGUAGE_LABELS: Record<Language, string> = { en: 'English', pt: 'Português', de: 'Deutsch' }

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-2 flex flex-col gap-2">
      <h2 className="text-xl font-bold">{title}</h2>
      <div className="divide-y divide-border rounded-xl border border-border bg-card">{children}</div>
    </section>
  )
}

function Row({ label, value, testId }: { label: string; value: React.ReactNode; testId?: string }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5">
      <span className="text-base text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right text-base font-medium tabular-nums [overflow-wrap:anywhere]" data-testid={testId}>{value}</span>
    </div>
  )
}

/** Preferences, who you are in this game, progress, and the two ways out: leave the game or delete the account. */
export default function SettingsScreen() {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const auth = useAuth()
  const { client, account: accountServices, guestResume } = useServices()
  const { signOutAccount } = useSignOut()
  const navigate = useNavigate()
  const game = usePlayerGame()
  const [theme, setTheme] = useState<ThemePreference>(() => getThemePreference())
  const { data: deviceId } = useQuery({ queryKey: ['platform', 'deviceId'], queryFn: getDeviceId, staleTime: Infinity })
  const { data: push = 'unavailable' } = useQuery({ queryKey: ['platform', 'push'], queryFn: pushPermission })
  const queries = useQueryClient()
  const pushRef = useCallback((node: HTMLDivElement | null) => node ? onPushPermissionChange(() => { void queries.invalidateQueries({ queryKey: ['platform', 'push'] }) }) : undefined, [queries])
  const [leaving, setLeaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const link = useQuery({ queryKey: ['account', 'link'], queryFn: () => client.api.player.account(), enabled: auth.kind === 'player' })
  const session = useAccountSession()
  const [accountAction, setAccountAction] = useState<'signOut' | 'unlink' | null>(null)
  const [verificationSent, setVerificationSent] = useState(false)

  async function resendVerification() {
    try { await accountServices.api.account.resendVerification(); setVerificationSent(true) } catch (err) { setError(describeError(err, t)) }
  }
  async function unlink() {
    setAccountAction(null)
    try {
      const token = await accountServices.accessToken()
      if (!token || auth.kind !== 'player') { setError(t('join.unlinkSignIn')); return }
      await client.api.player.unlinkAccount(token)
      guestResume.reset(auth.playerId)
      await link.refetch()
    } catch (err) { setError(describeError(err, t)) }
  }

  if (auth.kind !== 'player') return null

  const language = (i18n.resolvedLanguage ?? i18n.language ?? 'en').slice(0, 2) as Language
  const status = game.snapshot?.game.status ?? auth.gameStatus

  async function leaveGame() {
    setLeaving(false)
    await client.session.logout()
    navigate('/', { replace: true })
  }

  async function deleteAccount() {
    setDeleting(false)
    setBusy(true)
    setError(null)
    try {
      await client.api.player.deleteMe()
      await client.session.logout()
      navigate('/', { replace: true })
    } catch (err) {
      setError(describeError(err, t) || t('settings.deleteAccountFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen back={{ to: '/map', label: t('map.title') }} title={t('settings.title')}>
      <Section title={t('settings.account')}>
        {!link.data ? (
          <Row label={t('settings.account')} value={link.isError ? t('common.offline') : '…'} testId="settings-account-unknown" />
        ) : link.data.linked ? (
          <div className="flex flex-col gap-2 px-4 py-4" data-testid="settings-account-linked">
            <p className="text-base"><span className="text-muted-foreground">{t('settings.savedTo')}</span> <span className="font-medium">{link.data.email}</span></p>
            {!link.data.emailVerified && (
              <div className="flex flex-wrap items-center gap-2 text-base text-muted-foreground" data-testid="settings-account-unverified">
                <span>{verificationSent ? t('account.verificationSent') : t('settings.emailUnverified')}</span>
                {!verificationSent && session.kind === 'operator' && <Button type="button" variant="link" size="lg" className="px-0 text-base" onClick={() => void resendVerification()} data-testid="settings-resend-verification">{t('account.resendVerification')}</Button>}
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              {session.kind === 'operator' && session.email.toLowerCase() === link.data?.email?.toLowerCase()
                ? <Button type="button" variant="outline" size="lg" className="bg-card px-4" onClick={() => setAccountAction('unlink')} data-testid="settings-unlink">{t('account.unlink')}</Button>
                : <Link to="/join/account?mode=signIn&next=/settings" className="inline-flex min-h-11 items-center text-base text-primary underline">{t('join.unlinkSignIn')}</Link>}
              {session.kind === 'operator' && <Button type="button" variant="outline" size="lg" className="bg-card px-4" onClick={() => setAccountAction('signOut')} data-testid="settings-sign-out">{t('account.signOut')}</Button>}
              <Link to="/profile" className="inline-flex min-h-11 items-center px-3 text-base font-medium">{t("settings.manageAccount")}</Link>
            </div>
          </div>
        ) : session.kind === 'operator' ? (
          <div className="flex flex-col gap-2 px-4 py-4" data-testid="settings-account-signed-in">
            <p className="text-base"><span className="text-muted-foreground">{t('account.signedInAs')}</span> <span className="font-medium">{session.email}</span></p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link to="/account" className={buttonVariants({ className: 'h-auto min-h-11 whitespace-normal text-base' })} data-testid="settings-save-progress">{t('account.saveToAccount', { email: session.email })}</Link>
              <Button type="button" variant="outline" size="lg" className="bg-card px-4" onClick={() => setAccountAction('signOut')} data-testid="settings-sign-out">{t('account.signOut')}</Button>
            </div>
          </div>
        ) : (
          <Link to="/account" className="flex min-h-16 items-center gap-3 px-4 py-3" data-testid="settings-save-progress">
            <span className="flex-1">
              <span className="block text-base font-semibold">{t('settings.saveProgress')}</span>
              <span className="block text-base text-muted-foreground">{t('settings.saveProgressHint')}</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        )}
      </Section>

      <Section title={t('settings.app')}>
        <div className="flex flex-col gap-2 px-4 py-4">
          <Label htmlFor="language">{t('settings.language')}</Label>
          <Select id="language" className="h-11 text-base" value={language} onChange={(e) => void i18n.changeLanguage(e.target.value)}>
            {SUPPORTED_LANGUAGES.map((code) => <option key={code} value={code}>{LANGUAGE_LABELS[code]}</option>)}
          </Select>
          <Label htmlFor="theme" className="mt-2">{t('settings.theme')}</Label>
          <Select id="theme" className="h-11 text-base" value={theme} onChange={(e) => { const next = e.target.value as ThemePreference; setTheme(next); setThemePreference(next) }}>
            <option value="system">{t('settings.themeSystem')}</option>
            <option value="light">{t('settings.themeLight')}</option>
            <option value="dark">{t('settings.themeDark')}</option>
          </Select>
        </div>
        <div ref={pushRef}>
        <Row
          label={t('settings.notifications')}
          testId="settings-push-status"
          value={push === 'granted' ? t('settings.notificationsOn') : push === 'denied' ? t('settings.notificationsBlocked') : push === 'unavailable' ? t('settings.notificationsUnavailable') : t('settings.notificationsOff')}
        />
        {push === 'prompt' && (
          <div className="flex flex-col gap-2 px-4 py-3">
            <p className="text-base text-muted-foreground">{t('settings.notificationsHint')}</p>
            <Button type="button" size="lg" variant="outline" className="bg-card" onClick={() => void requestPushPermission().then(value => queries.setQueryData(['platform', 'push'], value)).catch(() => {})} data-testid="settings-enable-push-btn">{t('settings.enableNotifications')}</Button>
          </div>
        )}
        </div>
      </Section>

      <Section title={t('settings.currentGame')}>
        <Row label={t('settings.game')} value={game.snapshot?.game.name ?? auth.gameName} />
        {/* OW-33: what the organizer wrote the challenges in; separate from the app language above. */}
        {game.snapshot && (
          <Row
            label={t('settings.contentLanguage')}
            value={contentLanguageName(game.snapshot.game.contentLanguage, i18n.language) ?? t('settings.contentLanguageUnknown')}
            testId="settings-content-language"
          />
        )}
        <Row label={t('settings.status')} value={<GameStatusBadge status={status} />} />
        <Row label={t('settings.team')} value={<span className="inline-flex items-center gap-2"><span className="inline-block h-3 w-3 rounded-full border border-border" style={{ background: auth.teamColor }} aria-hidden />{auth.teamName}</span>} />
        <Row label={t('settings.name')} value={auth.displayName} />
        <Row label={t('settings.completed')} value={game.logbook ? <><span data-testid="settings-completed">{game.logbook.summary.completed}</span> / <span data-testid="settings-total-bases">{game.logbook.summary.total}</span></> : '…'} />
      </Section>

      <Section title={t('settings.device')}>
        <Row label={t('settings.deviceId')} value={<span className="font-mono text-xs">{deviceId ? `${deviceId.slice(0, 8)}…` : '…'}</span>} />
        <Row label={t('settings.pendingActions')} value={game.pending.length} testId="settings-pending-actions" />
      </Section>

      <Section title={t('settings.help')}>
        <Button variant="ghost" className="w-full min-h-12 justify-start px-4 text-base" onClick={()=>{usePlayerTour.getState().start();navigate("/map")}} data-testid="settings-how-it-works">{t("settings.howItWorks")}</Button>
        <Link to="/privacy" className="flex min-h-12 items-center px-4 py-2.5 text-base font-medium">{t('settings.privacyPolicy')}</Link>
      </Section>

      {error && <Notice tone="destructive" role="alert">{error}</Notice>}

      <div className="mt-auto flex flex-col gap-2 pt-4">
        <Button variant="outline" size="lg" className="h-12 bg-card text-base" onClick={() => setLeaving(true)} disabled={busy}>{t('settings.leaveGame')}</Button>
        {link.data?.linked === false && session.kind !== "operator" && <Button variant="ghost" size="lg" className="text-base text-destructive" onClick={() => setDeleting(true)} disabled={busy}>
          {busy ? t('settings.deletingAccount') : t('settings.deleteAccount')}
        </Button>}
        <BrandLockup size={20} className="mx-auto pt-2 text-sm text-muted-foreground" textClassName="font-medium" />
      </div>

      <ConfirmDeleteDialog
        open={accountAction === 'signOut'}
        onCancel={() => setAccountAction(null)}
        onConfirm={() => { setAccountAction(null); void signOutAccount() }}
        title={t('account.signOutConfirmTitle')}
        description={t('account.signOutConfirm')}
        confirmLabel={t('account.signOut')}
        variant="default"
      />
      <ConfirmDeleteDialog
        open={accountAction === 'unlink'}
        onCancel={() => setAccountAction(null)}
        onConfirm={() => void unlink()}
        title={t('account.unlinkTitle')}
        description={t('account.unlinkConfirm')}
        confirmLabel={t('account.unlink')}
        variant="default"
      />
      <ConfirmDeleteDialog
        open={leaving}
        title={game.pending.length > 0 ? t('settings.leaveGameUnsyncedTitle') : t('settings.leaveGameTitle')}
        description={game.pending.length > 0 ? t('settings.leaveGameUnsyncedMessage', { count: game.pending.length }) : t('settings.leaveGameMessage')}
        confirmLabel={t('settings.leaveGame')}
        variant={game.pending.length > 0 ? 'destructive' : 'default'}
        onCancel={() => setLeaving(false)}
        onConfirm={() => void leaveGame()}
      />
      <ConfirmDeleteDialog
        open={deleting}
        title={t('settings.deleteAccountTitle')}
        description={t('settings.deleteAccountMessage')}
        confirmLabel={t('settings.deleteAccountConfirm')}
        onCancel={() => setDeleting(false)}
        onConfirm={() => void deleteAccount()}
      />
    </Screen>
  )
}
