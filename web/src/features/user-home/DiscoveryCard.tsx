import { Building2, Compass, MapPin, TreePine, Waves, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ExploreGameResponse, PublicationCategory } from '@pointfinder/api'
import { ContentLanguageTag } from '@/components/data/ContentLanguageTag'
import { cn } from '@/lib/utils'

const categoryIcon: Record<PublicationCategory, LucideIcon> = { coast: Waves, forest: TreePine, city: Building2, other: Compass }

export function DiscoveryCard({ game, selected, onSelect }: {
  game: ExploreGameResponse
  selected?: boolean
  onSelect: (game: ExploreGameResponse) => void
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'experience' })
  const Icon = categoryIcon[game.category] ?? Compass
  return (
    <button
      type="button"
      data-testid="discovery-card"
      className={cn('flex w-full min-w-0 cursor-pointer flex-col rounded-lg border bg-card p-4 text-left transition-colors hover:border-primary', selected ? 'border-primary' : 'border-border')}
      onClick={() => onSelect(game)}
      aria-pressed={selected}
    >
      <span className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--pf-color-surface-map)] text-brand"><Icon size={20} aria-hidden /></span>
        <span className="min-w-0 text-sm text-muted-foreground">
          <span className="flex items-center gap-1"><MapPin size={14} className="shrink-0" aria-hidden /><span className="truncate">{game.place}</span></span>
          {game.distanceKm !== null && <span>{t('distance', { distance: game.distanceKm.toLocaleString(i18n.language, { maximumFractionDigits: 1 }) })}</span>}
        </span>
      </span>
      <span className="mt-3 break-words font-display text-lg font-bold leading-tight text-balance">{game.title}</span>
      <span className="mt-1.5 line-clamp-3 break-words text-sm text-muted-foreground">{game.summary}</span>
      <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">{t(game.gameStatus === 'setup' ? 'upcoming' : game.admission === 'open' ? 'openToJoin' : 'codeRequired')}</span>
        <span>{t(`category.${game.category}`)}</span>
        <ContentLanguageTag code={game.contentLanguage} />
      </span>
    </button>
  )
}
