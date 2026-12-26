import { useCallback, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { QrCode } from 'lucide-react'
import { useAccountSession, useServices } from '@/app/player/services'
import { getDeviceId } from '@/app/player/device'
import { describeError } from '@/app/player/errors'
import { Alert, Button } from '@/components'
import { CodeField } from '@/components/entry/CodeField'
import { EntryField, EntryFrame, EntryLink, EntryWay } from '@/components/entry/EntryFrame'
import { isNative, kv } from '@/platform'
import { openScannerSettings, qrAvailable, scanQr } from '@/platform/qr'
import { Screen } from '@/features/player/components/Screen'
import { PermissionDisclosure } from '@/features/player/components/PermissionDisclosure'
import { QrScannerOverlay } from '@/features/player/components/QrScannerOverlay'
import { useAuthStore } from '@/lib/auth/store'
import { useToast } from '@/hooks/useToast'
import apiClient from '@/lib/api/client'
import { ApiError, type PlayerAuthResponse } from '@pointfinder/api'
import { parseJoinCode } from '@/features/player/joinCode'
import { bindTagJoin, tagState } from '@/app/player/tagJoin'

const DISCLOSURE_KEY = 'disclosureSeen'

type ScanError = { code: string; message: string }

/** Refusals that another code, or fixing this one, would solve. They belong under the code; the rest sit by the button. */
const CODE_PROBLEMS = new Set(['INVALID_JOIN_CODE', 'REJOIN_CODE_INVALID_OR_EXPIRED', 'GUEST_RESUME_INVALID', 'GAME_ENDED', 'GAME_NOT_ACTIVE', 'TEAM_FULL'])

export default function Join() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { client, account, guestResume } = useServices()
  const session = useAccountSession()
  const toast = useToast()
  const navigate = useNavigate()
  const state = tagState(useLocation().state)
  const active = useRef(false)
  useLayoutEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const [params] = useSearchParams()
  const [joinCode, setJoinCode] = useState(() => parseJoinCode(params.get('code')) ?? params.get('code') ?? '')
  const [displayName, setDisplayName] = useState('')
  const [busy, setBusy] = useState(false)
  const [joined, setJoined] = useState<PlayerAuthResponse | null>(null)
  const [error, setError] = useState<{ text: string; aboutCode: boolean } | null>(null)
  const [scanError, setScanError] = useState<ScanError | null>(null)
  const [scanning, setScanning] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [staleCode, setStaleCode] = useState<string | null>(null)
  const disclosure = useQuery({ queryKey: ['join', DISCLOSURE_KEY], queryFn: () => kv.get(DISCLOSURE_KEY), enabled: isNative(), retry: false })
  const codeInput = useRef<HTMLInputElement>(null)
  const scanAbort = useRef<AbortController | null>(null)
  const scannerRef = useCallback((node: HTMLDivElement | null) => node ? () => scanAbort.current?.abort() : undefined, [])

  async function acceptDisclosure() {
    setAccepted(true)
    await kv.set(DISCLOSURE_KEY, new Date().toISOString()).catch(() => {})
  }

  function reject(text: string, aboutCode: boolean) {
    setError({ text, aboutCode })
    if (!aboutCode) return
    codeInput.current?.focus()
    codeInput.current?.select()
  }

  async function scan() {
    setScanError(null)
    setError(null)
    scanAbort.current?.abort()
    const controller = new AbortController()
    scanAbort.current = controller
    setScanning(true)
    try {
      // Let React replace the opaque join screen before the native camera makes
      // the webview transparent and starts delivering frames underneath it.
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      const text = await scanQr({ signal: controller.signal, windowed: true })
      if (text === null) return
      const code = parseJoinCode(text)
      if (!code) return setScanError({ code: 'invalid', message: t('join.invalidQr') })
      setJoinCode(code)
    } catch (err) {
      const code = (err as { code?: string }).code ?? 'failed'
      setScanError({ code, message: code === 'denied' ? t('join.cameraDisabled') : code === 'unavailable' ? t('join.scanUnavailable') : t('common.unknownError') })
    } finally {
      if (scanAbort.current === controller) scanAbort.current = null
      setScanning(false)
    }
  }

  async function saveJoined(response: PlayerAuthResponse) {
    setBusy(true)
    try {
      const saved = await guestResume.remember(response)
      if (!active.current) return
      const bound = !useAuthStore.getState().isAuthenticated && await bindTagJoin(state, { playerId: response.player.id, teamId: response.team.id, gameId: response.game.id })
      if (!active.current) return
      await client.session.setPlayer(response)
      if (!saved) toast.info(t('join.savingGuestAccess'))
      if (!bound && active.current) navigate('/map', { replace: true })
    } catch {
      setJoined(response)
    } finally {
      setBusy(false)
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || joined) return
    setBusy(true)
    setError(null)
    setScanError(null)
    setStaleCode(null)
    try {
      const deviceId = await getDeviceId()
      const code = joinCode.trim().toUpperCase()
      const operatorCode = /^RJ[A-F0-9]{16}$/.test(code)
      if (operatorCode && (session.kind === 'operator' || useAuthStore.getState().isAuthenticated)) {
        reject(t('join.signedInGuestCode'), true)
        return
      }
      const body = { joinCode: code, displayName: displayName.trim(), deviceId, resumeSecret: operatorCode ? undefined : await guestResume.read(code) ?? undefined }
      // A signed-in phone joins as its account: it gets its own participation back
      // if the account already plays this game, and never becomes a second competitor.
      let res: PlayerAuthResponse
      if (session.kind === 'operator') res = await account.api.account.join(body)
      else if (useAuthStore.getState().isAuthenticated) res = (await apiClient.post<PlayerAuthResponse>('/account/join', body)).data
      else res = await client.api.auth.playerJoin(body)
      await saveJoined(res)
    } catch (cause) {
      const err = isAxiosError(cause) && cause.response ? ApiError.fromResponse(cause.response.status, cause.response.data) : cause
      if (err instanceof ApiError && err.code === 'GUEST_RESUME_INVALID') setStaleCode(joinCode.trim().toUpperCase())
      const code = err instanceof ApiError ? err.code ?? '' : ''
      const offline = err instanceof ApiError ? err.status === 0 : isAxiosError(err)
      reject(
        offline ? t('join.offline') : code === 'GAME_ENDED' ? t('join.gameOver') : code === 'GAME_NOT_ACTIVE' ? t('join.notOpenYet') : describeError(err, t),
        CODE_PROBLEMS.has(code),
      )
    } finally {
      setBusy(false)
    }
  }

  if (joined) return (
    <EntryFrame scene="join" title={t('join.title')}>
      <Alert variant="warning" role="alert">{t('join.retryLocalSave')}</Alert>
      <Button size="lg" className="h-12 text-base" disabled={busy} onClick={() => void saveJoined(joined)}>{t('common.retry')}</Button>
    </EntryFrame>
  )
  if (isNative() && !accepted && disclosure.isPending) return <Screen>{null}</Screen>
  if (isNative() && !accepted && disclosure.isSuccess && !disclosure.data) return <PermissionDisclosure onContinue={() => void acceptDisclosure()} />
  if (scanning) return <div ref={scannerRef}><QrScannerOverlay onBack={() => scanAbort.current?.abort()} caption={t('join.scanQr')} /></div>

  const signedIn = session.kind === 'operator'
  const canScan = qrAvailable()
  return (
    <EntryFrame
      scene="join"
      title={t('join.title')}
      intro={t(signedIn ? 'join.signedInHint' : canScan ? 'join.subtitle' : 'join.subtitleTyped')}
      back={{ to: signedIn || useAuthStore.getState().isAuthenticated ? '/dashboard' : '/' }}
      ways={signedIn ? (
        <EntryWay ask={t('join.playedBefore')}>
          <EntryLink to="/join/recover" data-testid="player-join-recover-link">{t('account.myGames')}</EntryLink>
        </EntryWay>
      ) : (
        <>
          <EntryWay ask={t('join.withAccount')}>
            <EntryLink to="/join/account?mode=signIn&next=/join" state={state} data-testid="player-join-sign-in-link">{t('account.signIn')}</EntryLink>
            <EntryLink to="/join/account?next=/join" state={state} data-testid="player-join-create-link">{t('join.createOne')}</EntryLink>
          </EntryWay>
          <EntryWay ask={t('join.playedBefore')}>
            <EntryLink to="/join/recover" data-testid="player-join-recover-link">{t('recover.title')}</EntryLink>
          </EntryWay>
          <EntryWay ask={t('join.organizing')}>
            <EntryLink to="/login">{t('join.organizerSignIn')}</EntryLink>
          </EntryWay>
        </>
      )}
    >
      {signedIn && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 py-1.5 pl-4 pr-1.5" data-testid="join-signed-in">
          <span className="min-w-0 text-sm"><span className="text-muted-foreground">{t('account.joinAs')}</span> <span className="block truncate font-medium">{session.email}</span></span>
          <Button type="button" variant="ghost" className="h-11" onClick={() => void account.signOut()} data-testid="join-sign-out">{t('account.signOut')}</Button>
        </div>
      )}
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <CodeField
          ref={codeInput}
          id="f-codeLabel"
          label={t('join.codeLabel')}
          value={joinCode}
          onChange={setJoinCode}
          hint={t('join.rejoinHint')}
          error={error?.aboutCode && error.text}
          autoFocus={!canScan && !joinCode}
          data-testid="player-join-code-input"
          action={canScan && (
            <Button type="button" variant="outline" className="h-16 shrink-0 flex-col gap-1 px-3 text-xs" aria-label={t('join.scanQr')} onClick={() => void scan()} data-testid="player-join-scan-btn">
              <QrCode className="h-6 w-6" aria-hidden /> {t('join.scan')}
            </Button>
          )}
        />
        {scanError && (
          <Alert variant="warning" role="alert">
            {scanError.message}
            {scanError.code === 'denied' && (
              <Button type="button" variant="link" size="sm" className="ml-1 h-auto p-0" onClick={() => void openScannerSettings()}>{t('join.openSettings')}</Button>
            )}
          </Alert>
        )}
        {staleCode && <Button type="button" variant="outline" className="h-auto min-h-11 whitespace-normal" onClick={async () => { await guestResume.forget(staleCode); setStaleCode(null); setError(null) }}>{t('join.startFresh')}</Button>}
        <EntryField id="f-nameLabel" label={t('join.nameLabel')} value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={40} autoComplete="name" enterKeyHint="go" autoFocus={!!joinCode && !displayName} data-testid="player-join-name-input" />
        {error && !error.aboutCode && <Alert variant="destructive" role="alert">{error.text}</Alert>}
        <Button size="lg" type="submit" className="h-12 text-base" disabled={busy || !joinCode.trim() || !displayName.trim()} data-testid="player-join-submit-btn">{t(busy ? 'common.loading' : 'join.join')}</Button>
      </form>
    </EntryFrame>
  )
}
