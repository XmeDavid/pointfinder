import { useState, useEffect, useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { getApiErrorMessage } from '@/lib/api/errors'
import { cn } from '@/lib/utils'
import { useTeams } from '@/hooks/queries/useTeams'
import { useBases } from '@/hooks/queries/useBases'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useAssignments } from '@/hooks/queries/useAssignments'
import {
  useManualCheckIn,
  useMarkCompleted,
  useUnlockOverride,
} from '@/hooks/mutations/useRescueMutations'

interface RescueDialogProps {
  gameId: string
  baseId: string
  baseHidden: boolean
  onClose: () => void
}

export function RescueDialog({
  gameId,
  baseId,
  baseHidden,
  onClose,
}: RescueDialogProps) {
  const { t } = useTranslation()
  const { data: teams = [] } = useTeams(gameId)
  const { data: bases = [] } = useBases(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  const { data: assignments = [] } = useAssignments(gameId)

  const manualCheckIn = useManualCheckIn(gameId)
  const markCompleted = useMarkCompleted(gameId)
  const unlockOverride = useUnlockOverride(gameId)

  const [selectedTeamId, setSelectedTeamId] = useState('')
  const [action, setAction] = useState<'checkin' | 'completed' | 'unlock'>(
    'checkin',
  )
  const [selectedChallengeId, setSelectedChallengeId] = useState('')
  const [reason, setReason] = useState('')
  const [pointsOverride, setPointsOverride] = useState<number | null>(null)

  const base = bases.find((b) => b.id === baseId)

  // Challenges assigned at this base
  const baseChallenges = useMemo(() => {
    const challengeIds = new Set(
      assignments.filter((a) => a.baseId === baseId).map((a) => a.challengeId),
    )
    return challenges.filter((c) => challengeIds.has(c.id))
  }, [assignments, challenges, baseId])

  // Pre-fill points when challenge selection changes
  useEffect(() => {
    if (selectedChallengeId) {
      const ch = challenges.find((c) => c.id === selectedChallengeId)
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPointsOverride(ch?.points ?? null)
    } else {
      setPointsOverride(null)
    }
  }, [selectedChallengeId, challenges])

  const isPending =
    manualCheckIn.isPending ||
    markCompleted.isPending ||
    unlockOverride.isPending

  function handleConfirm() {
    if (!selectedTeamId) return
    switch (action) {
      case 'checkin':
        manualCheckIn.mutate(
          {
            teamId: selectedTeamId,
            baseId,
            body: reason ? { reason } : undefined,
          },
          { onSuccess: onClose },
        )
        break
      case 'completed':
        if (!selectedChallengeId) return
        markCompleted.mutate(
          {
            teamId: selectedTeamId,
            baseId,
            request: {
              challengeId: selectedChallengeId,
              reason: reason || undefined,
              pointsOverride: pointsOverride ?? undefined,
            },
          },
          { onSuccess: onClose },
        )
        break
      case 'unlock':
        unlockOverride.mutate(
          {
            teamId: selectedTeamId,
            baseId,
            body: reason ? { reason } : undefined,
          },
          { onSuccess: onClose },
        )
        break
    }
  }

  const confirmDisabled =
    isPending ||
    !selectedTeamId ||
    (action === 'completed' && !selectedChallengeId)

  const error = manualCheckIn.error ?? markCompleted.error ?? unlockOverride.error

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-8 font-display text-xl font-bold [overflow-wrap:anywhere]">
            {t('command.rescue.title')} · {base?.name ?? t('command.rescue.fallbackBase')}
          </DialogTitle>
          <DialogDescription>{t('command.rescue.hint')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Field label={t('command.rescue.teamLabel')}>
            <Select data-testid="rescue-team-select" className="h-11" value={selectedTeamId} onChange={(e) => setSelectedTeamId(e.target.value)}>
              <option value="">{t('command.rescue.selectTeam')}</option>
              {teams.map((tm) => <option key={tm.id} value={tm.id}>{tm.name}</option>)}
            </Select>
          </Field>

          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-sm font-medium">{t('command.rescue.actionLabel')}</legend>
            <ActionCard
              selected={action === 'checkin'}
              onClick={() => setAction('checkin')}
              title={t('command.rescue.action.manualCheckIn')}
              description={t('command.rescue.action.manualCheckInDesc')}
            />
            {!challenges.some(host => host.id === base?.fixedChallengeId && host.quizRef) && <ActionCard
              selected={action === 'completed'}
              onClick={() => setAction('completed')}
              title={t('command.rescue.action.markCompleted')}
              description={t('command.rescue.action.markCompletedDesc')}
            />}
            {baseHidden && (
              <ActionCard
                selected={action === 'unlock'}
                onClick={() => setAction('unlock')}
                title={t('command.rescue.action.unlockOverride')}
                description={t('command.rescue.action.unlockOverrideDesc')}
              />
            )}
          </fieldset>

          {action === 'completed' && (
            <>
              <Field label={t('command.rescue.challengeLabel')}>
                <Select data-testid="rescue-challenge-select" className="h-11" value={selectedChallengeId} onChange={(e) => setSelectedChallengeId(e.target.value)}>
                  <option value="">{t('command.rescue.selectChallenge')}</option>
                  {baseChallenges.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.points} {t('common.pts')})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('command.rescue.pointsOverrideLabel')}>
                <Input
                  data-testid="rescue-points-override"
                  type="number"
                  className="h-11"
                  value={pointsOverride ?? ''}
                  onChange={(e) => setPointsOverride(e.target.value === '' ? null : Number(e.target.value))}
                  placeholder={t('command.rescue.pointsOverridePlaceholder')}
                />
              </Field>
            </>
          )}

          <Field label={t('command.rescue.reasonLabel')}>
            <Input
              data-testid="rescue-reason"
              type="text"
              className="h-11"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={500}
              placeholder={t('command.rescue.reasonPlaceholder')}
            />
          </Field>
          {error && <p role="alert" className="text-sm text-destructive">{getApiErrorMessage(error, t('common.serverError'))}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" className="h-11 md:h-10" onClick={onClose}>{t('command.rescue.cancel')}</Button>
          <Button data-testid="rescue-confirm" className="h-11 md:h-10" disabled={confirmDisabled} loading={isPending} onClick={handleConfirm}>
            {isPending ? t('command.rescue.sending') : t('command.rescue.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-sm font-medium"><span className="mb-1.5 block">{label}</span>{children}</label>
}

function ActionCard({ selected, onClick, title, description }: { selected: boolean; onClick: () => void; title: string; description: string }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        'min-h-11 w-full cursor-pointer rounded-md border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
        selected ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/60',
      )}
    >
      <span className="block text-sm font-medium">{title}</span>
      <span className="block text-xs text-muted-foreground">{description}</span>
    </button>
  )
}
