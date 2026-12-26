import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { FileText, Image, Video } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSubmissions } from '@/hooks/queries/useSubmissions'
import { useTeams } from '@/hooks/queries/useTeams'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useNow } from '@/hooks/ui/useNow'
import { useWorkspaceStore } from '@/stores/workspace'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { StatusBadge } from '@/components/status'
import { shortAge } from '@/components/status/shortAge'
import { Select } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { Submission } from '@/types'
import { filesOf, isVideoUrl } from './media'
import { isTyping, newestFirst } from './queue'

const filters = ['pending', 'all', 'approved', 'rejected'] as const
type Filter = (typeof filters)[number]

function AnswerIcons({ submission }: { submission: Submission }) {
  const files = filesOf(submission)
  return (
    <span className="inline-flex items-center gap-1" aria-hidden>
      {submission.answer && <FileText size={14} />}
      {files.some((url) => /\.(jpg|jpeg|png|webp|heic|heif)$/i.test(url)) && <Image size={14} />}
      {files.some(isVideoUrl) && <Video size={14} />}
    </span>
  )
}

interface SubmissionListProps {
  gameId: string
  onSelect?: () => void
  /** Shown instead of one line when nothing waits, where the list has the screen to itself. */
  finish?: ReactNode
  /** Arrow keys walk the list; off while something else has the detail. */
  keys?: boolean
}

export default function SubmissionList({ gameId, onSelect, finish, keys = true }: SubmissionListProps) {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const { data: submissions, isLoading, isError, refetch } = useSubmissions(gameId)
  const { data: teams = [] } = useTeams(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  const selectedSubmissionId = useWorkspaceStore((s) => s.selectedSubmissionId)
  const selectSubmission = useWorkspaceStore((s) => s.selectSubmission)

  const [filter, setFilter] = useState<Filter>('pending')
  const [teamFilter, setTeamFilter] = useState('')

  const waiting = submissions?.filter((s) => s.status === 'pending').length ?? 0
  const shown = useMemo(() => newestFirst((submissions ?? []).filter((s) =>
    (filter === 'all' || s.status === filter || (filter === 'approved' && s.status === 'correct')) && (!teamFilter || s.teamId === teamFilter),
  )), [submissions, filter, teamFilter])

  useEffect(() => {
    if (!keys) return
    function onKey(e: KeyboardEvent) {
      const step = { ArrowUp: -1, ArrowDown: 1, ArrowRight: 1 }[e.key]
      if (!step || shown.length === 0 || e.ctrlKey || e.metaKey || e.altKey || isTyping(e)) return
      e.preventDefault()
      const at = shown.findIndex((s) => s.id === selectedSubmissionId)
      // Skipping past the end starts over; the up and down keys stop there.
      const next = at < 0 ? 0 : e.key === 'ArrowRight' ? (at + 1) % shown.length : Math.min(shown.length - 1, Math.max(0, at + step))
      selectSubmission(shown[next].id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [keys, shown, selectedSubmissionId, selectSubmission])

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="space-y-2.5 border-b border-border p-3">
        <h2 className="font-display text-lg font-bold leading-6">{t('review.title')}</h2>
        <div className="flex flex-wrap gap-1.5">
          {filters.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
              data-testid={`filter-${value}`}
              className={cn(
                'min-h-11 cursor-pointer rounded-full border px-3 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring md:min-h-8 md:px-2.5',
                filter === value ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`review.filters.${value}`)}{value === 'pending' && waiting > 0 && ` ${waiting}`}
            </button>
          ))}
        </div>
        <Select value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)} data-testid="team-filter" aria-label={t('command.rescue.teamLabel')} className="h-11 md:h-9">
          <option value="">{t('review.allTeams')}</option>
          {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </Select>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {isLoading && <LoadingState label={t('common.loading')} />}
        {isError && !submissions && <ErrorState title={t('review.loadError')} onRetry={() => void refetch()} retryLabel={t('common.retry')} />}
        {submissions && shown.length === 0 && (
          filter === 'pending' && !teamFilter && finish
            ? finish
            : <p className="px-3 py-8 text-center text-sm text-muted-foreground">{t(filter === 'pending' ? 'review.emptyPending' : 'review.emptyFilter')}</p>
        )}
        <ul className="space-y-0.5">
          {shown.map((submission) => {
            const team = teams.find((item) => item.id === submission.teamId)
            const challenge = challenges.find((c) => c.id === submission.challengeId)
            const selected = selectedSubmissionId === submission.id
            return (
              <li key={submission.id}>
                <button
                  type="button"
                  aria-current={selected || undefined}
                  onClick={() => { selectSubmission(submission.id); onSelect?.() }}
                  data-testid={`submission-card-${submission.id}`}
                  className={cn(
                    'flex w-full cursor-pointer gap-2.5 rounded-md px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                    selected ? 'bg-primary/10' : 'hover:bg-muted/60',
                  )}
                >
                  <span className="mt-1 h-3 w-3 shrink-0 rounded-full bg-muted-foreground" style={{ backgroundColor: team?.color }} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{team?.name ?? t('review.unknownTeam')}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{shortAge(now - new Date(submission.submittedAt).getTime(), i18n.language)}</span>
                    </span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="min-w-0 flex-1 truncate">{challenge?.title ?? t('review.unknownChallenge')}</span>
                      <AnswerIcons submission={submission} />
                    </span>
                    {filter === 'all' && submission.status !== 'pending' && (
                      <StatusBadge size="sm" className="mt-1" tone={submission.status === 'rejected' ? 'destructive' : 'success'} label={t(submission.status === 'rejected' ? 'review.filters.rejected' : 'review.filters.approved')} />
                    )}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
