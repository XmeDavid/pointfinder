import { useState, useMemo, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getReadiness, readinessKey, readinessLifetime } from '@/lib/api/readiness'
import { ChevronDown, Eye, EyeOff, LocateFixed, Nfc, Pin, QrCode, Save } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { TagPicker } from '@/components/data/TagPicker'
import { useWorkspaceStore } from '@/stores/workspace'
import { useAuthStore } from '@/lib/auth/store'
import { baseUpdate } from '@/lib/api/bases'
import { getApiErrorMessage } from '@/lib/api/errors'
import { SaveStatusIndicator } from '@/components/status'
import { draftKey } from './drafts/draftStore'
import { useEntityDraft } from './drafts/useEntityDraft'
import { baseDraftFields, baseDraftIsValid, type BaseDraftFields } from './drafts/baseDraft'
import { useBases } from '@/hooks/queries/useBases'
import { useAssignments } from '@/hooks/queries/useAssignments'
import { useChallenges } from '@/hooks/queries/useChallenges'
import {
  useUpdateBase,
  useDeleteBase,
} from '@/hooks/mutations/useBaseMutations'
import { BaseAssignmentSection } from './assignments/BaseAssignmentSection'
import { QuizSetup } from '../quizzes/QuizSetup'
import { useTeams } from '@/hooks/queries/useTeams'
import { LocationPicker } from '@/components/map/LocationPicker'
import { useGame } from '@/hooks/queries/useGames'
import { getResolvedStyleUrl } from '@/lib/tile-sources'
import { useIsDark } from '@/hooks/useIsDark'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { NfcStatusBadge } from '@/components/status'
import { BaseSequenceBadge } from '@/components/status/BaseSequenceBadge'
import { NfcLinkControl } from '@/components/nfc/NfcLinkControl'
import { isNative } from '@/platform'
import { printableTagUrl } from '@/lib/tagUrl'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Choices, DeleteRow, Editor, EditorFooter, EditorSection, Field, FoldedSection } from './EditorParts'
import { QrCodeViewer } from '@/components/common/QrCodeViewer'
import { CodesPrintSheet } from '@/components/common/CodesPrintSheet'
import { useCheckInMethodLabel } from '@/components/status'
import {
  CHECK_IN_METHODS,
  MAX_CHECK_IN_RADIUS_M,
  MIN_CHECK_IN_RADIUS_M,
  parseCheckInRadiusInput,
  resolveCheckInRadiusM,
} from '@/types/checkIn'
import { isLocationCheckInAllowed, type CheckInMethod } from '@/types/checkIn'

const METHOD_ICONS = { NFC: Nfc, QR: QrCode, LOCATION: LocateFixed }

interface BaseDetailProps {
  baseId: string
  gameId: string
}

export function BaseDetail({ baseId, gameId }: BaseDetailProps) {
  const { t } = useTranslation()
  const dark = useIsDark()
  const openBaseChallenge = useWorkspaceStore((s) => s.openBaseChallenge)
  const selectBase = useWorkspaceStore((s) => s.selectBase)
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)

  const { data: game } = useGame(gameId)
  const { data: blockedByPin } = useQuery({
    queryKey: readinessKey(gameId),
    queryFn: ({ signal }) => getReadiness(gameId, signal),
    enabled: !game || game.status === 'setup',
    staleTime: readinessLifetime,
    select: data => data.issues.some(issue => issue.code === 'invalidPin' && issue.entityId === baseId),
  })
  const { data: bases = [] } = useBases(gameId)
  const { data: assignments = [], isSuccess: assignmentsLoaded } = useAssignments(gameId)
  const challengeQuery = useChallenges(gameId)
  const challenges = challengeQuery.data
  const { data: teams = [] } = useTeams(gameId)
  const updateBase = useUpdateBase(gameId)
  const deleteBase = useDeleteBase(gameId)

  const base = bases.find((b) => b.id === baseId)

  // Local form state lives in a persisted, account-scoped draft: it survives
  // opening a challenge, a killed WebView and a failed save, and a refetch
  // never overwrites what the operator typed.
  const methodLabel = useCheckInMethodLabel()
  const locationAllowed = isLocationCheckInAllowed(game)
  const accountId = useAuthStore((s) => s.user?.id)
  const serverFields = useMemo(
    () => (base ? baseDraftFields(base) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      base?.id,
      base?.name,
      base?.description,
      base?.lat,
      base?.lng,
      base?.hidden,
      base?.checkInMethod,
      base?.checkInRadiusM,
    ],
  )
  const saveFields = useCallback(
    async (fields: BaseDraftFields) => {
      const current = bases.find((b) => b.id === baseId)
      if (!current) throw new Error(t('build.baseNotFound'))
      const radius = parseCheckInRadiusInput(fields.radius)
      const updated = await updateBase.mutateAsync({
        baseId,
        dto: baseUpdate(current, {
          name: fields.name,
          description: fields.description,
          lat: Number.parseFloat(fields.lat),
          lng: Number.parseFloat(fields.lng),
          hidden: fields.hidden,
          checkInMethod: fields.method,
          checkInRadiusM: fields.method === 'LOCATION' && radius.ok ? radius.value : null,
          ...(fields.clearUnavailablePin === (current.fixedChallengeId ?? null) && { fixedChallengeId: null }),
        }),
      })
      return baseDraftFields(updated)
    },
    [bases, baseId, updateBase, t],
  )
  const describeSaveError = useCallback(
    (error: unknown) => getApiErrorMessage(error, t('common.unknownError')),
    [t],
  )
  const draft = useEntityDraft<BaseDraftFields>({
    key: draftKey(accountId, gameId, 'base', baseId),
    server: serverFields,
    validate: baseDraftIsValid,
    save: saveFields,
    describeError: describeSaveError,
  })
  const fields = draft.fields ?? serverFields
  const localName = fields?.name ?? ''
  const localDescription = fields?.description ?? ''
  const localLat = fields?.lat ?? ''
  const localLng = fields?.lng ?? ''
  const localHidden = fields?.hidden ?? false
  const localMethod: CheckInMethod = fields?.method ?? 'NFC'
  const localRadius = fields?.radius ?? ''
  const update = draft.update
  const setLocalName = (name: string) => update({ name })
  const setLocalDescription = (description: string) => update({ description })
  const setLocalLat = (lat: string) => update({ lat })
  const setLocalLng = (lng: string) => update({ lng })
  const setLocalHidden = (hidden: boolean) => update({ hidden })
  const setLocalMethod = (method: CheckInMethod) => update({ method })
  const setLocalRadius = (radius: string) => update({ radius })
  const [preciseCoordinatesOpen, setPreciseCoordinatesOpen] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  // Why a challenge could not be opened: the base must be saved first.
  const [openBlocked, setOpenBlocked] = useState<string | null>(null)

  // Derived data
  const baseAssignments = useMemo(
    () => assignments.filter((a) => a.baseId === baseId),
    [assignments, baseId],
  )

  // Close dropdown on outside click
  const fixedChallenge = useMemo(
    () =>
      base?.fixedChallengeId
        ? challenges?.find((c) => c.id === base.fixedChallengeId)
        : null,
    [base, challenges],
  )

  const parsedLat = Number.parseFloat(localLat)
  const parsedLng = Number.parseFloat(localLng)
  const coordinatesValid =
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180
  const parsedRadius = parseCheckInRadiusInput(localRadius)
  const radiusValid = parsedRadius.ok

  const gameDefaultRadius = game?.defaultCheckInRadiusM
  const effectiveRadius = resolveCheckInRadiusM(
    parsedRadius.ok ? parsedRadius.value : (base?.checkInRadiusM ?? null),
    gameDefaultRadius,
  )

  const isDirty = draft.isDirty
  const saving = draft.status.state === 'saving'
  // One validity rule for the button, the background save and the challenge guard.
  const canSave = !!fields && baseDraftIsValid(fields) && !saving && !draft.conflict

  const handleSave = () => {
    if (!base || !canSave) return
    setOpenBlocked(null)
    void draft.saveNow()
  }

  /**
   * A challenge is created, linked or opened only after this base is saved:
   * the drawer switches tabs and the base editor unmounts, so anything not
   * on the server by then would otherwise have to be recovered from the draft.
   */
  const ensureSavedBeforeChallenge = useCallback(async (): Promise<boolean> => {
    if (!fields) return false
    if (!baseDraftIsValid(fields)) {
      setOpenBlocked(t('build.editor.baseInvalid'))
      return false
    }
    const saved = await draft.saveNow()
    setOpenBlocked(saved ? null : t('build.editor.saveBaseFirst'))
    return saved
  }, [fields, draft, t])

  const openChallengeAfterSave = useCallback(
    async (challengeId: string) => {
      if (await ensureSavedBeforeChallenge()) openBaseChallenge(baseId, challengeId)
    },
    [ensureSavedBeforeChallenge, openBaseChallenge, baseId],
  )

  if (!base) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
        {t('build.baseNotFound')}
      </div>
    )
  }

  const baseRouteLocked = !!game?.enforceBaseOrder && game.status !== 'setup'
  const cascadeCount = baseAssignments.length
  const deleteDescription =
    t('common.confirm.deleteBaseDescription') +
    (cascadeCount > 0
      ? ' ' + t('common.confirm.deleteBaseCascade', { count: cascadeCount })
      : '')

  const tagCount = base.tagIds?.length ?? 0

  return (
    <>
    <Editor data-testid="base-detail">
      <div className="space-y-2 pb-5 pt-4">
        {game?.enforceBaseOrder && base.sequenceNumber != null && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <BaseSequenceBadge sequenceNumber={base.sequenceNumber} />
            {t('baseOrder.baseNumber', { number: base.sequenceNumber })}
          </p>
        )}
        <Field label={t('build.compose.name')} htmlFor="base-name">
          <Input
            id="base-name"
            value={localName}
            onChange={(e) => setLocalName(e.target.value)}
            data-testid="base-name-input"
            className="h-12 font-display text-lg font-bold"
          />
        </Field>
      </div>

      <div>
        <BaseAssignmentSection
          key={baseId}
          gameId={gameId}
          baseId={baseId}
          assignments={assignments}
          challenges={challenges ?? []}
          teams={teams}
          beforeOpenChallenge={ensureSavedBeforeChallenge}
          onOpenChallenge={(id) => openBaseChallenge(baseId, id)}
        />
        {openBlocked && (
          <p role="alert" data-testid="base-save-blocked" className="pb-4 text-xs text-destructive">
            {openBlocked}
          </p>
        )}
        {(blockedByPin || (base.fixedChallengeId && (fixedChallenge || (challengeQuery.isSuccess && !challengeQuery.isFetching)))) && (
          <section className="mb-5 rounded-lg bg-muted px-3 py-2.5">
            {fixedChallenge ? (
              <p className="flex flex-wrap items-center gap-x-2 text-sm">
                <Pin className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                <button
                  type="button"
                  onClick={() => void openChallengeAfterSave(fixedChallenge.id)}
                  className="min-h-11 cursor-pointer text-left font-medium text-primary hover:underline"
                  data-testid="fixed-challenge-link"
                >
                  {fixedChallenge.title}
                </button>
                <span className="text-xs text-muted-foreground">{t('build.fixedChallengeNote')}</span>
              </p>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-foreground">{t('build.unavailablePin')}</p>
                <Button type="button" variant="outline" className="min-h-11" disabled={!canSave || !draft.hydrated} onClick={() => {
                  update({ clearUnavailablePin: base.fixedChallengeId ?? null })
                  void draft.saveNow()
                }}>{t('build.clearUnavailablePin')}</Button>
              </div>
            )}
          </section>
        )}
        {/* The quiz owns its section; here it continues the group above. */}
        {fixedChallenge && (
          <div className="pb-5 empty:hidden [&>section]:mt-0 [&>section]:border-t-0 [&>section]:pt-0">
            <QuizSetup
              key={`${baseId}:${fixedChallenge.id}`}
              gameId={gameId}
              baseId={baseId}
              host={fixedChallenge}
              status={game?.status}
              compatible={
                assignmentsLoaded && fixedChallenge.answerType === 'text' && !fixedChallenge.autoValidate && !fixedChallenge.correctAnswer?.length &&
                !bases.some((other) => other.id !== baseId && other.fixedChallengeId === fixedChallenge.id) &&
                !assignments.some((row) => (row.baseId === baseId) !== (row.challengeId === fixedChallenge.id))
              }
              onEditPoints={() => void openChallengeAfterSave(fixedChallenge.id)}
            />
          </div>
        )}
      </div>

      <EditorSection title={t('build.editor.checkInTitle')} hint={t('build.editor.checkInHint')} data-testid="base-location-checkin-section">
        <div>
          <Choices<CheckInMethod>
            label={t('checkIn.method')}
            data-testid="base-checkin-method"
            value={localMethod}
            // A free plan keeps NFC and QR; location stays visible but locked,
            // so the organizer learns what the upgrade unlocks.
            options={CHECK_IN_METHODS.map((method) => {
              const Icon = METHOD_ICONS[method]
              return {
                value: method,
                label: methodLabel(method),
                icon: <Icon className="h-4 w-4" aria-hidden />,
                locked: method === 'LOCATION' && !locationAllowed && localMethod !== method,
                describedBy: 'base-checkin-location-plan',
              }
            })}
            onChange={setLocalMethod}
            testId={(method) => `base-checkin-method-${method.toLowerCase()}`}
          />
          {localMethod === game?.defaultCheckInMethod && (
            <p data-testid="base-checkin-inherits" className="mt-2 text-xs text-muted-foreground">
              {t('checkIn.inheritsDefault')}
            </p>
          )}
          {!locationAllowed && localMethod !== 'LOCATION' && (
            <p id="base-checkin-location-plan" data-testid="base-checkin-location-plan" className="mt-1 text-xs text-muted-foreground">
              {t('checkIn.locationPaid')}
            </p>
          )}
        </div>

        {localMethod === 'NFC' && (
          <div className="space-y-2">
            <NfcStatusBadge status={base.nfcLinked ? 'linked' : 'missing'} />
            {isNative() ? (
              <NfcLinkControl base={base} gameId={gameId} />
            ) : (
              <p className="text-xs text-muted-foreground">{t('build.tagsPage.needsPhone')}</p>
            )}
          </div>
        )}
        {localMethod === 'QR' && (
          <div className="flex flex-col items-start gap-2">
            <QrCodeViewer value={printableTagUrl(base.id, base.nfcToken)} size={144} name={base.name} testId="base-qr-code" />
            <Button type="button" variant="outline" className="min-h-11" data-testid="base-qr-print" onClick={() => setPrintOpen(true)}>
              {t('checkIn.printCode')}
            </Button>
          </div>
        )}
        {localMethod === 'LOCATION' && (
          <div>
            <Field label={t('checkIn.radius')} htmlFor="base-checkin-radius" hint={radiusValid && t('checkIn.radiusHint', { meters: gameDefaultRadius ?? 15 })}>
              <Input
                id="base-checkin-radius"
                data-testid="base-checkin-radius"
                type="number"
                inputMode="numeric"
                min={MIN_CHECK_IN_RADIUS_M}
                max={MAX_CHECK_IN_RADIUS_M}
                value={localRadius}
                aria-invalid={!radiusValid}
                aria-describedby={radiusValid ? undefined : 'base-checkin-radius-error'}
                onChange={(e) => setLocalRadius(e.target.value)}
                className="min-h-11 w-32 text-base"
              />
            </Field>
            {!radiusValid && (
              <p id="base-checkin-radius-error" data-testid="base-checkin-radius-error" className="mt-1.5 text-xs text-destructive">
                {t('checkIn.radiusInvalid')}
              </p>
            )}
            <p className="mt-1.5 text-xs text-muted-foreground">{t('checkIn.noTagNeeded')}</p>
          </div>
        )}
      </EditorSection>

      <EditorSection title={t('build.editor.moveTitle')} hint={t('build.editor.moveBaseHint')}>
        <LocationPicker
          lat={coordinatesValid ? parsedLat : 0}
          lng={coordinatesValid ? parsedLng : 0}
          radiusM={localMethod === 'LOCATION' ? effectiveRadius : null}
          mapStyle={game?.tileSource ? getResolvedStyleUrl(game.tileSource, dark) : undefined}
          onChange={(newLat, newLng) => update({ lat: newLat.toString(), lng: newLng.toString() })}
        />
        <Button
          type="button"
          variant="ghost"
          aria-expanded={preciseCoordinatesOpen}
          aria-controls="base-precise-coordinates"
          data-testid="base-precise-coordinates-toggle"
          onClick={() => setPreciseCoordinatesOpen((open) => !open)}
          className="-ml-3 min-h-11 px-3"
        >
          {t('build.editor.preciseCoordinates')}
          <ChevronDown aria-hidden className={cn('h-4 w-4 transition-transform', preciseCoordinatesOpen && 'rotate-180')} />
        </Button>
        {preciseCoordinatesOpen && (
          <div id="base-precise-coordinates" className="grid grid-cols-2 gap-3">
            <Field label={t('bases.latitude')} htmlFor="base-lat">
              <Input id="base-lat" data-testid="base-lat-input" value={localLat} inputMode="decimal" aria-invalid={!coordinatesValid} onChange={(e) => setLocalLat(e.target.value)} className="min-h-11 text-base" />
            </Field>
            <Field label={t('bases.longitude')} htmlFor="base-lng">
              <Input id="base-lng" data-testid="base-lng-input" value={localLng} inputMode="decimal" aria-invalid={!coordinatesValid} onChange={(e) => setLocalLng(e.target.value)} className="min-h-11 text-base" />
            </Field>
          </div>
        )}
        {!coordinatesValid && (
          <p data-testid="base-coordinates-error" className="text-xs text-destructive">{t('checkIn.coordinatesInvalid')}</p>
        )}
      </EditorSection>

      <EditorSection title={t('build.editor.visibility')}>
        <Choices
          label={t('build.editor.visibility')}
          value={localHidden ? 'hidden' : 'visible'}
          options={[
            { value: 'visible', label: t('build.editor.visible'), icon: <Eye className="h-4 w-4" aria-hidden /> },
            { value: 'hidden', label: t('build.editor.hidden'), icon: <EyeOff className="h-4 w-4" aria-hidden /> },
          ]}
          onChange={(value) => setLocalHidden(value === 'hidden')}
          testId={(value) => `visibility-${value}`}
        />
        <p className="text-xs text-muted-foreground">{t(localHidden ? 'build.editor.hiddenHint' : 'build.editor.visibleHint')}</p>
      </EditorSection>

      <FoldedSection title={t('build.editor.description')} summary={localDescription}>
        <Textarea
          value={localDescription}
          onChange={(e) => setLocalDescription(e.target.value)}
          aria-label={t('build.editor.description')}
          placeholder={t('build.baseDescription')}
          rows={3}
          data-testid="base-description-input"
          className="resize-none text-base"
        />
      </FoldedSection>
      <FoldedSection title={t('build.editor.tags')} summary={tagCount > 0 ? tagCount : t('build.editor.noTags')} data-testid="base-tags">
        <TagPicker
          gameId={gameId}
          selectedTagIds={base.tagIds ?? []}
          onChange={(tagIds) => {
            updateBase.mutate({ baseId: base.id, dto: baseUpdate(base, { tagIds }) })
          }}
        />
      </FoldedSection>

      <DeleteRow
        onClick={() => setConfirmDeleteOpen(true)}
        data-testid="delete-base-btn"
        disabled={baseRouteLocked}
        note={baseRouteLocked && t('baseOrder.setupOnly')}
      >
        {t('build.editor.deleteBase')}
      </DeleteRow>

      {/* Valid edits also save on their own after a pause. */}
      {(isDirty || saving || draft.status.state !== 'idle') && (
        <EditorFooter>
          {(isDirty || saving) && (
            <Button onClick={handleSave} disabled={!canSave} data-testid="save-base-btn" className="min-h-11">
              <Save className="h-4 w-4" aria-hidden />
              {t(saving ? 'build.compose.saving' : 'common.save')}
            </Button>
          )}
          <SaveStatusIndicator
            state={draft.status.state}
            error={draft.status.error}
            onRetry={() => void draft.saveNow()}
            onDiscard={draft.discard}
            onKeepMine={draft.keepMine}
            onUseLatest={draft.discard}
            data-testid="base-save-status"
          />
        </EditorFooter>
      )}
    </Editor>

      <CodesPrintSheet
        open={printOpen}
        gameName={game?.name ?? ''}
        onClose={() => setPrintOpen(false)}
        codes={[
          {
            id: base.id,
            name: base.name,
            value: printableTagUrl(base.id, base.nfcToken),
          },
        ]}
      />
      <ConfirmDeleteDialog
        open={confirmDeleteOpen}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          setConfirmDeleteOpen(false)
          if (baseRouteLocked) return
          deleteBase.mutate(baseId, { onSuccess: () => selectBase(null) })
        }}
        title={t('common.confirm.deleteBaseTitle')}
        description={deleteDescription}
      />
    </>
  )
}
