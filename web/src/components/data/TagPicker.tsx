import { useState } from 'react'
import { Plus, Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTags } from '@/hooks/queries/useTags'
import { useCreateTag } from '@/hooks/mutations/useTagMutations'
import { COLOR_PALETTE, pickNextDefaultColor } from '@/lib/colorPalette'
import { getReadableTextColor } from '@/lib/colorContrast'
import type { Tag } from '@/types'

interface TagPickerProps {
  gameId: string
  selectedTagIds: string[]
  onChange: (tagIds: string[]) => void
}

export function TagPicker({ gameId, selectedTagIds, onChange }: TagPickerProps) {
  const { t } = useTranslation()
  const { data: tags = [] } = useTags(gameId)
  const createTag = useCreateTag(gameId)

  const [showCreate, setShowCreate] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const [newColor, setNewColor] = useState(() =>
    pickNextDefaultColor(tags.map((t) => t.color)),
  )

  const selectedSet = new Set(selectedTagIds)

  const toggleTag = (tagId: string) => {
    if (selectedSet.has(tagId)) {
      onChange(selectedTagIds.filter((id) => id !== tagId))
    } else {
      onChange([...selectedTagIds, tagId])
    }
  }

  const handleCreate = () => {
    const label = newLabel.trim()
    if (!label) return
    createTag.mutate(
      { label, color: newColor },
      {
        onSuccess: (created: Tag) => {
          setNewLabel('')
          setShowCreate(false)
          setNewColor(pickNextDefaultColor([...tags.map((t) => t.color), created.color]))
          // Auto-select the newly created tag
          onChange([...selectedTagIds, created.id])
        },
      },
    )
  }

  return (
    <div className="space-y-2" data-testid="tag-picker">
      {/* Existing tags as toggleable pills */}
      <div className="flex flex-wrap gap-1.5">
        {tags.map((tag) => {
          const selected = selectedSet.has(tag.id)
          // Same chip as the drawer's QuickFilters: a selected pill is the
          // tag colour with WCAG-derived black/white text; an unselected one
          // keeps theme text and shows the colour as a dot, because the
          // palette is only guaranteed readable as a background, never as
          // 12px text (yellow on the light theme sits near 2:1).
          return (
            <button
              key={tag.id}
              type="button"
              aria-pressed={selected}
              onClick={() => toggleTag(tag.id)}
              data-testid={`tag-toggle-${tag.id}`}
              className={`inline-flex min-h-11 md:min-h-8 items-center gap-1.5 px-3 rounded-full text-xs font-medium transition-colors cursor-pointer border ${selected ? '' : 'text-foreground hover:bg-muted'}`}
              style={
                selected
                  ? { backgroundColor: tag.color, color: getReadableTextColor(tag.color), borderColor: tag.color }
                  : { backgroundColor: 'transparent', borderColor: `${tag.color}55` }
              }
            >
              {selected && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
              {!selected && <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden="true" />}
              {tag.label}
            </button>
          )
        })}
      </div>

      {/* Create new tag */}
      {showCreate ? (
        <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder={t('build.tagPlaceholder')}
              maxLength={40}
              autoFocus
              data-testid="tag-create-input"
              aria-label={t('build.tagPlaceholder')}
              className="h-11 min-w-0 flex-1 basis-40 px-3 text-sm rounded-md bg-background border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleCreate()
                }
                if (e.key === 'Escape') {
                  setShowCreate(false)
                  setNewLabel('')
                }
              }}
            />
            <button
              type="button"
              onClick={handleCreate}
              disabled={!newLabel.trim() || createTag.isPending}
              data-testid="tag-create-confirm"
              className="min-h-11 px-3 text-sm font-medium rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {createTag.isPending ? t('common.saving') : t('build.tagCreate')}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowCreate(false)
                setNewLabel('')
              }}
              className="min-h-11 px-3 text-sm font-medium rounded-md text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              {t('common.cancel')}
            </button>
          </div>
          {/* Color swatches */}
          <div className="flex flex-wrap gap-1.5">
            {COLOR_PALETTE.map((swatch) => (
              <button
                key={swatch.value}
                type="button"
                onClick={() => setNewColor(swatch.value)}
                aria-label={t(swatch.nameKey)}
                aria-pressed={newColor.toLowerCase() === swatch.value.toLowerCase()}
                className={`h-9 w-9 md:h-7 md:w-7 rounded-full border-2 transition-all cursor-pointer ${
                  newColor.toLowerCase() === swatch.value.toLowerCase()
                    ? 'border-foreground ring-1 ring-foreground ring-offset-1 scale-110'
                    : 'border-transparent hover:border-foreground/50'
                }`}
                style={{ backgroundColor: swatch.value }}
              />
            ))}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setNewColor(pickNextDefaultColor(tags.map((t) => t.color)))
            setShowCreate(true)
          }}
          data-testid="tag-create-btn"
          className="inline-flex min-h-11 md:min-h-8 items-center gap-1.5 px-3 rounded-full text-xs font-medium text-muted-foreground border border-dashed border-border hover:border-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          <Plus className="h-3 w-3" />
          {t('build.tagNew')}
        </button>
      )}
    </div>
  )
}
