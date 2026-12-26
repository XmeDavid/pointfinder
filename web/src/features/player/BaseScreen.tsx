import { useCallback, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useParams, useSearchParams } from 'react-router-dom'
import { compareInstants, decidingSubmission, distanceM, insideWideRing, isCompletion, missingPreviousBase, parseTagUrl, proofTypeForMethod, type CheckInProof } from '@pointfinder/game-core'
import { BaseRouteNotice } from './components/BaseRouteNotice'
import type { SubmissionResponse } from '@pointfinder/api'
import { BasePin, Button, Label, Skeleton, Textarea, basePinStateOf } from '@/components'
import { usePlayerGame, type ActionResult } from '@/features/player/usePlayerGame'
import { challengeForBase } from '@/features/player/logbook'
import { formatDistance } from '@/features/player/distance'
import { nfcErrorMessage, scanTag } from '@/platform/nfc'
import { scanQr } from '@/platform/qr'
import { isNative } from '@/platform'
import { ActionBar, Screen } from '@/features/player/components/Screen'
import { CheckInPanel } from './components/CheckInPanel'
import { NextBar } from './components/NextBar'
import { Notice, type NoticeTone } from './components/Notice'
import { RichContent } from '@/features/player/components/RichContent'
import { SubmissionResult, type SubmissionOutcome } from '@/features/player/components/SubmissionResult'
import { MediaAnswer } from '@/features/player/components/MediaAnswer'
import { ChoiceAnswer } from '@/features/player/components/ChoiceAnswer'
import { BaseQuiz } from './components/BaseQuiz'
import { SyncBanner } from '@/features/player/components/SyncBanner'
import { QrScannerOverlay } from '@/features/player/components/QrScannerOverlay'
import { describeError, describeFailedAction } from '@/app/player/errors'
import { useAuth, useServices } from '@/app/player/services'
import { captureTag, capturedTag, tagNavigation } from '@/app/player/tagVisit'
import { pushArrivalNotice } from '@/app/player/arrivalNotices'
import { useLocationStore } from '@/app/player/locationStore'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'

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
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { baseId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const game = usePlayerGame()
  const { queue } = useServices()
  const [missingNumber, setMissingNumber] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: NoticeTone; text: string } | null>(null)
  const [answer, setAnswer] = useState('')
  const [lastSubmission, setLastSubmission] = useState<SubmissionResponse | null>(null)
  const [outcome, setOutcome] = useState<SubmissionOutcome | null>(null)
  const autoToken = useRef<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const scanAbort = useRef<AbortController | null>(null)
  const online = useOnlineStatus()
  const fix = useLocationStore((s) => s.fix)
  const claimable = useLocationStore((s) => s.claimable[baseId] === true)
  const dwell = useLocationStore((s) => s.dwell[baseId])
  const scannerRef = useCallback((node: HTMLDivElement | null) => { if (node) return () => scanAbort.current?.abort() }, [])

  const entry = game.logbook?.entries.find((e) => e.baseId === baseId) ?? null
  const view = entry?.kind === 'open' ? entry.view : null
  const challenge = game.data && game.teamId ? challengeForBase(game.data, baseId, game.teamId) : null
  const title = entry?.kind === 'open' ? entry.title : ''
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
  const latestSubmission = decidingSubmission(game.snapshot?.submissions ?? [], baseId)
  const serverSubmission = !lastSubmission || latestSubmission?.id === lastSubmission.id || isCompletion(latestSubmission?.status) || compareInstants(latestSubmission?.submittedAt, lastSubmission.submittedAt) >= 0
    ? latestSubmission : undefined
  // A phone can report a connection it does not have, so once anything waiting has failed to go out, say "saved offline".
  const sending = online && !game.fromCache && !game.pending.some((a) => a.state !== 'failed' && a.attempts > 0)
  // Queue and snapshot updates keep an open result current after reconnect or review.
  const displayedOutcome = pendingSubmission
    ? pendingSubmission.state === 'failed' ? null : sending ? 'sending' : 'queued'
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
      // Only a visit that was still missing is an arrival; scanning the same tag again stays quiet.
      if (needsCheckIn) pushArrivalNotice({ baseId, title: title || null, state: result.state, hidden: false })
      return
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
      const { tag } = await scanTag(t, { baseTitle: title || undefined })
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
      setNotice({ tone: 'destructive', text: t('solve.wrongBase', { name: title }) })
      return false
    }
    if (method === 'QR') {
      const scanned = await scanCode()
      return scanned !== null
    }
    try {
      const { tag } = await scanTag(t, { baseTitle: title || undefined })
      if (!tag) { setNotice({ tone: 'destructive', text: t('nfc.invalid') }); return false }
      if (tag.baseId !== baseId) { setNotice({ tone: 'destructive', text: t('solve.wrongBase', { name: title }) }); return false }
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

  const answered = displayedOutcome !== null && !(displayedOutcome === 'rejected' && !isChoice)
  const checkInOnly = challenge?.answerType === 'none'
  const canAnswer = gameLive && (status === 'checked_in' || status === 'rejected')
  const facts = [
    status !== 'checked_in' || !view?.checkedInAt ? t(`status.${status}`) : null,
    view?.checkedInAt && t('base.checkedInAt', { time: new Date(view.checkedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }),
    view?.pendingSync && t('status.waiting'),
    // A location base says how far it is by itself.
    view && fix && status === 'not_visited' && method !== 'LOCATION' && t('next.away', { distance: formatDistance(distanceM(fix, view), i18n.resolvedLanguage) }),
  ].filter(Boolean).join(' · ')

  return (
    <Screen back={{ to: '/map', label: t('map.title'), state: { baseId }, onClick: game.clearUnlocked }}>
      <span hidden ref={enterTag} data-visit={location.key} />
      <SyncBanner fromCache={game.fromCache} pending={game.pending} needsAuth={game.needsAuth} onRetry={(id) => void game.retry(id)} onDiscard={(id) => void game.discard(id)} />

      {game.isLoading && !game.logbook && <Skeleton className="h-24 w-full" aria-busy />}
      {game.error && <Notice tone="destructive">{describeError(game.error, t)} <Button variant="link" onClick={game.refetch}>{t('common.retry')}</Button></Notice>}

      {game.logbook && !entry && <Notice tone="destructive">{t('base.unknownTag')}</Notice>}
      {entry?.kind === 'locked' && <Notice>{t('logbook.lockedHint')}</Notice>}

      {!view && game.logbook && <BaseRouteNotice route={game.route} logbook={game.logbook} />}
      {(missingNumber ?? routeBlock) != null && <BaseRouteNotice route={game.route} logbook={game.logbook} stageId={visitStage} missingNumber={missingNumber ?? routeBlock} rescanRequired={missingNumber != null} />}

      {view && (
        <>
          <header className="flex items-start gap-3">
            <BasePin state={basePinStateOf(status)} size="lg" className="mt-1 shrink-0" text={status === 'not_visited' && view.sequenceNumber ? String(view.sequenceNumber) : undefined} />
            <div className="min-w-0">
              {view.sequenceNumber && <p className="text-base font-medium text-muted-foreground">{t('baseOrder.baseNumber', { number: view.sequenceNumber, keyPrefix: '' })}</p>}
              <h1 className="text-balance text-3xl font-bold leading-tight [overflow-wrap:anywhere]">{(!needsCheckIn && challenge?.title) || title || t('next.unnamed')}</h1>
              <p className="mt-1 text-base text-muted-foreground">{facts}</p>
            </div>
          </header>

          {notice && <Notice tone={notice.tone} role="status">{notice.text}</Notice>}
          {unlockedCount > 0 && !displayedOutcome && <Notice tone="success">{t('base.unlocked', { count: unlockedCount })}</Notice>}
          {!gameLive && !answered && !challenge?.quizRef && status !== 'submitted' && status !== 'completed' && (
            <Notice data-testid="player-game-not-live">
              <p className="font-semibold">{t('solve.gameNotLive')}</p>
              <p className="text-muted-foreground">{t('solve.gameNotLiveExplanation')}</p>
            </Notice>
          )}

          {needsCheckIn && <CheckInPanel view={view} live={gameLive} busy={busy} claimable={claimable} onTag={() => void tapTag()} onCode={() => void checkInByCode()} onClaim={() => void claimPresence()} />}

          {!needsCheckIn && challenge?.quizRef && game.gameId && game.teamId && game.playerId && !game.error && <BaseQuiz
            scope={{ playerId: game.playerId, teamId: game.teamId, gameId: game.gameId, baseId }} quiz={challenge.quizRef} challengeId={challenge.id}
            live={gameLive} needsPresence={needsPresence} confirmPresence={confirmPresence} game={game} />}

          {displayedOutcome && !challenge?.quizRef && (
            <SubmissionResult outcome={displayedOutcome} feedback={!serverSubmission || serverSubmission.status === lastSubmission?.status ? lastSubmission?.feedback : undefined} completionContent={lastSubmission?.completionContent ?? challenge?.completionContent} unlockedCount={unlockedCount} finalAttempt={isChoice} checkInOnly={checkInOnly} />
          )}

          {!needsCheckIn && challenge && !challenge.quizRef && (!answered || checkInOnly) && (
            <>
              {challenge.description && <p className="text-lg leading-relaxed">{challenge.description}</p>}
              {challenge.content && <RichContent html={challenge.content} className="prose prose-lg max-w-none text-foreground dark:prose-invert" />}

              {canAnswer && challenge.answerType === 'text' && (
                <form className="flex flex-col gap-2 max-md:mt-auto" onSubmit={sendAnswer}>
                  <Label htmlFor="answer" className="text-base font-semibold">{t('challenge.answerLabel')}</Label>
                  <Textarea id="answer" rows={3} className="rounded-xl border-2 bg-card p-3 text-lg" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={t('challenge.answerPlaceholder')} required />
                  {needsPresence && <p className="text-base text-muted-foreground">{t('solve.presenceHelp')}</p>}
                  <ActionBar><Button type="submit" disabled={busy || !answer.trim()} data-testid="player-answer-submit-btn">{needsPresence ? t('solve.confirmAtBase') : t('challenge.send')}</Button></ActionBar>
                </form>
              )}
              {canAnswer && !answered && checkInOnly && (status === 'rejected' || view.checkedInAt) && (
                <ActionBar><Button disabled={busy} onClick={() => void retryCompletion()}>{t('challenge.markDone')}</Button></ActionBar>
              )}
              {canAnswer && challenge.answerType === 'file' && (
                <MediaAnswer key={draft?.id} initialNote={draft?.answer} busy={busy} onSubmit={(files, note) => void sendMedia(files, note)} />
              )}
              {gameLive && status === 'checked_in' && isChoice && (
                <ChoiceAnswer options={challenge.options ?? []} multiple={challenge.answerType === 'multiple_choice'} busy={busy} needsPresence={needsPresence} onSubmit={(ids) => void sendChoice(ids)} />
              )}
              {!answered && status === 'submitted' && !view.pendingSync && <SubmissionResult outcome="pending" />}
              {!answered && status === 'completed' && <SubmissionResult outcome="approved" checkInOnly={checkInOnly} completionContent={lastSubmission?.completionContent ?? challenge.completionContent} />}
            </>
          )}

          {!needsCheckIn && !challenge && <p className="text-lg text-muted-foreground">{t('challenge.noChallenge')}</p>}
          {!needsCheckIn && !challenge?.quizRef && (!canAnswer || !challenge || answered || (checkInOnly && status !== 'rejected' && !view.checkedInAt)) && <NextBar game={game} baseId={baseId} />}
        </>
      )}
    </Screen>
  )
}
