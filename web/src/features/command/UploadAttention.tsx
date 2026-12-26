import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, RefreshCw } from 'lucide-react'
import { useUploadAttention } from '@/hooks/queries/useMonitoring'
import { cn } from '@/lib/utils/cn'

/**
 * OW-18: uploads that need an organizer. Stalled transfers and finished
 * uploads whose answer never arrived both wait on the player's phone, which
 * carries on by itself once the app is open with a connection, so the useful
 * action is to contact that team. Hidden while there is nothing to show.
 */
export function UploadAttention({ gameId }: { gameId: string }) {
  const { t } = useTranslation()
  // Ages are measured at the last fetch, which refreshes every minute.
  const { data: items = [], dataUpdatedAt } = useUploadAttention(gameId)
  const [open, setOpen] = useState(false)
  if (items.length === 0) return null
  const minutesSince = (iso: string) => Math.max(1, Math.round((dataUpdatedAt - new Date(iso).getTime()) / 60_000))

  return (
    <div data-testid="upload-attention">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 py-1.5 text-left text-sm font-semibold outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted"
      >
        <span className="grid h-6 w-6 shrink-0 place-items-center text-warning"><RefreshCw size={16} aria-hidden /></span>
        <span className="min-w-0 flex-1">{t('command.uploads.summary', { count: items.length })}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div className="space-y-2 pb-2 pl-13 pr-4 text-sm">
          <ul className="space-y-2">
            {items.map((item) => {
              const file = item.fileName || t('command.uploads.unnamed')
              return (
                <li key={item.sessionId} data-testid={`upload-attention-${item.sessionId}`}>
                  <p className="font-medium break-words">{`${item.teamName} · ${item.playerName}`}</p>
                  <p className="text-muted-foreground break-words">
                    {item.kind === 'stalled'
                      ? t('command.uploads.stalled', {
                          file,
                          percent: item.totalBytes > 0 ? Math.floor((item.receivedBytes / item.totalBytes) * 100) : 0,
                          minutes: minutesSince(item.since),
                        })
                      : t('command.uploads.unlinked', { file, minutes: minutesSince(item.since) })}
                  </p>
                </li>
              )
            })}
          </ul>
          <p className="text-xs text-muted-foreground">{t('command.uploads.hint')}</p>
        </div>
      )}
    </div>
  )
}
