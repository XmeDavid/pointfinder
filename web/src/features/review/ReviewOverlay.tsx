import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSubmissions } from '@/hooks/queries/useSubmissions'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useBases } from '@/hooks/queries/useBases'
import { useGame } from '@/hooks/queries/useGames'
import { useGameStream } from '@/hooks/subscriptions/useGameStream'
import { useIsMobile } from '@/hooks/ui/useMediaQuery'
import { useWorkspaceStore } from '@/stores/workspace'
import { EmptyState } from '@/components/feedback/EmptyState'
import { OverlayPanel } from '@/components/layout/OverlayPanel'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { QuizReceipts } from '../quizzes/QuizReceipts'
import SubmissionList from './SubmissionList'
import SubmissionDetail from './SubmissionDetail'
import { waitingAnswers } from './queue'

interface ReviewOverlayProps {
  gameId: string
}

function QuizDetail({ gameId, baseId, teamId }: { gameId: string; baseId: string; teamId?: string }) {
  const connectionError = useGameStream(gameId)
  return <div className="overflow-y-auto p-4"><QuizReceipts gameId={gameId} baseId={baseId} teamId={teamId} disconnected={!!connectionError} /></div>
}

/** Nothing left to decide: say so once, and say what comes next. */
function Finish({ gameId, none }: { gameId: string; none: boolean }) {
  const { t } = useTranslation()
  const { data: game } = useGame(gameId)
  const setMode = useWorkspaceStore((s) => s.setMode)
  const ended = game?.status === 'ended'
  return (
    <EmptyState
      data-testid="review-finish"
      scene={none ? undefined : 'all-reviewed'}
      title={t(none ? 'review.finish.noneTitle' : 'review.finish.title')}
      description={t(ended ? 'review.finish.hintEnded' : none ? 'review.finish.noneHint' : 'review.finish.hint')}
      action={
        <Button type="button" className="mt-1 h-11 md:h-10" onClick={() => setMode(ended ? 'results' : 'command')}>
          {t(ended ? 'review.finish.results' : 'review.finish.back')}
        </Button>
      }
    />
  )
}

export default function ReviewOverlay({ gameId }: ReviewOverlayProps) {
  const { t } = useTranslation()
  const { data: submissions } = useSubmissions(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  const { data: bases = [] } = useBases(gameId)
  const [quizBase, setQuizBase] = useState('')
  const hosts = bases.filter(base => challenges.some(challenge => challenge.id === base.fixedChallengeId && challenge.quizRef))
  const selectedSubmissionId = useWorkspaceStore((s) => s.selectedSubmissionId)
  const selectSubmission = useWorkspaceStore((s) => s.selectSubmission)
  const isMobile = useIsMobile()
  const waiting = useMemo(() => waitingAnswers(submissions ?? []), [submissions])

  // Open the first waiting answer once, when the answers arrive. Only once, so
  // that finishing the queue or going back to the list stays that way.
  const didAutoSelect = useRef(false)
  useEffect(() => {
    if (!didAutoSelect.current && !selectedSubmissionId && waiting.length > 0) {
      didAutoSelect.current = true
      selectSubmission(waiting[0].id)
    }
  }, [selectedSubmissionId, waiting, selectSubmission])

  const current = submissions?.find((s) => s.id === selectedSubmissionId)
  const selectedQuiz = hosts.find(base => base.id === (quizBase || current?.baseId) && (quizBase || current?.challengeId === base.fixedChallengeId))
  const position = waiting.findIndex((s) => s.id === selectedSubmissionId)

  // A phone shows the list or one answer, never both.
  const detailOpen = !!selectedSubmissionId || !!selectedQuiz
  const showList = !isMobile || !detailOpen
  const showDetail = !isMobile || detailOpen
  const finished = !!submissions && waiting.length === 0
  const finish = finished && <Finish gameId={gameId} none={submissions.length === 0} />

  return (
    <OverlayPanel
      padding="none"
      className="covers-map absolute bottom-14 left-0 right-0 top-[var(--workspace-top)] z-20 flex overflow-hidden rounded-none md:bottom-3 md:left-3 md:right-3 md:rounded-lg"
      data-testid="review-overlay"
    >
      <div className={cn('min-h-0 w-full flex-col md:w-60 md:shrink-0 md:border-r md:border-border xl:w-72', showList ? 'flex' : 'hidden')}>
        {hosts.length > 0 && (
          <label className="border-b border-border p-3 text-sm font-medium">
            <span className="mb-1 block">{t('monitor.quiz.title')}</span>
            <Select className="h-11 md:h-9" value={quizBase} onChange={event => { setQuizBase(event.target.value); selectSubmission(null) }}>
              <option value="">{t('command.rescue.selectBase')}</option>
              {hosts.map(base => <option key={base.id} value={base.id}>{base.name}</option>)}
            </Select>
          </label>
        )}
        <div className="min-h-0 flex-1">
          <SubmissionList gameId={gameId} onSelect={() => setQuizBase('')} finish={isMobile && finish} keys={!selectedQuiz} />
        </div>
        {!selectedQuiz && (
          <p className="hidden shrink-0 flex-wrap gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-xs text-muted-foreground md:flex">
            {([['A', 'approve'], ['R', 'reject'], ['↑↓', 'navigate'], ['→', 'skip']] as const).map(([key, name]) => (
              <span key={name}><kbd className="rounded bg-muted px-1.5 font-sans">{key}</kbd> <span>{t(`review.kbd.${name}`)}</span></span>
            ))}
          </p>
        )}
      </div>

      <div className={cn('min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden', showDetail ? 'flex' : 'hidden')}>
        {isMobile && detailOpen && (
          <div className="flex shrink-0 items-center justify-between border-b border-border pr-4 text-sm">
            <button type="button" onClick={() => { setQuizBase(''); selectSubmission(null) }} className="flex min-h-11 cursor-pointer items-center gap-1.5 px-3 font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <ArrowLeft size={16} aria-hidden />
              {t('review.backToSubmissions')}
            </button>
            {position >= 0 && <span className="tabular-nums text-muted-foreground">{t('review.position', { current: position + 1, total: waiting.length })}</span>}
          </div>
        )}
        {selectedQuiz ? (
          <QuizDetail key={selectedQuiz.id} gameId={gameId} baseId={selectedQuiz.id} teamId={quizBase ? undefined : current?.teamId} />
        ) : selectedSubmissionId ? (
          <SubmissionDetail submissionId={selectedSubmissionId} gameId={gameId} />
        ) : finish || (submissions && (
          <EmptyState title={t('review.selectOnePrompt')} description={t('review.keyboardHintDesktop')} />
        ))}
      </div>
    </OverlayPanel>
  )
}
