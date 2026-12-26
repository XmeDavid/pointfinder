import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowLeft, CircleHelp, FileText, Menu, Route, Settings, X } from 'lucide-react'
import { Button } from '@/components'
import { usePlayerTourStep, usePlayerTour } from './PlayerTour'

const row = 'flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-base font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-5 [&>svg]:shrink-0 [&>svg]:text-muted-foreground'

/** The few things that are not the map. The tour opens it by itself for the stops that live inside. */
export function PlayerMenu({ tour = true }: { tour?: boolean }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const [opened, setOpened] = useState(false)
  const step = usePlayerTourStep()
  const start = usePlayerTour((s) => s.start)
  const open = opened || step === 'documents' || step === 'settings' || step === 'back'
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!opened) return
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpened(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpened(false); trigger.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [opened])

  return (
    <div ref={root} className="relative" onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpened(false) }}>
      <Button ref={trigger} variant="outline" size="lg" className="gap-2 bg-card px-3" aria-expanded={open} aria-controls="player-menu" onClick={() => setOpened(!open)} data-testid="player-menu-btn">
        {open ? <X size={18} aria-hidden /> : <Menu size={18} aria-hidden />} {t('map.menu')}
      </Button>
      {open && (
        <nav id="player-menu" aria-label={t('map.menu')} className="absolute right-0 top-full z-20 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover p-1.5 shadow-modal">
          <Link to="/list" className={row}><Route aria-hidden />{t('logbook.title')}</Link>
          <Link to="/documents" className={row} data-testid="player-documents-btn"><FileText aria-hidden />{t('map.documents')}</Link>
          <Link to="/settings" className={row} data-testid="player-settings-btn"><Settings aria-hidden />{t('map.settings')}</Link>
          {tour && <button type="button" className={row} data-testid="player-tour-btn" onClick={() => { setOpened(false); start() }}><CircleHelp aria-hidden />{t('map.tour')}</button>}
          <Link to="/dashboard?view=play" className={row} data-testid="player-back-btn"><ArrowLeft aria-hidden />{t('map.backToGames')}</Link>
        </nav>
      )}
    </div>
  )
}
