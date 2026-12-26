import { useState, useMemo, useCallback, useRef } from 'react'
import { Choices, DeleteRow, Editor, EditorFooter, EditorSection, Field, FoldedSection, SwitchRow } from './EditorParts'
import { useAuthStore } from '@/lib/auth/store'
import { getApiErrorMessage } from '@/lib/api/errors'
import { SaveStatusIndicator } from '@/components/status'
import { draftKey } from './drafts/draftStore'
import { useEntityDraft } from './drafts/useEntityDraft'
import { challengeDraftFields, challengeDraftIsValid, type ChallengeDraftFields } from './drafts/challengeDraft'
import { choiceOptionsForType, choiceOptionsPayload } from '@/lib/choiceOptions'
import { ChoiceOptionsEditor } from '@/components/inputs/ChoiceOptionsEditor'
import { Camera, CircleDot, Footprints, ListChecks, PenLine, Save } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import DOMPurify from 'dompurify'
import { TagPicker } from '@/components/data/TagPicker'
import { TeamVariablesEditor } from '@/components/data/TeamVariablesEditor'
import { CreateVariableDialog } from '@/components/data/CreateVariableDialog'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useAssignments } from '@/hooks/queries/useAssignments'
import { useBases } from '@/hooks/queries/useBases'
import { useTeams } from '@/hooks/queries/useTeams'
import {
  useGameVariables,
  useChallengeVariables,
} from '@/hooks/queries/useVariables'
import {
  useUpdateChallenge,
  useDeleteChallenge,
} from '@/hooks/mutations/useChallengeMutations'
import { ChallengeAssignmentSection } from './ChallengeAssignmentSection'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Button } from '@/components/ui/button'
import { LazyRichTextEditor } from '@/components/editor/LazyRichTextEditor'
import { ResourcePicker } from '@/components/editor/ResourcePicker'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { VariableAwareChipInput, type VariableAwareChipInputHandle } from '@/components/inputs/VariableAwareChipInput'
import {
  resolveTemplate,
  type VariableMap,
} from '@/lib/variables/resolveTemplate'
import { findUndefinedReferences } from '@/lib/variables/scanReferences'
import { cn } from '@/lib/utils'
import { isChoiceAnswerType, type AnswerType, type ChoiceOption } from '@/types/v2'

// Allowlist mirrored from RichTextEditor#sanitize; the resolved preview is
// rendered via dangerouslySetInnerHTML after variable substitution, and a
// variable VALUE could contain `<script>` — so we re-sanitize here too.
const PREVIEW_SANITIZE_CONFIG = {
  ALLOWED_TAGS: [
    'p',
    'br',
    'strong',
    'em',
    'h1',
    'h2',
    'h3',
    'ul',
    'ol',
    'li',
    'blockquote',
    'code',
    'pre',
    'img',
    'audio',
    'a',
    'div',
    'span',
  ],
  ALLOWED_ATTR: [
    'src',
    'alt',
    'href',
    'target',
    'rel',
    'controls',
    'preload',
    'style',
    'class',
    'data-type',
    'data-resource-id',
    'data-resource-name',
    'data-resource-size',
    'data-resource-type',
    'data-variable-key',
    'contenteditable',
  ],
}

const ANSWER_TYPES: AnswerType[] = ['text', 'file', 'none', 'single_choice', 'multiple_choice']

const ANSWER_ICONS = { text: PenLine, file: Camera, none: Footprints, single_choice: CircleDot, multiple_choice: ListChecks }

interface ChallengeDetailProps {
  challengeId: string
  gameId: string
}

export function ChallengeDetail({ challengeId, gameId }: ChallengeDetailProps) {
  const { t } = useTranslation()
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const { data: challenges = [] } = useChallenges(gameId)
  const { data: assignments = [] } = useAssignments(gameId)
  const { data: bases = [] } = useBases(gameId)
  const { data: teams = [] } = useTeams(gameId)
  const { data: gameVarsData } = useGameVariables(gameId)
  const { data: challengeVarsData } = useChallengeVariables(gameId, challengeId)
  const gameVars = useMemo(() => gameVarsData?.variables ?? [], [gameVarsData])
  const challengeVars = useMemo(
    () => challengeVarsData?.variables ?? [],
    [challengeVarsData],
  )
  const availableKeys = useMemo(
    () =>
      Array.from(
        new Set([
          ...gameVars.map((v) => v.key),
          ...challengeVars.map((v) => v.key),
        ]),
      ),
    [gameVars, challengeVars],
  )
  const updateChallenge = useUpdateChallenge(gameId)
  const deleteChallenge = useDeleteChallenge(gameId)
  const selectBase = useWorkspaceStore((s) => s.selectBase)
  const selectChallenge = useWorkspaceStore((s) => s.selectChallenge)
  const { active } = useWorkspaceContext()
  const orgId = active.type === 'org' ? active.orgId : undefined

  // Resource picker state
  const [showResourcePicker, setShowResourcePicker] = useState(false)
  const [activeEditorField, setActiveEditorField] = useState<
    'content' | 'completion' | null
  >(null)
  const contentEditorRef = useRef<
    | ((resource: {
        id: string
        name: string
        sizeBytes: number
        contentType: string
      }) => void)
    | null
  >(null)
  const completionEditorRef = useRef<
    | ((resource: {
        id: string
        name: string
        sizeBytes: number
        contentType: string
      }) => void)
    | null
  >(null)

  // Refs for programmatic pill insertion after the create-variable dialog
  // resolves — one per editor so we can insert into the originating field.
  const contentInsertVariableRef = useRef<((key: string) => void) | null>(null)
  const answerInputRef = useRef<VariableAwareChipInputHandle>(null)
  const completionInsertVariableRef = useRef<((key: string) => void) | null>(
    null,
  )

  // Create-variable dialog state — opened from the `{{foo` autocomplete.
  const [createVarDialogOpen, setCreateVarDialogOpen] = useState(false)
  const [createVarInitialKey, setCreateVarInitialKey] = useState('')
  const [createVarTargetField, setCreateVarTargetField] = useState<
    'content' | 'completion'
  >('content')

  const challenge = challenges.find((c) => c.id === challengeId)

  // Preview-as-team state — toggles the editors from authoring to read-only
  // rendering with `{{key}}` references resolved for the selected team.
  const [previewMode, setPreviewMode] = useState(false)
  const [previewTeamId, setPreviewTeamId] = useState<string | null>(null)

  // Local form state lives in a persisted, account-scoped draft (see
  // drafts/useEntityDraft): a refetch never overwrites what the operator
  // typed, and the draft survives leaving the editor or a killed WebView.
  const accountId = useAuthStore((s) => s.user?.id)
  const correctAnswerKey = challenge?.correctAnswer?.join('\u0000')
  const unlocksKey = challenge?.unlocksBaseIds?.join('\u0000')
  const choiceOptionsKey = challenge?.choiceOptions?.map((o) => `${o.id}:${o.correct}:${o.text}`).join('\u0000')
  const serverFields = useMemo(
    () => (challenge ? challengeDraftFields(challenge) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      challenge?.id,
      challenge?.title,
      challenge?.answerType,
      challenge?.autoValidate,
      challenge?.description,
      challenge?.content,
      correctAnswerKey,
      choiceOptionsKey,
      challenge?.points,
      challenge?.operatorNotes,
      challenge?.locationBound,
      unlocksKey,
      challenge?.completionContent,
    ],
  )
  const saveFields = useCallback(
    async (fields: ChallengeDraftFields) => {
      const current = challenges.find((c) => c.id === challengeId)
      if (!current) throw new Error(t('build.challengeNotFound'))
      const updated = await updateChallenge.mutateAsync({
        challengeId,
        dto: {
          title: fields.title,
          answerType: fields.answerType,
          autoValidate: fields.autoValidate,
          description: fields.description,
          content: fields.content,
          correctAnswer: fields.correctAnswer.length > 0 ? fields.correctAnswer : undefined,
          // The server replaces the options on every update of a choice challenge.
          choiceOptions: isChoiceAnswerType(fields.answerType) ? choiceOptionsPayload(fields.choiceOptions) : undefined,
          points: Number(fields.points) || 0,
          operatorNotes: fields.operatorNotes || undefined,
          locationBound: fields.locationBound,
          completionContent: fields.completionContent,
          // Unlock targets need a pinned, location-bound challenge; the server
          // ignores them otherwise, so send exactly what the editor shows.
          unlocksBaseIds: fields.locationBound && current.fixedBaseId ? fields.unlocks : [],
          // The update replaces the whole row: fields this form does not edit
          // are carried over, or the server would clear them.
          tagIds: current.tagIds ?? [],
          requirePresenceToSubmit: current.requirePresenceToSubmit ?? false,
        },
      })
      return challengeDraftFields(updated)
    },
    [challenges, challengeId, updateChallenge, t],
  )
  const describeSaveError = useCallback(
    (error: unknown) => getApiErrorMessage(error, t('common.unknownError')),
    [t],
  )
  // Unknown {{variables}} are only a warning, but they are worth a look before
  // the row goes out, so the background save waits until they are resolved.
  const [autosaveAllowed, setAutosaveAllowed] = useState(true)
  const draft = useEntityDraft<ChallengeDraftFields>({
    key: draftKey(accountId, gameId, 'challenge', challengeId),
    server: serverFields,
    validate: challengeDraftIsValid,
    save: saveFields,
    autosave: autosaveAllowed,
    describeError: describeSaveError,
  })
  const fields = draft.fields ?? serverFields
  const localTitle = fields?.title ?? ''
  const localAnswerType: AnswerType = fields?.answerType ?? 'text'
  const localAutoValidate = fields?.autoValidate ?? false
  const localDescription = fields?.description ?? ''
  const localContent = fields?.content ?? ''
  const localCorrectAnswer = useMemo(() => fields?.correctAnswer ?? [], [fields?.correctAnswer])
  const localChoiceOptions = useMemo(() => fields?.choiceOptions ?? [], [fields?.choiceOptions])
  const localPoints = fields?.points ?? '0'
  const localOperatorNotes = fields?.operatorNotes ?? ''
  const localLocationBound = fields?.locationBound ?? false
  const localUnlocks = useMemo(() => fields?.unlocks ?? [], [fields?.unlocks])
  const localCompletionContent = fields?.completionContent ?? ''
  const update = draft.update
  const setLocalTitle = (title: string) => update({ title })
  // Becoming a choice challenge starts from its earlier options, or two empty ones.
  const setLocalAnswerType = (answerType: AnswerType) =>
    update((current) => ({ ...current, answerType, choiceOptions: choiceOptionsForType(answerType, current.choiceOptions) }))
  const setLocalChoiceOptions = (choiceOptions: ChoiceOption[]) => update({ choiceOptions })
  const setLocalAutoValidate = (autoValidate: boolean) => update({ autoValidate })
  const setLocalDescription = (description: string) => update({ description })
  const setLocalContent = useCallback((content: string) => update({ content }), [update])
  const setLocalCorrectAnswer = useCallback((correctAnswer: string[]) => update({ correctAnswer }), [update])
  const setLocalPoints = (points: string) => update({ points })
  const setLocalOperatorNotes = (operatorNotes: string) => update({ operatorNotes })
  const setLocalLocationBound = (locationBound: boolean) => update({ locationBound })
  const setLocalUnlocks = (unlocks: string[]) => update({ unlocks })
  const setLocalCompletionContent = useCallback((completionContent: string) => update({ completionContent }), [update])

  // For delete cascade count
  // Hidden bases this challenge may reveal; never its own pinned base.
  const hiddenTargets = useMemo(
    () =>
      bases.filter((base) => base.hidden && base.id !== challenge?.fixedBaseId),
    [bases, challenge?.fixedBaseId],
  )
  // A base opens from exactly one challenge (the server rejects a second),
  // so a target another challenge already reveals is shown but not offered.
  const claimedBy = useMemo(() => {
    const map = new Map<string, string>()
    for (const other of challenges) {
      if (other.id === challengeId) continue
      for (const baseId of other.unlocksBaseIds ?? [])
        map.set(baseId, other.title)
    }
    return map
  }, [challenges, challengeId])

  const challengeAssignments = useMemo(
    () => assignments.filter((a) => a.challengeId === challengeId),
    [assignments, challengeId],
  )

  const showAnswerConfig = localAnswerType === 'text' && localAutoValidate
  const showChoiceOptions = isChoiceAnswerType(localAnswerType)

  // Undefined-key guard: collect every `{{key}}` referenced in authoring
  // fields and flag any that aren't defined as game/challenge variables.
  const undefinedKeys = useMemo(
    () =>
      findUndefinedReferences(
        [
          localContent,
          localCompletionContent,
          ...(showAnswerConfig ? localCorrectAnswer : []),
          ...(showChoiceOptions ? localChoiceOptions.map((o) => o.text) : []),
        ],
        new Set(availableKeys),
      ),
    [
      localContent,
      localCompletionContent,
      localCorrectAnswer,
      localChoiceOptions,
      availableKeys,
      showAnswerConfig,
      showChoiceOptions,
    ],
  )
  const wantAutosave = undefinedKeys.length === 0
  if (wantAutosave !== autosaveAllowed) setAutosaveAllowed(wantAutosave)

  const handleSave = useCallback(() => {
    if (undefinedKeys.length > 0) {
      const ok = window.confirm(
        t('build.editor.unknownConfirm', { names: undefinedKeys.map((k) => `{{${k}}}`).join(', ') }),
      )
      if (!ok) return
    }
    // The explicit button always sends the row, edited or not.
    void draft.saveNow({ force: true })
  }, [undefinedKeys, draft, t])

  // Preview-team resolution: merge game + challenge vars, challenge wins.
  const sortedTeams = useMemo(
    () => [...teams].sort((a, b) => a.name.localeCompare(b.name)),
    [teams],
  )
  const previewTeam = useMemo(
    () =>
      sortedTeams.find((tm) => tm.id === previewTeamId) ??
      sortedTeams[0] ??
      null,
    [sortedTeams, previewTeamId],
  )
  const previewVars = useMemo<VariableMap>(() => {
    const map = new Map<string, string>()
    if (!previewTeam) return map
    for (const v of gameVars) {
      const val = v.teamValues?.[previewTeam.id]
      if (val != null) map.set(v.key, val)
    }
    for (const v of challengeVars) {
      const val = v.teamValues?.[previewTeam.id]
      if (val != null) map.set(v.key, val)
    }
    return map
  }, [gameVars, challengeVars, previewTeam])

  // "Create variable..." autocomplete action — opens a dialog prefilled
  // with the partial key the user typed after `{{`. On confirm, the new
  // variable is persisted (challenge-scoped) and the pill is inserted into
  // the originating editor at the current caret.
  const handleCreateContentVariable = useCallback((partial: string) => {
    setCreateVarTargetField('content')
    setCreateVarInitialKey(partial)
    setCreateVarDialogOpen(true)
  }, [])
  const handleCreateCompletionVariable = useCallback((partial: string) => {
    setCreateVarTargetField('completion')
    setCreateVarInitialKey(partial)
    setCreateVarDialogOpen(true)
  }, [])

  const handleVariableCreated = useCallback(
    (newKey: string) => {
      setCreateVarDialogOpen(false)
      // Insert the pill into the editor that triggered the dialog. The
      // original trigger caret is gone after the dialog round-trip, but
      // the editor still has its last known selection; `.focus()` restores
      // it before we insert.
      const ref =
        createVarTargetField === 'content'
          ? contentInsertVariableRef
          : completionInsertVariableRef
      ref.current?.(newKey)
    },
    [createVarTargetField],
  )

  // Resolved preview HTML — sanitized AFTER variable substitution so a
  // team-variable VALUE can't smuggle `<script>` through the editor's
  // authoring-time sanitize pass.
  const resolvedContentHtml = useMemo(
    () =>
      DOMPurify.sanitize(
        resolveTemplate(localContent, previewVars),
        PREVIEW_SANITIZE_CONFIG,
      ),
    [localContent, previewVars],
  )
  const resolvedCompletionHtml = useMemo(
    () =>
      DOMPurify.sanitize(
        resolveTemplate(localCompletionContent, previewVars),
        PREVIEW_SANITIZE_CONFIG,
      ),
    [localCompletionContent, previewVars],
  )

  if (!challenge) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
        {t('build.challengeNotFound')}
      </div>
    )
  }
  // The rich text editors take their initial content once, so the form waits
  // for the draft (a recovered one included) before it mounts them.
  if (!draft.fields) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground text-sm" data-testid="challenge-detail-loading">
        {t('common.loading')}
      </div>
    )
  }

  const deleteCascadeCount = challengeAssignments.length
  const deleteDescription =
    t('common.confirm.deleteChallengeDescription') +
    (deleteCascadeCount > 0
      ? ' ' +
        t('common.confirm.deleteChallengeCascade', {
          count: deleteCascadeCount,
        })
      : '')

  return (
    <>
    <Editor data-testid="challenge-detail" data-panel="editor">
      <div className="space-y-4 pb-5 pt-4">
        <Field label={t('build.editor.title')} htmlFor="challenge-title">
          <Input
            id="challenge-title"
            value={localTitle}
            onChange={(e) => setLocalTitle(e.target.value)}
            data-testid="challenge-title-input"
            className="h-12 font-display text-lg font-bold"
          />
        </Field>
        <Field label={t('build.editor.shortDescription')} htmlFor="challenge-short">
          <Textarea
            id="challenge-short"
            rows={2}
            value={localDescription}
            onChange={(e) => setLocalDescription(e.target.value)}
            data-testid="challenge-description"
            className="resize-none text-base md:text-sm"
          />
        </Field>
      </div>

      <EditorSection title={t('build.editor.answerType')}>
        <Choices<AnswerType>
          label={t('build.editor.answerType')}
          data-testid="answer-type-group"
          value={localAnswerType}
          options={ANSWER_TYPES.map((type) => {
            const Icon = ANSWER_ICONS[type]
            return { value: type, label: t(`build.answerType.${type}`), icon: <Icon className="h-4 w-4" aria-hidden /> }
          })}
          onChange={setLocalAnswerType}
          testId={(type) => `answer-type-${type}`}
        />
        <p className="text-xs text-muted-foreground">{t(`build.answerHint.${localAnswerType}`)}</p>

        {/* Matching answers is only applicable to text submissions. */}
        {localAnswerType === 'text' && (
          <SwitchRow
            id="challenge-auto-validate"
            label={t('build.editor.autoValidate')}
            checked={localAutoValidate}
            onCheckedChange={setLocalAutoValidate}
            data-testid="auto-validate-toggle"
          />
        )}

        {/* A choice challenge is its options and their answer key; the
            server grades it, so there is no automatic-checking switch. */}
        {showChoiceOptions && (
          previewMode ? (
            <ul className="space-y-1.5" data-testid="choice-options-preview" aria-label={t('build.choice.options')}>
              {localChoiceOptions.map((option, index) => (
                <li key={option.id ?? `new-${index}`} className="flex items-start gap-2 rounded-md border border-input bg-muted/30 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 break-words">{resolveTemplate(option.text, previewVars)}</span>
                  {option.correct && <span className="shrink-0 text-xs font-medium text-success">{t('build.choice.correct')}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <ChoiceOptionsEditor
              answerType={localAnswerType as 'single_choice' | 'multiple_choice'}
              options={localChoiceOptions}
              onChange={setLocalChoiceOptions}
            />
          )
        )}
        {showChoiceOptions && undefinedKeys.length > 0 && (
          <p className="text-xs text-destructive" data-testid="undefined-key-warning">
            {t('build.editor.unknownVariables')} {undefinedKeys.map((k) => `{{${k}}}`).join(', ')}
          </p>
        )}

        {/* Accepted answers belong to the switch: they show while checking
            is on and keep their values while it is off. */}
        {showAnswerConfig && (
          <div className="space-y-2" data-testid="answer-configuration">
            <p className="text-sm font-medium text-foreground">{t('build.editor.answerConfiguration')}</p>
            {previewMode ? (
              <div
                data-testid="correct-answer-preview"
                className="flex flex-wrap gap-2 rounded-md border border-input bg-muted/30 px-2 py-1.5 min-h-[34px]"
              >
                {localCorrectAnswer.length === 0 ? (
                  <span className="text-xs text-muted-foreground italic">
                    {t('build.editor.noAnswers')}
                  </span>
                ) : (
                  localCorrectAnswer.map((chip, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center rounded bg-muted px-2 py-0.5 text-sm"
                    >
                      {resolveTemplate(chip, previewVars)}
                    </span>
                  ))
                )}
              </div>
            ) : (
              <VariableAwareChipInput
                ref={answerInputRef}
                chips={localCorrectAnswer}
                onChange={setLocalCorrectAnswer}
                availableKeys={availableKeys}
                placeholder={t('build.correctAnswerPlaceholder')}
                data-testid="correct-answer-input"
              />
            )}
            {undefinedKeys.length > 0 && (
              <p
                className="text-xs text-destructive"
                data-testid="undefined-key-warning"
              >
                {t('build.editor.unknownVariables')}{' '}
                {undefinedKeys.map((k) => `{{${k}}}`).join(', ')}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {t('build.editor.answerHint')}
            </p>
          </div>
        )}
      </EditorSection>

      <EditorSection
        title={t('build.editor.content')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label={t('build.editor.editorMode')}
              className="inline-flex rounded-md border border-border p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!previewMode}
                onClick={() => setPreviewMode(false)}
                data-testid="preview-edit-btn"
                className={cn(
                  'min-h-11 px-2 py-0.5 text-sm rounded cursor-pointer transition-colors',
                  !previewMode
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t('build.editor.edit')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={previewMode}
                onClick={() => setPreviewMode(true)}
                disabled={sortedTeams.length === 0}
                data-testid="preview-preview-btn"
                className={cn(
                  'min-h-11 px-2 py-0.5 text-sm rounded cursor-pointer transition-colors',
                  previewMode
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                  sortedTeams.length === 0 && 'opacity-40 cursor-not-allowed',
                )}
                title={
                  sortedTeams.length === 0
                    ? t('build.previewNeedsTeam')
                    : undefined
                }
              >
                {t('build.editor.preview')}
              </button>
            </div>
            {previewMode && sortedTeams.length > 0 && (
              <select
                value={previewTeam?.id ?? ''}
                onChange={(e) => setPreviewTeamId(e.target.value)}
                data-testid="preview-team-select"
                className="text-xs rounded border border-border bg-background px-2 py-0.5"
              >
                {sortedTeams.map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    {tm.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        }
      >
        <div data-testid="challenge-content">
          {previewMode ? (
            <div
              data-testid="content-preview"
              className="prose prose-sm dark:prose-invert max-w-none rounded-md border border-input bg-muted/30 px-3 py-2 min-h-[150px]"
              // Preview HTML has been DOMPurify-sanitized AFTER variable
              // substitution (see resolvedContentHtml memo) so values
              // containing `<script>` can't escape.
              dangerouslySetInnerHTML={{ __html: resolvedContentHtml }}
            />
          ) : (
            <LazyRichTextEditor
              key={`content-${draft.generation}`}
              content={localContent}
              onChange={setLocalContent}
              placeholder={t('build.challengeContentPlaceholder')}
              onInsertFileEmbed={() => {
                setActiveEditorField('content')
                setShowResourcePicker(true)
              }}
              insertFileEmbedRef={contentEditorRef}
              variableKeys={availableKeys}
              onCreateVariable={handleCreateContentVariable}
              insertVariableRef={contentInsertVariableRef}
            />
          )}
        </div>
      </EditorSection>

      <div className="flex min-h-16 items-center justify-between gap-3">
        <label htmlFor="challenge-points" className="font-display text-base font-bold text-foreground">
          {t(challenge.quizRef ? 'build.quiz.gamePoints' : 'build.editor.points')}
        </label>
        <Input
          type="number"
          inputMode="numeric"
          value={localPoints}
          onChange={(e) => setLocalPoints(e.target.value)}
          id="challenge-points"
          data-testid="points-input"
          className="h-11 w-28 text-right text-lg font-bold tabular-nums"
        />
      </div>

      <ChallengeAssignmentSection
        gameId={gameId}
        challengeId={challengeId}
        assignments={assignments}
        bases={bases}
        teams={teams}
        onNavigateToBase={selectBase}
        challenges={challenges}
      />

      <FoldedSection
        key={`presence-${challengeId}`}
        title={t('build.editor.location')}
        summary={t(localLocationBound ? 'build.editor.presenceOn' : 'build.editor.presenceOff')}
        configured={challenge.locationBound || !!challenge.unlocksBaseIds?.length}
      >
        <SwitchRow
          id="challenge-location-bound"
          label={t('build.editor.physicalPresence')}
          hint={t('build.editor.physicalPresenceHint')}
          checked={localLocationBound}
          onCheckedChange={setLocalLocationBound}
          data-testid="location-bound-toggle"
        />
        <section className="space-y-2" data-testid="unlocks-section">
          <h4 className="text-sm font-semibold text-foreground">{t('build.unlocks.title')}</h4>
          {!challenge.fixedBaseId || !localLocationBound ? (
            <p
              className="text-xs text-muted-foreground"
              data-testid="unlocks-hint"
            >
              {t('build.unlocks.needsPinAndLocation')}
            </p>
          ) : hiddenTargets.length === 0 ? (
            <p
              className="text-xs text-muted-foreground"
              data-testid="unlocks-hint"
            >
              {t('build.unlocks.noHiddenBases')}
            </p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                {t('build.unlocks.hint')}
              </p>
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label={t('build.unlocks.title')}
                data-testid="unlocks-bases"
              >
                {hiddenTargets.map((base) => {
                  const on = localUnlocks.includes(base.id)
                  const claimant = on ? undefined : claimedBy.get(base.id)
                  return (
                    <button
                      key={base.id}
                      type="button"
                      aria-pressed={on}
                      disabled={Boolean(claimant)}
                      title={
                        claimant
                          ? t('build.unlocks.claimedBy', { challenge: claimant })
                          : undefined
                      }
                      onClick={() =>
                        setLocalUnlocks(
                          on
                            ? localUnlocks.filter((id) => id !== base.id)
                            : [...localUnlocks, base.id],
                        )
                      }
                      data-testid={`unlocks-base-${base.id}`}
                      className={cn(
                        'min-h-11 px-3 py-1.5 text-sm font-medium rounded-md transition-colors border',
                        claimant
                          ? 'cursor-not-allowed opacity-50'
                          : 'cursor-pointer',
                        on
                          ? 'bg-primary/10 text-primary border-primary/30'
                          : 'bg-background text-muted-foreground border-border hover:text-foreground',
                      )}
                    >
                      {base.name}
                      {claimant && (
                        <span className="sr-only">
                          {' '}
                          ·{' '}
                          {t('build.unlocks.claimedBy', { challenge: claimant })}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </section>

      </FoldedSection>

      <FoldedSection
        key={`afterCompletion-${challengeId}`}
        title={t('build.editor.afterCompletion')}
        summary={challenge.completionContent ? undefined : t('build.editor.nothingYet')}
        configured={Boolean(challenge.completionContent)}
      >
        <div data-testid="completion-content">
          {previewMode ? (
            <div
              data-testid="completion-content-preview"
              className="prose prose-sm dark:prose-invert max-w-none rounded-md border border-input bg-muted/30 px-3 py-2 min-h-[150px]"
              // See resolvedCompletionHtml memo — sanitized post-resolve.
              dangerouslySetInnerHTML={{ __html: resolvedCompletionHtml }}
            />
          ) : (
            <LazyRichTextEditor
              key={`completion-${draft.generation}`}
              content={localCompletionContent}
              onChange={setLocalCompletionContent}
              placeholder={t('build.completionPlaceholder')}
              onInsertFileEmbed={() => {
                setActiveEditorField('completion')
                setShowResourcePicker(true)
              }}
              insertFileEmbedRef={completionEditorRef}
              variableKeys={availableKeys}
              onCreateVariable={handleCreateCompletionVariable}
              insertVariableRef={completionInsertVariableRef}
            />
          )}
        </div>
      </FoldedSection>
      <FoldedSection key={`notes-${challengeId}`} title={t('build.editor.notes')} summary={localOperatorNotes || t('build.editor.nothingYet')}>
        <Textarea
          rows={3}
          value={localOperatorNotes}
          onChange={(e) => setLocalOperatorNotes(e.target.value)}
          aria-label={t('build.editor.notes')}
          placeholder={t('build.operatorNotesPlaceholder')}
          data-testid="operator-notes"
          className="resize-none text-base md:text-sm"
        />
      </FoldedSection>
      <FoldedSection key={`tags-${challengeId}`} title={t('build.editor.tags')} summary={challenge.tagIds?.length || t('build.editor.noTags')}>
        <TagPicker
          gameId={gameId}
          selectedTagIds={challenge.tagIds ?? []}
          onChange={(tagIds) => {
            updateChallenge.mutate({
              challengeId: challenge.id,
              dto: {
                title: challenge.title,
                description: challenge.description,
                content: challenge.content,
                completionContent: challenge.completionContent,
                answerType: challenge.answerType,
                autoValidate: challenge.autoValidate,
                correctAnswer: challenge.correctAnswer,
                choiceOptions: challenge.choiceOptions,
                points: challenge.points,
                locationBound: challenge.locationBound,
                operatorNotes: challenge.operatorNotes,
                unlocksBaseIds: challenge.unlocksBaseIds ?? [],
                requirePresenceToSubmit: challenge.requirePresenceToSubmit,
                tagIds,
              },
            })
          }}
        />
      </FoldedSection>
      <FoldedSection
        key={`variables-${challengeId}`}
        title={t('build.rules.variables')}
        summary={challengeVars.length || t('build.editor.nothingYet')}
        configured={challengeVars.length > 0}
      >
        <TeamVariablesEditor
          gameId={gameId}
          challengeId={challengeId}
          teams={teams}
        />
      </FoldedSection>
      <DeleteRow onClick={() => setConfirmDeleteOpen(true)} data-testid="delete-challenge-btn">
        {t('build.editor.delete')}
      </DeleteRow>

      {/* Valid edits also save on their own after a pause. */}
      <EditorFooter>
        <Button
          onClick={handleSave}
          loading={draft.status.state === 'saving'}
          disabled={draft.conflict}
          data-testid="save-challenge"
          className="min-h-11"
        >
          <Save className="h-4 w-4" aria-hidden />
          {t('common.save')}
        </Button>
        <SaveStatusIndicator
          state={draft.status.state}
          error={draft.status.error}
          onRetry={() => void draft.saveNow()}
          onDiscard={() => { answerInputRef.current?.discardPending(); draft.discard() }}
          onKeepMine={draft.keepMine}
          onUseLatest={() => { answerInputRef.current?.discardPending(); draft.discard() }}
          data-testid="challenge-save-status"
        />
      </EditorFooter>
    </Editor>

      {/* Resource picker modal */}
      {showResourcePicker && (
        <ResourcePicker
          gameId={gameId}
          orgId={orgId}
          onSelect={(resource) => {
            const ref =
              activeEditorField === 'content'
                ? contentEditorRef
                : completionEditorRef
            ref.current?.(resource)
          }}
          onClose={() => setShowResourcePicker(false)}
        />
      )}

      {/* Create-variable dialog — opened from {{foo}} autocomplete */}
      <CreateVariableDialog
        open={createVarDialogOpen}
        initialKey={createVarInitialKey}
        gameId={gameId}
        challengeId={challengeId}
        scope="challenge"
        teams={teams}
        onCancel={() => setCreateVarDialogOpen(false)}
        onCreated={handleVariableCreated}
      />

      <ConfirmDeleteDialog
        open={confirmDeleteOpen}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          setConfirmDeleteOpen(false)
          deleteChallenge.mutate(challengeId, {
            onSuccess: () => selectChallenge(null),
          })
        }}
        title={t('common.confirm.deleteChallengeTitle')}
        description={deleteDescription}
      />
    </>
  )
}
