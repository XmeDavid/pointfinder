import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/layout/PageHeader'
import { cn } from '@/lib/utils/cn'
import { PlayingGames } from './PlayingGames'

/** Every game this person plays or has played. */
export function PlayView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'experience' })
  const [past, setPast] = useState(false)
  return (
    <>
      <PageHeader title={t('playTitle')} intro={t('playIntro')} />
      <div className="mb-5 inline-flex rounded-lg bg-muted p-1">
        {[false, true].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={past === value}
            onClick={() => setPast(value)}
            className={cn('min-h-11 cursor-pointer rounded-md px-5 text-sm font-medium text-muted-foreground', past === value && 'bg-card font-semibold text-foreground shadow-sm')}
          >
            {t(value ? 'ended' : 'current')}
          </button>
        ))}
      </div>
      <PlayingGames key={String(past)} past={past} />
    </>
  )
}
