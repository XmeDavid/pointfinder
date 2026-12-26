import { useTranslation } from 'react-i18next'
import type { QuizPlayerView, QuizReceipt } from '@pointfinder/api'
import { Scene } from '@/components'
import { Notice } from './Notice'

export function QuizResult({ state, outcome, duplicate = outcome === 'duplicate', pending, closed }: {
  state: QuizPlayerView['team']['state']; outcome?: QuizReceipt['outcome']; duplicate?: boolean; pending?: boolean; closed?: boolean
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp.quiz' })
  const result = state === 'rescued' ? 'rescued' : state === 'passed' ? 'passed' : state === 'exhausted' ? 'failed' : outcome
  return <>
    {duplicate && <Notice role="presentation">{t('duplicateKept')}</Notice>}
    {!outcome && !pending && (state === 'passed' || state === 'exhausted') && <p>{t('slotStale')}</p>}
    {result && result !== 'duplicate' && <div className="flex items-center gap-4">
      <Scene name={result === 'failed' ? 'try-again' : 'approved'} size={128} eager className="h-28 w-28 shrink-0" />
      <div className="min-w-0">
        <p className="text-balance font-display text-2xl font-bold leading-tight">{t(result)}</p>
        {state === 'exhausted' && <p className="mt-1 text-base text-muted-foreground">{t('exhausted')}</p>}
      </div>
    </div>}
    {closed && <p>{t('closed')}</p>}
  </>
}
