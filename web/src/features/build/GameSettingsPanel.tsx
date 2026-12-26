import { useMemo, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { readinessKey } from '@/lib/api/readiness'
import { getApiErrorMessage } from '@/lib/api/errors'
import { useReadinessChecks } from './useReadinessChecks'
import { PublicationSection } from './PublicationSection'
import { Choices, DeleteRow, Editor, EditorFooter, EditorSection, Field, FoldedSection, SwitchRow } from './EditorParts'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/feedback/ErrorState'
import { exportFile } from '@/lib/exportFile'
import { cn } from '@/lib/utils'
import { useNavigate } from 'react-router-dom'
import { Copy, Download, Pencil } from 'lucide-react'
import { SlideDrawer } from '@/components/layout/SlideDrawer'
import { useGame } from '@/hooks/queries/useGames'
import { useUpdateGame, useUpdateGameStatus, useDeleteGame, useLaunchGame } from '@/hooks/mutations/useGameMutations'
import { isPracticeGame, practiceHoursLeft } from '@/features/tutorials/practiceGame'
import { PracticeGameChoices } from '@/features/tutorials/PracticeGameChoices'
import { useGameOperators, useGameInvites } from '@/hooks/queries/useOperators'
import { useInviteOperator, useRevokeInvite, useRemoveOperator } from '@/hooks/mutations/useOperatorMutations'
import { useAuthStore } from '@/hooks/useAuth'
import { gamesApi } from '@/lib/api/games'
import { useWorkspaceStore } from '@/stores/workspace'
import type { TileSource, UnlockTrigger } from '@/types/game'
import type { GameStatus } from '@/types'
import { GameStatusBadge, useCheckInMethodLabel } from '@/components/status'
import { Input } from '@/components/ui/input'
import {
  CHECK_IN_METHODS,
  MAX_CHECK_IN_RADIUS_M,
  MIN_CHECK_IN_RADIUS_M,
  parseCheckInRadiusInput,
} from '@/types/checkIn'
import { isLocationCheckInAllowed, type CheckInMethod } from '@/types/checkIn'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useStages } from '@/hooks/queries/useStages'
import { contentLanguageOptions, normalizeContentLanguage } from '@/lib/contentLanguage'

const tileSources: Array<{ value: TileSource; label: string }> = [
  { value: 'osm', label: 'OpenStreetMap' },
  { value: 'voyager', label: 'Voyager' },
  { value: 'positron', label: 'Positron' },
  { value: 'swisstopo', label: 'Swisstopo' },
  { value: 'swisstopo-sat', label: 'Swisstopo Satellite' },
]

const unlockTriggers: UnlockTrigger[] = ['CHECK_IN', 'SUBMISSION', 'COMPLETED']

/** One of a few, each with a sentence saying what it does. */
function OptionCard({ on, danger = false, label, hint, testId, onSelect }: {
  on: boolean
  danger?: boolean
  label: string
  hint: string
  testId: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onSelect}
      data-testid={testId}
      className={cn(
        'min-h-11 w-full cursor-pointer rounded-lg border px-3 py-2.5 text-left transition-colors',
        on ? (danger ? 'border-destructive bg-destructive/10' : 'border-primary bg-primary/10') : 'border-border bg-background hover:bg-muted',
      )}
    >
      <span className="block text-sm font-medium text-foreground">{label}</span>
      <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
    </button>
  )
}

/** Shows a saved text; a click turns it into a field. */
function EditableButton({ children, label, testId, onClick }: { children: ReactNode; label: string; testId: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      data-testid={testId}
      className="flex min-h-11 w-full cursor-pointer items-start gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-muted"
    >
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{children}</span>
      <Pencil className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}

export default function GameSettingsPanel({
  gameId,
}: {
  gameId: string
}) {
  const { t, i18n } = useTranslation()
  const [baseOrderError, setBaseOrderError] = useState(false)
  const [languageError, setLanguageError] = useState(false)
  const openRouteEditor = useWorkspaceStore((s) => s.openRouteEditor)
  const selectBase = useWorkspaceStore((s) => s.selectBase)
  const settingsPanelOpen = useWorkspaceStore((s) => s.settingsPanelOpen)
  const toggleSettingsPanel = useWorkspaceStore((s) => s.toggleSettingsPanel)
  const navigate = useNavigate()
  const { data: game } = useGame(gameId)
  const { data: stages } = useStages(gameId)
  const updateGame = useUpdateGame(gameId)
  const languageOptions = useMemo(
    () => contentLanguageOptions(i18n.language, game?.contentLanguage),
    [i18n.language, game?.contentLanguage],
  )
  const updateStatus = useUpdateGameStatus(gameId)
  const deleteGame = useDeleteGame()

  // Operators
  const { data: operators } = useGameOperators(gameId)
  const { data: invites } = useGameInvites(gameId)
  const inviteOperator = useInviteOperator(gameId)
  const revokeInvite = useRevokeInvite(gameId)
  const removeOperator = useRemoveOperator(gameId)
  const currentUser = useAuthStore((s) => s.user)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteError, setInviteError] = useState<string | null>(null)

  // Export
  const [exporting, setExporting] = useState(false)
  const [codeCopied, setCodeCopied] = useState(false)

  // State change dialog
  const [stateTarget, setStateTarget] = useState<GameStatus | null>(null)
  const queries = useQueryClient()
  const launch = useLaunchGame(gameId)
  const resume = useReadinessChecks(settingsPanelOpen && stateTarget === 'live' ? gameId : '')
  // Ending freezes results, so the operator sees what is still unreviewed before confirming.
  const [ending, setEnding] = useState(false)
  const endSummary = useQuery({ queryKey: ['game', gameId, 'end-summary'], queryFn: () => gamesApi.getEndSummary(gameId), enabled: ending })
  const [progressChoice, setProgressChoice] = useState<'keep' | 'erase' | null>(null)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

  const currentTileSource = useMemo(
    () => (game?.tileSource as TileSource) ?? 'osm',
    [game?.tileSource],
  )

  const currentUnlockTrigger = useMemo(
    () => (game?.unlockTrigger as UnlockTrigger) ?? 'CHECK_IN',
    [game?.unlockTrigger],
  )

  // Game details (name/description)
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [editingDesc, setEditingDesc] = useState(false)
  const [draftDesc, setDraftDesc] = useState('')

  // Optimistic local state for toggles
  const [localUniform, setLocalUniform] = useState<boolean | null>(null)
  const [localBroadcast, setLocalBroadcast] = useState<boolean | null>(null)
  const methodLabel = useCheckInMethodLabel()
  const locationAllowed = isLocationCheckInAllowed(game)
  const [radiusDraft, setRadiusDraft] = useState<string | null>(null)
  const [radiusError, setRadiusError] = useState(false)

  const uniformValue = localUniform ?? game?.uniformAssignment ?? false
  const broadcastValue = localBroadcast ?? game?.broadcastEnabled ?? false
  const checkInLocked = game?.status !== 'setup'
  const defaultMethod: CheckInMethod = game?.defaultCheckInMethod ?? 'NFC'
  const defaultRadiusValue = radiusDraft ?? String(game?.defaultCheckInRadiusM ?? 15)

  if (!game) return null

  // OW-40: with stages, each stage is its own route; the game's switch only
  // governs the bases without a stage.
  const hasStages = (stages?.length ?? 0) > 0
  const orderedStages = (stages ?? []).filter((s) => s.enforceBaseOrder).map((s) => s.name)
  const routeEnforced = Boolean(game.enforceBaseOrder) || orderedStages.length > 0

  const saveName = () => {
    if (draftName.trim()) updateGame.mutate({ name: draftName.trim() }, { onSuccess: () => setEditingName(false) })
  }
  const saveDescription = () => updateGame.mutate({ description: draftDesc }, { onSuccess: () => setEditingDesc(false) })
  const askForLive = () => {
    void queries.invalidateQueries({ queryKey: readinessKey(gameId) })
    launch.reset()
    setStateTarget('live')
    setProgressChoice('keep')
  }

  return (
    <SlideDrawer
      open={settingsPanelOpen}
      onClose={() => { setStateTarget(null); toggleSettingsPanel() }}
      title={t('gameSettings.title')}
      peekable
    >
      <div className="min-h-0 flex-1 overflow-y-auto" data-testid="game-settings-panel">
        <Editor>
          {(game.status === 'live' || game.status === 'ended') && (
            <EditorSection title={t('lifecycle.revert.sectionTitle')} action={<GameStatusBadge status={game.status} />}>
              {game.status === 'live' && !ending && (
                <div>
                  <Button variant="outline" className="min-h-11 w-full border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setEnding(true)} data-testid="end-game-btn">
                    {t('lifecycle.endGame')}
                  </Button>
                  <p className="mt-1.5 text-xs text-muted-foreground">{t('lifecycle.endFreezes')}</p>
                </div>
              )}
              {game.status === 'live' && ending && (
                <div className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3" data-testid="end-game-confirm">
                  <p className="font-medium text-foreground">{t('lifecycle.endGameConfirmTitle')}</p>
                  {endSummary.isLoading && <p className="text-xs text-muted-foreground">{t('common.loading')}</p>}
                  {endSummary.data && (
                    <p className="text-sm text-foreground" data-testid="end-game-pending">
                      {endSummary.data.pendingReviews > 0
                        ? t('lifecycle.endPendingReviews', { count: endSummary.data.pendingReviews })
                        : t('lifecycle.endNoPending')}
                    </p>
                  )}
                  {endSummary.isError && <p className="text-xs text-destructive">{t('lifecycle.endSummaryFailed')}</p>}
                  <p className="text-xs text-muted-foreground">{t('lifecycle.endGameConfirmDescription', { teams: endSummary.data?.teams ?? 0 })}</p>
                  <p className="text-xs text-muted-foreground">{t('lifecycle.endFreezes')}</p>
                  <div className="flex gap-2">
                    <Button variant="outline" className="min-h-11 flex-1" onClick={() => setEnding(false)}>{t('common.cancel')}</Button>
                    <Button variant="destructive" className="min-h-11 flex-1"
                      onClick={() => updateStatus.mutate({ status: 'ended' }, { onSuccess: () => setEnding(false) })}
                      disabled={updateStatus.isPending || endSummary.isLoading}
                      data-testid="end-game-confirm-btn">
                      {t('lifecycle.endGame')}
                    </Button>
                  </div>
                </div>
              )}
              {game.status === 'ended' && (
                <div>
                  <Button variant="outline" className="min-h-11 w-full" onClick={askForLive} data-testid="revert-to-live-btn">
                    {t('lifecycle.revert.toLive')}
                  </Button>
                  <p className="mt-1.5 text-xs text-muted-foreground">{t('lifecycle.revert.toLiveHint')}</p>
                </div>
              )}
              <div>
                <Button variant="outline" className="min-h-11 w-full" data-testid="revert-to-setup-btn"
                  onClick={() => { setStateTarget('setup'); setProgressChoice(null) }}>
                  {t('lifecycle.revert.toSetup')}
                </Button>
                <p className="mt-1.5 text-xs text-muted-foreground">{t('lifecycle.revert.toSetupHint')}</p>
              </div>

              {stateTarget && (
                <div className="space-y-3 rounded-lg border border-warning/30 bg-warning/10 p-3">
                  <p className="font-medium text-foreground">
                    {t(stateTarget === 'setup' ? 'lifecycle.revert.confirmToSetup' : 'lifecycle.revert.confirmToLive')}
                  </p>
                  {stateTarget === 'setup' ? (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground">{t('lifecycle.revert.progressQuestion')}</p>
                      <OptionCard on={progressChoice === 'keep'} testId="progress-keep-btn" onSelect={() => setProgressChoice('keep')}
                        label={t('lifecycle.revert.keep')} hint={t('lifecycle.revert.keepHint')} />
                      <OptionCard danger on={progressChoice === 'erase'} testId="progress-erase-btn" onSelect={() => setProgressChoice('erase')}
                        label={t('lifecycle.revert.erase')} hint={t('lifecycle.revert.eraseHint')} />
                    </div>
                  ) : (
                    <div className="space-y-2 text-xs text-muted-foreground" role="status">
                      <p>{t('lifecycle.revert.resumeHint')}</p>
                      {resume.status === 'ready' ? resume.checks.map(check => <p key={`${check.issue?.code}:${check.issue?.entityId}:${check.label}`}>{check.label}</p>)
                        : <p>{t(resume.status === 'loading' ? 'readiness.checking' : resume.status === 'error' ? 'readiness.unavailable' : 'readiness.stale')}</p>}
                      {resume.status === 'error' && <Button variant="outline" className="min-h-11" onClick={() => void resume.retry()}>{t('readiness.retry')}</Button>}
                      {launch.isError && <p role="alert">{getApiErrorMessage(launch.error, t('readiness.changed'))}</p>}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Button variant="outline" className="min-h-11 flex-1" onClick={() => { setStateTarget(null); setProgressChoice(null) }}>
                      {t('common.cancel')}
                    </Button>
                    <Button
                      variant={progressChoice === 'erase' ? 'destructive' : 'default'}
                      className="min-h-11 flex-1"
                      onClick={() => {
                        if (stateTarget === 'live') {
                          if (resume.allPassed) launch.mutate(undefined, { onSuccess: () => setStateTarget(null) })
                          return
                        }
                        updateStatus.mutate(
                          { status: stateTarget, resetProgress: stateTarget === 'setup' && progressChoice === 'erase' },
                          { onSuccess: () => { setStateTarget(null); setProgressChoice(null) } },
                        )
                      }}
                      disabled={
                        (stateTarget === 'setup' && progressChoice === null)
                        || updateStatus.isPending
                        || (stateTarget === 'live' && (!resume.allPassed || launch.isPending))
                      }
                      data-testid="confirm-state-change-btn"
                    >
                      {updateStatus.isPending || launch.isPending ? t('lifecycle.revert.reverting') : t('lifecycle.revert.confirm')}
                    </Button>
                  </div>
                </div>
              )}
            </EditorSection>
          )}

          <EditorSection title={t('gameSettings.details')}>
            <Field label={t('gameSettings.name')} htmlFor={editingName ? 'game-name' : undefined}>
              {editingName ? (
                <div className="flex gap-2">
                  <Input
                    id="game-name"
                    autoFocus
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    data-testid="game-name-input"
                    className="min-h-11 min-w-0 flex-1"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveName()
                      if (e.key === 'Escape') setEditingName(false)
                    }}
                  />
                  <Button className="min-h-11" disabled={!draftName.trim()} onClick={saveName}>{t('common.save')}</Button>
                </div>
              ) : (
                <EditableButton label={t('gameSettings.name')} testId="edit-game-name-btn" onClick={() => { setDraftName(game.name); setEditingName(true) }}>
                  <span className="font-display text-lg font-bold leading-snug">{game.name}</span>
                </EditableButton>
              )}
            </Field>

            <Field label={t('gameSettings.description')} htmlFor={editingDesc ? 'game-description' : undefined}>
              {editingDesc ? (
                <div className="space-y-2">
                  <Textarea
                    id="game-description"
                    autoFocus
                    value={draftDesc}
                    onChange={(e) => setDraftDesc(e.target.value)}
                    rows={4}
                    data-testid="game-description-input"
                    onKeyDown={(e) => { if (e.key === 'Escape') setEditingDesc(false) }}
                  />
                  <div className="flex justify-end gap-2">
                    <Button variant="outline" className="min-h-11" onClick={() => setEditingDesc(false)}>{t('common.cancel')}</Button>
                    <Button className="min-h-11" onClick={saveDescription}>{t('common.save')}</Button>
                  </div>
                </div>
              ) : (
                <EditableButton label={t('gameSettings.description')} testId="edit-game-desc-btn" onClick={() => { setDraftDesc(game.description); setEditingDesc(true) }}>
                  {game.description || <span className="text-muted-foreground">{t('gameSettings.noDescription')}</span>}
                </EditableButton>
              )}
            </Field>

            {/* OW-33: the language of the game's own content, shown to players before they join. */}
            <div data-testid="game-content-language">
              <Field label={t('gameSettings.contentLanguage')} htmlFor="game-content-language"
                hint={<span id="game-content-language-hint">{t('gameSettings.contentLanguageHint')}</span>}>
                <Select
                  id="game-content-language"
                  value={normalizeContentLanguage(game.contentLanguage) ?? ''}
                  disabled={updateGame.isPending}
                  aria-describedby="game-content-language-hint"
                  onChange={(e) => {
                    setLanguageError(false)
                    // An empty string clears the language back to unknown.
                    updateGame.mutate({ contentLanguage: e.target.value }, { onError: () => setLanguageError(true) })
                  }}
                  data-testid="game-content-language-select"
                  className="min-h-11 text-base sm:text-sm"
                >
                  <option value="">{t('gameSettings.contentLanguageUnknown')}</option>
                  {languageOptions.map((option) => (
                    <option key={option.code} value={option.code}>{option.name}</option>
                  ))}
                </Select>
              </Field>
              {languageError && <ErrorState className="mt-2 h-auto p-2" title={t('gameSettings.contentLanguageError')} />}
            </div>
          </EditorSection>

          <EditorSection title={t('checkIn.group')} hint={t('gameSettings.checkInHint')}>
            <Choices
              label={t('checkIn.defaultMethod')}
              data-testid="checkin-default-method"
              value={defaultMethod}
              disabled={checkInLocked || updateGame.isPending}
              testId={(method) => `checkin-default-method-${method.toLowerCase()}`}
              options={CHECK_IN_METHODS.map((method) => ({
                value: method,
                label: methodLabel(method),
                locked: method === 'LOCATION' && !locationAllowed && defaultMethod !== method,
                describedBy: 'checkin-location-plan',
              }))}
              onChange={(method) => updateGame.mutate({ defaultCheckInMethod: method })}
            />
            {!locationAllowed && defaultMethod !== 'LOCATION' && (
              <p id="checkin-location-plan" data-testid="checkin-location-plan" className="text-xs text-muted-foreground">
                {t('checkIn.locationPaid')}{' '}
                <button type="button" className="cursor-pointer underline underline-offset-2 hover:text-foreground" onClick={() => navigate('/billing')}>
                  {t('checkIn.locationPaidCta')}
                </button>
              </p>
            )}
            {defaultMethod === 'LOCATION' && (
              <div>
                <Field label={t('checkIn.defaultRadius')} htmlFor="checkin-default-radius">
                  <Input
                    id="checkin-default-radius"
                    data-testid="checkin-default-radius"
                    type="number"
                    inputMode="numeric"
                    className="min-h-11"
                    min={MIN_CHECK_IN_RADIUS_M}
                    max={MAX_CHECK_IN_RADIUS_M}
                    disabled={checkInLocked || updateGame.isPending}
                    aria-invalid={radiusError}
                    aria-describedby={radiusError ? 'checkin-default-radius-error' : undefined}
                    value={defaultRadiusValue}
                    onChange={(e) => {
                      setRadiusDraft(e.target.value)
                      setRadiusError(false)
                    }}
                    onBlur={() => {
                      if (radiusDraft === null) return
                      const parsed = parseCheckInRadiusInput(radiusDraft)
                      if (!parsed.ok || parsed.value === null) {
                        setRadiusError(true)
                        return
                      }
                      setRadiusError(false)
                      if (parsed.value === game.defaultCheckInRadiusM) {
                        setRadiusDraft(null)
                        return
                      }
                      updateGame.mutate({ defaultCheckInRadiusM: parsed.value }, { onSettled: () => setRadiusDraft(null) })
                    }}
                  />
                </Field>
                {radiusError ? (
                  <p id="checkin-default-radius-error" data-testid="checkin-default-radius-error" className="mt-1.5 text-xs text-destructive">
                    {t('checkIn.radiusInvalid')}
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs text-muted-foreground">{t('gameSettings.radiusHint')}</p>
                )}
              </div>
            )}
            {checkInLocked && <p className="text-xs text-muted-foreground">{t('checkIn.setupOnly')}</p>}
          </EditorSection>

          <EditorSection title={t('gameSettings.progression')}>
            <div className="space-y-2" data-testid="base-order-setting">
              <SwitchRow
                id="enforce-base-order"
                data-testid="enforce-base-order-switch"
                label={t(hasStages ? 'baseOrder.enforceUnstaged' : 'baseOrder.enforce')}
                checked={game.enforceBaseOrder ?? false}
                disabled={game.status !== 'setup' || updateGame.isPending}
                onCheckedChange={(enforceBaseOrder) => {
                  setBaseOrderError(false)
                  updateGame.mutate({ enforceBaseOrder }, { onError: () => setBaseOrderError(true) })
                }}
              />
              <p className="text-xs text-muted-foreground">{t('baseOrder.description')}</p>
              {hasStages && (
                <p className="text-xs text-muted-foreground" data-testid="base-order-stages-note">
                  {t('baseOrder.stagesHaveOwnOrder')}
                  {orderedStages.length > 0 && <> {t('baseOrder.orderedStages', { stages: orderedStages.join(', ') })}</>}
                </p>
              )}
              {game.status !== 'setup' && <p className="text-xs text-muted-foreground">{t('baseOrder.setupOnly')}</p>}
              {baseOrderError && <ErrorState className="h-auto p-2" title={t('baseOrder.settingsError')} />}
              {routeEnforced && (
                <Button variant="outline" className="h-auto min-h-11 w-full whitespace-normal" onClick={() => { selectBase(null); openRouteEditor() }}>
                  {t('baseOrder.arrange')}
                </Button>
              )}
            </div>
            <SwitchRow
              id="uniform-assignment"
              data-testid="toggle-uniform-assignment"
              label={t('gameSettings.uniformAssignment')}
              hint={t('gameSettings.uniformAssignmentHint')}
              checked={uniformValue}
              onCheckedChange={(value) => {
                setLocalUniform(value)
                updateGame.mutate({ uniformAssignment: value }, { onSettled: () => setLocalUniform(null) })
              }}
            />
            <div className="space-y-2" role="group" aria-labelledby="unlock-trigger-label">
              <p id="unlock-trigger-label" className="text-sm font-medium text-foreground">{t('gameSettings.unlockTrigger')}</p>
              {unlockTriggers.map((trigger) => (
                <OptionCard
                  key={trigger}
                  on={currentUnlockTrigger === trigger}
                  testId={`unlock-trigger-${trigger}`}
                  label={t(`gameSettings.unlockTriggers.${trigger}.label`)}
                  hint={t(`gameSettings.unlockTriggers.${trigger}.description`)}
                  onSelect={() => updateGame.mutate({ unlockTrigger: trigger })}
                />
              ))}
            </div>
          </EditorSection>

          <EditorSection title={t('gameSettings.operators')} hint={t('gameSettings.operatorsHint')}>
            <ul className="divide-y divide-border">
              {operators?.map((op) => (
                <li key={op.id} className="flex min-h-13 items-center justify-between gap-3 py-1" data-testid={`operator-${op.id}`}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{op.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{op.email}</p>
                  </div>
                  {op.id === game.createdBy ? (
                    <span className="shrink-0 text-xs text-muted-foreground">{t('gameSettings.owner')}</span>
                  ) : op.id !== currentUser?.id ? (
                    <Button variant="ghost" className="min-h-11 shrink-0 text-destructive hover:text-destructive"
                      onClick={() => removeOperator.mutate(op.id)} data-testid={`remove-operator-${op.id}`}>
                      {t('gameSettings.remove')}
                    </Button>
                  ) : null}
                </li>
              ))}
              {invites?.map((inv) => (
                <li key={inv.id} className="flex min-h-13 items-center justify-between gap-3 py-1" data-testid={`invite-${inv.id}`}>
                  <div className="min-w-0">
                    <p className="truncate text-sm text-foreground">{inv.email}</p>
                    <p className="text-xs text-muted-foreground">{t('gameSettings.invited')}</p>
                  </div>
                  <Button variant="ghost" className="min-h-11 shrink-0 text-destructive hover:text-destructive"
                    onClick={() => revokeInvite.mutate(inv.id)} data-testid={`revoke-invite-${inv.id}`}>
                    {t('gameSettings.revoke')}
                  </Button>
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Input
                type="email"
                value={inviteEmail}
                onChange={(e) => {
                  setInviteEmail(e.target.value)
                  setInviteError(null)
                }}
                placeholder={t('gameSettings.inviteEmail')}
                aria-label={t('gameSettings.inviteEmail')}
                data-testid="invite-email-input"
                className="min-h-11 min-w-0 flex-1"
              />
              <Button
                variant="outline"
                className="min-h-11 shrink-0"
                onClick={() => {
                  if (!inviteEmail.trim()) return
                  setInviteError(null)
                  inviteOperator.mutate(inviteEmail.trim(), {
                    onSuccess: () => setInviteEmail(''),
                    onError: () => setInviteError(t('gameSettings.inviteFailed')),
                  })
                }}
                disabled={!inviteEmail.trim() || inviteOperator.isPending}
                data-testid="send-invite-btn"
              >
                {inviteOperator.isPending ? t('gameSettings.sending') : t('gameSettings.invite')}
              </Button>
            </div>
            {inviteError && <p className="text-xs text-destructive" role="alert">{inviteError}</p>}
          </EditorSection>

          <EditorSection title={t('gameSettings.broadcast')}>
            <SwitchRow
              id="broadcast-enabled"
              data-testid="toggle-broadcast"
              label={t('gameSettings.broadcastEnabled')}
              hint={t('gameSettings.broadcastHint')}
              checked={broadcastValue}
              onCheckedChange={(value) => {
                setLocalBroadcast(value)
                updateGame.mutate({ broadcastEnabled: value }, { onSettled: () => setLocalBroadcast(null) })
              }}
            />
            {broadcastValue && (
              <Field label={t('gameSettings.broadcastCode')} htmlFor="broadcast-code">
                <div className="flex gap-2">
                  <Input
                    id="broadcast-code"
                    type="text"
                    readOnly
                    value={game.broadcastCode ?? ''}
                    onFocus={(e) => e.target.select()}
                    data-testid="broadcast-code-input"
                    className="min-h-11 min-w-0 flex-1 font-mono text-lg tracking-widest"
                  />
                  <Button variant="outline" className="min-h-11" disabled={!game.broadcastCode}
                    onClick={() => void navigator.clipboard.writeText(game.broadcastCode ?? '').then(() => setCodeCopied(true)).catch(() => setCodeCopied(false))}>
                    <Copy className="h-4 w-4" aria-hidden />
                    {t(codeCopied ? 'teams.copied' : 'common.copy')}
                  </Button>
                </div>
              </Field>
            )}
            <PublicationSection game={game} />
          </EditorSection>

          {isPracticeGame(game) && (
            <EditorSection title={t('tutorials.practice.settingsTitle')} data-testid="practice-game-section">
              <p className="text-xs text-muted-foreground">
                {game.status === 'ended'
                  ? t('tutorials.practice.settingsBodyEnded')
                  : t('tutorials.practice.settingsBody', { hours: practiceHoursLeft(game.tutorialExpiresAt) })}
              </p>
              <PracticeGameChoices gameId={gameId} />
            </EditorSection>
          )}

          <FoldedSection title={t('gameSettings.map')} summary={tileSources.find((ts) => ts.value === currentTileSource)?.label}>
            <Choices
              label={t('gameSettings.map')}
              value={currentTileSource}
              testId={(source) => `tile-source-${source}`}
              options={tileSources}
              onChange={(tileSource) => updateGame.mutate({ tileSource })}
            />
          </FoldedSection>

          <FoldedSection title={t('gameSettings.export')}>
            <p className="text-xs text-muted-foreground">{t('gameSettings.exportHint')}</p>
            <Button
              variant="outline"
              className="min-h-11 w-full"
              onClick={async () => {
                setExporting(true)
                try {
                  const blob = await gamesApi.exportGame(gameId)
                  await exportFile(blob, `${game.name.replace(/[^a-z0-9]/gi, '-').toLowerCase()}-export.json`)
                } catch {
                  // silent — blob error already handled in gamesApi
                } finally {
                  setExporting(false)
                }
              }}
              disabled={exporting}
              data-testid="export-game-btn"
            >
              <Download className="h-4 w-4" aria-hidden />
              {exporting ? t('gameSettings.exporting') : t('gameSettings.exportGame')}
            </Button>
          </FoldedSection>

          {showDeleteConfirm ? (
            <div className="py-5">
              <div className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
                <p className="font-medium text-foreground">{t('gameSettings.deleteConfirm')}</p>
                <p className="text-xs text-muted-foreground">{t('gameSettings.deleteConfirmBody')}</p>
                <div className="flex gap-2">
                  <Button variant="outline" className="min-h-11 flex-1" onClick={() => setShowDeleteConfirm(false)}>{t('common.cancel')}</Button>
                  <Button variant="destructive" className="min-h-11 flex-1"
                    onClick={() => deleteGame.mutate(gameId, { onSuccess: () => navigate('/dashboard') })}
                    disabled={deleteGame.isPending}
                    data-testid="confirm-delete-btn">
                    {deleteGame.isPending ? t('gameSettings.deleting') : t('gameSettings.deleteForever')}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <DeleteRow onClick={() => setShowDeleteConfirm(true)} data-testid="delete-game-btn" note={t('gameSettings.deleteHint')}>
              {t('gameSettings.deleteGame')}
            </DeleteRow>
          )}

          <EditorFooter>
            <p role="status" data-testid="settings-save-status" className={cn('text-xs', updateGame.isError ? 'text-destructive' : 'text-muted-foreground')}>
              {t(updateGame.isPending ? 'common.saving' : updateGame.isError ? 'gameSettings.notSaved' : updateGame.isSuccess ? 'gameSettings.saved' : 'gameSettings.savesItself')}
            </p>
          </EditorFooter>
        </Editor>
      </div>
    </SlideDrawer>
  )
}
