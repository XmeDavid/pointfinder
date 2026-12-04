import { useTranslation } from 'react-i18next'
import type { QuizPlayerView, QuizReceipt } from '@pointfinder/api'
import { Alert } from '@/components'

export function QuizResult({ state, outcome, duplicate = outcome === 'duplicate', pending, closed }: {
  state: QuizPlayerView['team']['state']; outcome?: QuizReceipt['outcome']; duplicate?: boolean; pending?: boolean; closed?: boolean
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp.quiz' })
  const result = state === 'rescued' ? 'rescued' : state === 'passed' ? 'passed' : state === 'exhausted' ? 'failed' : outcome
  return <>
    {duplicate && <Alert variant="info" role="presentation">{t('duplicateKept')}</Alert>}
    {!outcome && !pending && (state === 'passed' || state === 'exhausted') && <p>{t('slotStale')}</p>}
    {result && result !== 'duplicate' && <p className="text-lg font-semibold">{t(result)}</p>}
    {state === 'exhausted' && <p>{t('exhausted')}</p>}
    {closed && <p>{t('closed')}</p>}
  </>
}
