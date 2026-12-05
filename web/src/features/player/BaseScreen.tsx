import { useCallback, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { ChevronLeft, Nfc, QrCode } from 'lucide-react'
import { compareInstants, insideWideRing, missingPreviousBase, parseTagUrl, proofTypeForMethod, type CheckInProof } from '@pointfinder/game-core'
import { BaseSequenceBadge } from '@/components/status/BaseSequenceBadge'
import { BaseRouteNotice } from './components/BaseRouteNotice'
import type { SubmissionResponse } from '@pointfinder/api'
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Label, Skeleton, Textarea } from '@/components'
import { usePlayerGame, type ActionResult } from '@/features/player/usePlayerGame'
import { challengeForBase } from '@/features/player/logbook'
import { nfcErrorMessage, scanTag } from '@/platform/nfc'
import { scanQr } from '@/platform/qr'
import { isNative } from '@/platform'
import { Screen } from '@/features/player/components/Screen'
import { BaseStatusBadge } from '@/features/player/components/BaseStatusBadge'
import { RichContent } from '@/features/player/components/RichContent'
import { SubmissionResult, type SubmissionOutcome } from '@/features/player/components/SubmissionResult'
import { MediaAnswer } from '@/features/player/components/MediaAnswer'
import { ChoiceAnswer } from '@/features/player/components/ChoiceAnswer'
import { BaseQuiz } from './components/BaseQuiz'
import { SyncBanner } from '@/features/player/components/SyncBanner'
import { LocationCheckInPanel } from '@/features/player/components/LocationCheckInPanel'
import { QrScannerOverlay } from '@/features/player/components/QrScannerOverlay'
import { describeError, describeFailedAction } from '@/app/player/errors'
import { useAuth, useServices } from '@/app/player/services'
import { captureTag, capturedTag, tagNavigation } from '@/app/player/tagVisit'
import { useLocationStore } from '@/app/player/locationStore'

type Notice = { tone: 'success' | 'info' | 'warning' | 'destructive'; text: string }

/** One base: check in by tag, then solve its challenge. Reached from the logbook or straight from a tag tap. */
export default function BaseScreen() {
  const { baseId } = useParams()
  const auth = useAuth()
  return <BaseContent key={`${auth.kind === 'player' ? auth.playerId : ''}:${baseId}`} />
}

function submissionOutcome(status?: string | null): SubmissionOutcome | null {
  if (status === 'correct' || status === 'approved' || status === 'rejected') return status
  return status === 'pending' || status === 'submitted' ? 'pending' : null
}

function BaseContent() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { baseId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const game = usePlayerGame()
  const { queue } = useServices()
  const [missingNumber, setMissingNumber] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [answer, setAnswer] = useState('')
  const [lastSubmission, setLastSubmission] = useState<SubmissionResponse | null>(null)
  const [outcome, setOutcome] = useState<SubmissionOutcome | null>(null)
  const autoToken = useRef<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const scanAbort = useRef<AbortController | null>(null)
  const fix = useLocationStore((s) => s.fix)
  const claimable = useLocationStore((s) => s.claimable[baseId] === true)
  const dwell = useLocationStore((s) => s.dwell[baseId])
  const scannerRef = useCallback((node: HTMLDivElement | null) => { if (node) return () => scanAbort.current?.abort() }, [])

  const entry = game.logbook?.entries.find((e) => e.baseId === baseId) ?? null
  const view = entry?.kind === 'open' ? entry.view : null
  const challenge = game.data && game.teamId ? challengeForBase(game.data, baseId, game.teamId) : null
  const status = view?.effectiveStatus ?? 'not_visited'
  const method = view?.checkInMethod ?? 'NFC'
  const radiusM = view?.checkInRadiusM ?? 15
  const needsCheckIn = status === 'not_visited' || Boolean(game.route?.enabled && !view?.checkedInAt && !game.pending.some((a) => a.type === 'check_in' && a.baseId === baseId && a.state !== 'failed'))
  const gameStatus = game.snapshot?.game.status ?? 'live'
  const gameLive = gameStatus === 'live'
  const needsPresence = Boolean(challenge?.requirePresenceToSubmit) && isNative()
  // One attempt per team: a wrong choice answer closes the question.
  const isChoice = challenge?.answerType === 'single_choice' || challenge?.answerType === 'multiple_choice'
  const pendingSubmission = game.pending.find((a) => a.type === 'submission' && !a.submissionKind && a.baseId === baseId)
  const draft = pendingSubmission?.type === 'submission' && !pendingSubmission.submissionKind && pendingSubmission.challengeId === challenge?.id && pendingSubmission.lastErrorCode === 'MEDIA_RESELECT_REQUIRED' ? pendingSubmission : undefined
  const latestSubmission = game.snapshot?.submissions.filter((s) => s.baseId === baseId).sort((a, b) => compareInstants(b.submittedAt, a.submittedAt))[0]
  const serverSubmission = !lastSubmission || latestSubmission?.id === lastSubmission.id || compareInstants(latestSubmission?.submittedAt, lastSubmission.submittedAt) >= 0
    ? latestSubmission : undefined
  // Queue and snapshot updates keep an open result current after reconnect or review.
  const displayedOutcome = pendingSubmission
    ? pendingSubmission.state === 'failed' ? null : 'queued'
    : submissionOutcome(serverSubmission?.status) ?? (outcome === 'queued' ? null : outcome)

  function report(result: ActionResult, kind: 'check_in' | 'submit') {
    if (result.state === 'failed') {
      if (result.code === 'PREVIOUS_BASE_REQUIRED') {
        const number = Number(result.details?.nextRequiredBaseNumber)
        if (Number.isInteger(number) && number > 0) {
          setMissingNumber(number)
          return setNotice(null)
        }
        return setNotice({ tone: 'warning', text: result.error })
      }
      return setNotice({ tone: 'destructive', text: result.code === 'ROUTE_STATE_UNAVAILABLE' ? t('baseOrder.unknownRoute') : result.code === 'PREVIOUS_CHECK_IN_FAILED' ? t('baseOrder.dependencyFailed') : describeFailedAction(result.code, result.details, result.error, t) })
    }
    if (result.state === 'auth') return setNotice({ tone: 'destructive', text: t('sync.needsLogin') })
    if (kind === 'check_in') {
      if (result.state === 'queued') return setNotice({ tone: 'warning', text: t('base.queued') })
      return setNotice({ tone: 'success', text: t('checkIn.success') })
    }
    if (result.state === 'queued') return setOutcome('queued')
    const res = result.response as SubmissionResponse | undefined
    if (res) setLastSubmission(res)
    switch (res?.status) {
      case 'correct': return setOutcome('correct')
      case 'approved': return setOutcome('approved')
      case 'rejected': return setOutcome('rejected')
      default: return setOutcome('pending')
    }
  }

  async function checkInWith(proof: CheckInProof, intake?: ReturnType<typeof capturedTag>) {
    setBusy(true)
    setNotice(null)
    setMissingNumber(null)
    try {
      report(await game.checkIn(baseId, proof, intake), 'check_in')
    } catch (err) {
      setNotice({ tone: 'destructive', text: describeError(err, t) })
    } finally {
      setBusy(false)
    }
  }

  // Arrived straight from a tag: check in without another tap.
  function enterTag(node: HTMLSpanElement | null) {
    if (!node || !game.gameId) return
    const token = params.get('token')
    if (token !== null && !tagNavigation(location.state)) {
      if (autoToken.current === location.key) return
      autoToken.current = location.key
      void captureTag(queue, game.gameId, baseId, token).then(state => {
        if (node.isConnected && node.dataset.visit === location.key) setParams(params, { replace: true, state })
      }).catch(err => setNotice({ tone: 'destructive', text: describeError(err, t) }))
      return
    }
    const intake = capturedTag(location.state, game.pending, baseId)
    if (!intake || autoToken.current === intake.id || !view || (game.refreshingCachedRoute && navigator.onLine !== false) || intake.proof.type === 'geo') return
    autoToken.current = intake.id
    const mode = proofTypeForMethod(view.checkInMethod)
    if (mode === 'geo') { void queue.discard(intake.id); return }
    if (token !== null) setParams({}, { replace: true, state: location.state })
    void checkInWith({ type: mode, token: intake.proof.token }, intake)
  }

  async function tapTag() {
    setNotice(null)
    try {
      const { tag } = await scanTag(t, { baseTitle: entry?.kind === 'open' ? entry.title : undefined })
      if (!tag) return setNotice({ tone: 'destructive', text: t('nfc.invalid') })
      if (tag.baseId !== baseId) return setNotice({ tone: 'destructive', text: t('base.wrongTag') })
      await checkInWith({ type: 'nfc', token: tag.token ?? '' })
    } catch (err) {
      setNotice({ tone: 'destructive', text: nfcErrorMessage(err, t) })
    }
  }

  /** QR bases carry the same payload as the tag, read through the windowed camera. */
  async function scanCode(): Promise<{ token: string } | null> {
    scanAbort.current?.abort()
    const controller = new AbortController()
    scanAbort.current = controller
    setScanning(true)
    try {
      // Let React paint the transparent overlay before the camera takes the webview.
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      const text = await scanQr({ signal: controller.signal, windowed: true })
      if (text === null) return null
      const tag = parseTagUrl(text)
      if (!tag) { setNotice({ tone: 'destructive', text: t('base.unknownTag') }); return null }
      if (tag.baseId !== baseId) { setNotice({ tone: 'destructive', text: t('checkIn.wrongCode') }); return null }
      return { token: tag.token ?? '' }
    } catch (err) {
      const code = (err as { code?: string }).code ?? 'failed'
      setNotice({ tone: 'destructive', text: code === 'denied' ? t('join.cameraDisabled') : code === 'unavailable' ? t('join.scanUnavailable') : t('common.unknownError') })
      return null
    } finally {
      if (scanAbort.current === controller) scanAbort.current = null
      setScanning(false)
    }
  }

  async function checkInByCode() {
    setNotice(null)
    const scanned = await scanCode()
    if (scanned) await checkInWith({ type: 'qr', token: scanned.token })
  }

  /** The dwell-gated claim: accepted by the server but recorded as CLAIMED, not VERIFIED. */
  async function claimPresence() {
    setNotice(null)
    if (!fix) return setNotice({ tone: 'warning', text: t('location.locating') })
    await checkInWith({
      type: 'geo',
      lat: fix.lat,
      lng: fix.lng,
      accuracy: fix.accuracy,
      capturedAt: new Date(fix.capturedAt).toISOString(),
      claimed: true,
      dwell: (dwell ?? []).map((f) => ({ lat: f.lat, lng: f.lng, accuracy: f.accuracy, capturedAt: new Date(f.capturedAt).toISOString() })),
    })
  }

  /** Challenges flagged requirePresenceToSubmit make the team tap the base tag again before sending. */
  async function confirmPresence(): Promise<boolean> {
    if (!needsPresence) return true
    if (method === 'LOCATION') {
      if (fix && view && insideWideRing(fix, { lat: view.lat, lng: view.lng }, radiusM)) return true
      setNotice({ tone: 'destructive', text: t('solve.wrongBase', { name: entry?.kind === 'open' ? entry.title : '' }) })
      return false
    }
    if (method === 'QR') {
      const scanned = await scanCode()
      return scanned !== null
    }
    try {
      const { tag } = await scanTag(t, { baseTitle: entry?.kind === 'open' ? entry.title : undefined })
      if (!tag) { setNotice({ tone: 'destructive', text: t('nfc.invalid') }); return false }
      if (tag.baseId !== baseId) { setNotice({ tone: 'destructive', text: t('solve.wrongBase', { name: entry?.kind === 'open' ? entry.title : '' }) }); return false }
      return true
    } catch (err) {
      setNotice({ tone: 'destructive', text: nfcErrorMessage(err, t) })
      return false
    }
  }

  async function sendAnswer(e: FormEvent) {
    e.preventDefault()
    if (!challenge || !gameLive || busy) return
    setNotice(null)
    setBusy(true)
    try {
      if (!(await confirmPresence())) return
      report(await game.submit(baseId, challenge.id, answer.trim()), 'submit')
    } catch (err) {
      setNotice({ tone: 'destructive', text: describeError(err, t) })
    } finally {
      setBusy(false)
    }
  }

  async function sendChoice(selectedOptionIds: string[]) {
    if (!challenge || !gameLive || busy) return
    setNotice(null)
    setBusy(true)
    try {
      if (!(await confirmPresence())) return
      report(await game.submit(baseId, challenge.id, '', selectedOptionIds), 'submit')
    } catch (err) {
      setNotice({ tone: 'destructive', text: describeError(err, t) })
    } finally {
      setBusy(false)
    }
  }

  async function sendMedia(files: File[], note: string) {
    if (!challenge || !gameLive || busy) return
    setBusy(true)
    setNotice(null)
    try {
      if (!(await confirmPresence())) return
      report(await game.submitMedia(baseId, challenge.id, note, files, draft?.id), 'submit')
    } catch (err) {
      setNotice({ tone: 'destructive', text: describeError(err, t) })
    } finally {
      setBusy(false)
    }
  }

  async function retryCompletion() {
    if (!challenge || !gameLive || busy) return
    setBusy(true)
    setNotice(null)
    try { report(await game.submit(baseId, challenge.id, ''), 'submit') }
    catch (err) { setNotice({ tone: 'destructive', text: describeError(err, t) }) }
    finally { setBusy(false) }
  }

  const unlockedCount = game.unlocked.length
  const routeBlock = game.route ? missingPreviousBase(game.route, view ?? undefined) : null
  const visitStage = (game.snapshot?.game ?? game.data)?.routes?.length && view ? view.stageId ?? null : undefined

  if (scanning) return <div ref={scannerRef}><QrScannerOverlay onBack={() => scanAbort.current?.abort()} caption={t('checkIn.scanQr')} testId="player-base-qr-scanner" /></div>

  return (
    <Screen>
      <span hidden ref={enterTag} data-visit={location.key} />
      <Link to="/map" className="inline-flex items-center gap-1 text-sm text-muted-foreground" onClick={() => game.clearUnlocked()}>
        <ChevronLeft className="h-4 w-4" aria-hidden /> {t('common.back')}
      </Link>

      <SyncBanner fromCache={game.fromCache} pending={game.pending} needsAuth={game.needsAuth} onRetry={(id) => void game.retry(id)} onDiscard={(id) => void game.discard(id)} />

      {game.isLoading && !game.logbook && <Skeleton className="h-24 w-full" aria-busy />}
      {game.error && <Alert variant="destructive" role="alert">{describeError(game.error, t)} <Button variant="link" onClick={game.refetch}>{t('common.retry')}</Button></Alert>}

      {game.logbook && !entry && <Alert variant="destructive">{t('base.unknownTag')}</Alert>}
      {entry?.kind === 'locked' && <Alert variant="info">{t('logbook.lockedHint')}</Alert>}

      {!view && game.logbook && <BaseRouteNotice route={game.route} logbook={game.logbook} />}
      {(missingNumber ?? routeBlock) != null && <BaseRouteNotice route={game.route} logbook={game.logbook} stageId={visitStage} missingNumber={missingNumber ?? routeBlock} rescanRequired={missingNumber != null} />}

      {view && (
        <>
          <header className="flex flex-col gap-2">
            <BaseSequenceBadge sequenceNumber={view.sequenceNumber} />
            <h1 className="text-2xl font-semibold leading-tight text-balance">{entry?.kind === 'open' ? entry.title || t('challenge.noChallenge') : ''}</h1>
            <div className="flex items-center gap-2">
              <BaseStatusBadge status={status} pendingSync={view.pendingSync} />
              {view.checkedInAt && <span className="text-sm text-muted-foreground">{t('base.checkedInAt', { time: new Date(view.checkedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}</span>}
            </div>
          </header>

          {notice && <Alert variant={notice.tone === 'success' ? 'info' : notice.tone} className={notice.tone === 'success' ? 'bg-success/10 text-success' : undefined} role="status">{notice.text}</Alert>}
          {unlockedCount > 0 && !outcome && <Alert variant="info" className="bg-success/10 text-success">{t('base.unlocked', { count: unlockedCount })}</Alert>}

          {needsCheckIn && (
            <Card>
              <CardHeader>
                <CardTitle>{t('checkIn.title')}</CardTitle>
                <CardDescription>
                  {method === 'LOCATION' ? t('location.locating') : method === 'QR' ? t('checkIn.scanQr') : view.nfcLinked ? t('base.tapToCheckIn') : t('base.noNfc')}
                </CardDescription>
              </CardHeader>
              {isNative() && gameLive && (
                <CardContent className="flex flex-col gap-3">
                  {method === 'NFC' && view.nfcLinked && (
                    <Button size="lg" className="w-full text-base" disabled={busy} onClick={tapTag} data-testid="player-tap-nfc-btn">
                      <Nfc className="mr-2 h-5 w-5" aria-hidden /> {busy ? t('checkIn.scanning') : t('checkIn.tapTag')}
                    </Button>
                  )}
                  {method === 'QR' && (
                    <Button size="lg" className="w-full text-base" disabled={busy} onClick={() => void checkInByCode()} data-testid="player-scan-qr-btn">
                      <QrCode className="mr-2 h-5 w-5" aria-hidden /> {busy ? t('checkIn.scanning') : t('checkIn.scanQr')}
                    </Button>
                  )}
                  {method === 'LOCATION' && (
                    <LocationCheckInPanel
                      baseId={baseId}
                      base={{ lat: view.lat, lng: view.lng, radiusM }}
                      onClaim={() => void claimPresence()}
                      claimable={claimable}
                      busy={busy}
                    />
                  )}
                </CardContent>
              )}
            </Card>
          )}

          {!needsCheckIn && challenge?.quizRef && game.gameId && game.teamId && game.playerId && !game.error && <BaseQuiz
            scope={{ playerId: game.playerId, teamId: game.teamId, gameId: game.gameId, baseId }} quiz={challenge.quizRef} challengeId={challenge.id}
            title={entry?.kind === 'open' && entry.title === challenge.title ? t('quiz.title') : challenge.title} live={gameLive} needsPresence={needsPresence} confirmPresence={confirmPresence} game={game} />}

          {displayedOutcome && !challenge?.quizRef && (
            <SubmissionResult outcome={displayedOutcome} feedback={!serverSubmission || serverSubmission.status === lastSubmission?.status ? lastSubmission?.feedback : undefined} completionContent={lastSubmission?.completionContent ?? challenge?.completionContent} unlockedCount={unlockedCount} finalAttempt={isChoice} />
          )}

          {!needsCheckIn && challenge && !challenge.quizRef && (!displayedOutcome || (displayedOutcome === 'rejected' && !isChoice)) && (
            <Card>
              <CardHeader>
                <CardTitle>{challenge.title}</CardTitle>
                {challenge.description && <CardDescription>{challenge.description}</CardDescription>}
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {challenge.content && <RichContent html={challenge.content} className="prose prose-sm max-w-none text-foreground dark:prose-invert" />}

                {!gameLive && (status === 'checked_in' || status === 'rejected') && (
                  <Alert variant="info" data-testid="player-game-not-live">
                    <p className="font-medium">{t('solve.gameNotLive')}</p>
                    <p className="text-sm">{t('solve.gameNotLiveExplanation')}</p>
                  </Alert>
                )}
                {gameLive && (status === 'checked_in' || status === 'rejected') && challenge.answerType === 'text' && (
                  <form className="flex flex-col gap-3" onSubmit={sendAnswer}>
                    <p className="text-sm text-muted-foreground">{needsPresence ? t('solve.presenceInstructions') : t('solve.answerInstructions')}</p>
                    <Label htmlFor="answer">{t('challenge.answerLabel')}</Label>
                    <Textarea id="answer" rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={t('challenge.answerPlaceholder')} required />
                    <Button size="lg" type="submit" disabled={busy || !answer.trim()} data-testid="player-answer-submit-btn">{needsPresence ? t('solve.confirmAtBase') : t('challenge.send')}</Button>
                    {needsPresence && <p className="text-xs text-muted-foreground">{t('solve.presenceHelp')}</p>}
                  </form>
                )}
                {gameLive && !challenge.quizRef && (status === 'rejected' || (status === 'checked_in' && view.checkedInAt)) && challenge.answerType === 'none' && (
                  <Button size="lg" disabled={busy} onClick={() => void retryCompletion()}>{t('challenge.markDone')}</Button>
                )}
                {gameLive && (status === 'checked_in' || status === 'rejected') && challenge.answerType === 'file' && (
                  <MediaAnswer key={draft?.id} initialNote={draft?.answer} busy={busy} onSubmit={(files, note) => void sendMedia(files, note)} />
                )}
                {gameLive && status === 'checked_in' && isChoice && (
                  <ChoiceAnswer
                    options={challenge.options ?? []}
                    multiple={challenge.answerType === 'multiple_choice'}
                    busy={busy}
                    needsPresence={needsPresence}
                    onSubmit={(ids) => void sendChoice(ids)}
                  />
                )}
                {status === 'submitted' && !view.pendingSync && <Alert variant="info">{t('challenge.pending')}</Alert>}
                {status === 'completed' && (
                  <div className="flex flex-col gap-2">
                    <Alert variant="info" className="bg-success/10 text-success">{t('challenge.done')}</Alert>
                    {(lastSubmission?.completionContent ?? challenge.completionContent) && (
                      <RichContent html={lastSubmission?.completionContent ?? challenge.completionContent ?? ''} className="prose prose-sm max-w-none text-foreground dark:prose-invert" />
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {!needsCheckIn && !challenge && <Alert variant="info">{t('challenge.noChallenge')}</Alert>}
        </>
      )}
    </Screen>
  )
}
