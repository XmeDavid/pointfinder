import { useEffect, useCallback, useMemo, useRef, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSubmissions } from '@/hooks/queries/useSubmissions'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useReviewSubmission } from '@/hooks/mutations/useSubmissionMutations'
import { useWorkspaceStore } from '@/stores/workspace'
import { useIsMobile } from '@/hooks/ui/useMediaQuery'
import SubmissionList from './SubmissionList'
import SubmissionDetail from './SubmissionDetail'
import { OverlayPanel } from '@/components/layout/OverlayPanel'
import { useBases } from '@/hooks/queries/useBases'
import { useGameStream } from '@/hooks/subscriptions/useGameStream'
import { QuizReceipts } from '../quizzes/QuizReceipts'

interface ReviewOverlayProps {
  gameId: string
}

function QuizDetail({ gameId, baseId, teamId }: { gameId: string; baseId: string; teamId?: string }) {
  const connectionError = useGameStream(gameId)
  return <div className="overflow-y-auto p-4"><QuizReceipts gameId={gameId} baseId={baseId} teamId={teamId} disconnected={!!connectionError} /></div>
}

export default function ReviewOverlay({ gameId }: ReviewOverlayProps) {
  const { t } = useTranslation()
  const { data: submissions = [] } = useSubmissions(gameId)
  const { data: challenges = [] } = useChallenges(gameId)
  const { data: bases = [] } = useBases(gameId)
  const [quizBase, setQuizBase] = useState('')
  const hosts = bases.filter(base => challenges.some(challenge => challenge.id === base.fixedChallengeId && challenge.quizRef))
  const reviewMutation = useReviewSubmission(gameId)
  const selectedSubmissionId = useWorkspaceStore((s) => s.selectedSubmissionId)
  const selectSubmission = useWorkspaceStore((s) => s.selectSubmission)
  const isMobile = useIsMobile()

  // All submissions sorted newest-first (same order as SubmissionList default)
  const sortedSubmissions = useMemo(() => {
    return [...submissions].sort(
      (a, b) =>
        new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime(),
    )
  }, [submissions])

  // Pending subset for auto-select and advance-after-review
  const pendingSubmissions = useMemo(() => {
    return sortedSubmissions.filter((s) => s.status === 'pending')
  }, [sortedSubmissions])

  // Auto-select first pending submission once when data arrives.
  // Uses a ref so that review-driven deselection (advance to null) does not
  // re-trigger auto-select.
  const didAutoSelect = useRef(false)
  useEffect(() => {
    if (!didAutoSelect.current && !selectedSubmissionId && pendingSubmissions.length > 0) {
      didAutoSelect.current = true
      selectSubmission(pendingSubmissions[0].id)
    }
  }, [selectedSubmissionId, pendingSubmissions, selectSubmission])

  const currentSubmission = selectedSubmissionId
    ? submissions.find((s) => s.id === selectedSubmissionId)
    : undefined
  const selectedQuiz = hosts.find(base => base.id === (quizBase || currentSubmission?.baseId) && (quizBase || currentSubmission?.challengeId === base.fixedChallengeId))

  const handleApprove = useCallback(() => {
    if (!currentSubmission || currentSubmission.status !== 'pending') return
    const challenge = challenges.find(
      (c) => c.id === currentSubmission.challengeId,
    )
    const defaultPoints = currentSubmission.points ?? challenge?.points ?? 0
    reviewMutation.mutate(
      {
        submissionId: currentSubmission.id,
        status: 'approved',
        points: defaultPoints,
      },
      {
        onSuccess: () => {
          // Advance to next pending
          const remaining = pendingSubmissions.filter(
            (s) => s.id !== currentSubmission.id,
          )
          selectSubmission(remaining[0]?.id ?? null)
        },
      },
    )
  }, [currentSubmission, challenges, reviewMutation, pendingSubmissions, selectSubmission])

  const handleReject = useCallback(() => {
    if (!currentSubmission || currentSubmission.status !== 'pending') return
    reviewMutation.mutate(
      {
        submissionId: currentSubmission.id,
        status: 'rejected',
      },
      {
        onSuccess: () => {
          const remaining = pendingSubmissions.filter(
            (s) => s.id !== currentSubmission.id,
          )
          selectSubmission(remaining[0]?.id ?? null)
        },
      },
    )
  }, [currentSubmission, reviewMutation, pendingSubmissions, selectSubmission])

  const handleNavigate = useCallback(
    (direction: 'up' | 'down') => {
      if (sortedSubmissions.length === 0) return
      const currentIndex = sortedSubmissions.findIndex(
        (s) => s.id === selectedSubmissionId,
      )
      let nextIndex: number
      if (currentIndex === -1) {
        nextIndex = 0
      } else if (direction === 'up') {
        nextIndex = Math.max(0, currentIndex - 1)
      } else {
        nextIndex = Math.min(
          sortedSubmissions.length - 1,
          currentIndex + 1,
        )
      }
      selectSubmission(sortedSubmissions[nextIndex].id)
    },
    [sortedSubmissions, selectedSubmissionId, selectSubmission],
  )

  const handleSkip = useCallback(() => {
    if (sortedSubmissions.length === 0) return
    const currentIndex = sortedSubmissions.findIndex(
      (s) => s.id === selectedSubmissionId,
    )
    const nextIndex =
      currentIndex >= 0 && currentIndex < sortedSubmissions.length - 1
        ? currentIndex + 1
        : 0
    selectSubmission(sortedSubmissions[nextIndex].id)
  }, [sortedSubmissions, selectedSubmissionId, selectSubmission])

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (selectedQuiz || e.target instanceof HTMLSelectElement) return
      // Don't fire when user is typing in an input or textarea
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return
      }

      switch (e.key) {
        case 'a':
        case 'A':
          e.preventDefault()
          handleApprove()
          break
        case 'r':
        case 'R':
          e.preventDefault()
          handleReject()
          break
        case 'ArrowUp':
          e.preventDefault()
          handleNavigate('up')
          break
        case 'ArrowDown':
          e.preventDefault()
          handleNavigate('down')
          break
        case 'ArrowRight':
          e.preventDefault()
          handleSkip()
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleApprove, handleReject, handleNavigate, handleSkip, selectedQuiz])

  // On mobile: show list or detail (not both). Back button returns to list.
  const mobileShowDetail = isMobile && (!!selectedSubmissionId || !!selectedQuiz)

  const handleMobileBack = useCallback(() => {
    setQuizBase('')
    selectSubmission(null)
  }, [selectSubmission])

  return (
    <OverlayPanel
      padding="none"
      className="absolute bottom-14 left-0 right-0 top-12 z-20 flex flex-col overflow-hidden rounded-none md:bottom-3 md:left-3 md:right-3 md:top-14 md:rounded-lg"
      data-testid="review-overlay"
    >
      {/* Mobile: back button when viewing detail */}
      {mobileShowDetail && (
        <button
          onClick={handleMobileBack}
          className="md:hidden flex items-center gap-1.5 px-3 py-2 border-b border-border text-sm text-muted-foreground hover:text-foreground transition-colors shrink-0"
        >
          <ArrowLeft size={16} />
          {t('review.backToSubmissions')}
        </button>
      )}

      {/* Main content row */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        {/* Left: submission list — hidden on mobile when detail is shown */}
        <div className={mobileShowDetail ? 'hidden' : 'flex flex-col flex-1 md:flex-none min-h-0'}>
          {hosts.length > 0 && <label className="border-b border-border p-2 text-sm">{t('monitor.quiz.title')}<select className="block w-full" value={quizBase} onChange={event => { setQuizBase(event.target.value); selectSubmission(null) }}>
            <option value="">{t('command.rescue.selectBase')}</option>{hosts.map(base => <option key={base.id} value={base.id}>{base.name}</option>)}
          </select></label>}
          <SubmissionList gameId={gameId} onSelect={() => setQuizBase('')} />
        </div>

        {/* Right: detail or empty state — hidden on mobile when list is shown */}
        <div className={!mobileShowDetail && isMobile ? 'hidden' : 'flex-1 flex flex-col min-w-0 min-h-0'}>
          {selectedQuiz ? <QuizDetail key={selectedQuiz.id} gameId={gameId} baseId={selectedQuiz.id} teamId={quizBase ? undefined : currentSubmission?.teamId} /> : selectedSubmissionId ? (
            <SubmissionDetail submissionId={selectedSubmissionId} gameId={gameId} />
          ) : (
            <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm text-center px-6">
              {t('review.selectOnePrompt')}{' '}
              <span className="hidden md:inline">{t('review.keyboardHintDesktop')}</span>
            </div>
          )}
        </div>
      </div>

      {/* Footer -- keyboard shortcut hints (hidden on mobile) */}
      {!selectedQuiz && <div className="hidden md:flex shrink-0 px-4 py-2 border-t border-border bg-card/80 text-muted-foreground text-xs gap-6 justify-center">
        <span>
          <kbd className="px-1.5 py-0.5 bg-muted rounded text-muted-foreground text-[10px] font-mono">
            A
          </kbd>{' '}
          {t('review.kbd.approve')}
        </span>
        <span>
          <kbd className="px-1.5 py-0.5 bg-muted rounded text-muted-foreground text-[10px] font-mono">
            R
          </kbd>{' '}
          {t('review.kbd.reject')}
        </span>
        <span>
          <kbd className="px-1.5 py-0.5 bg-muted rounded text-muted-foreground text-[10px] font-mono">
            &uarr;&darr;
          </kbd>{' '}
          {t('review.kbd.navigate')}
        </span>
        <span>
          <kbd className="px-1.5 py-0.5 bg-muted rounded text-muted-foreground text-[10px] font-mono">
            &rarr;
          </kbd>{' '}
          {t('review.kbd.skip')}
        </span>
      </div>}
    </OverlayPanel>
  )
}
