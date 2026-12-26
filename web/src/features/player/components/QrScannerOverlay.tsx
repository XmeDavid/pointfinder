import { useEffect } from 'react'
import { ArrowLeft, QrCode } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components'

/**
 * Chrome drawn over the Tauri windowed camera. The webview goes transparent while
 * the scanner runs, so this owns the only visible controls: a safe-area Back action
 * and a caption naming what the caller wants scanned.
 */
export function QrScannerOverlay({ onBack, caption, testId = 'player-qr-scanner' }: {
  onBack: () => void
  caption: string
  testId?: string
}) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })

  useEffect(() => {
    document.documentElement.classList.add('native-scanner-active')
    return () => document.documentElement.classList.remove('native-scanner-active')
  }, [])

  return (
    <main className="fixed inset-0 z-50 flex flex-col bg-transparent text-foreground" data-testid={testId}>
      <div className="safe-gutter flex justify-start pt-[calc(var(--safe-top)+0.75rem)]">
        <Button type="button" variant="outline" size="lg" className="bg-card text-base" onClick={onBack} data-testid="player-join-scan-back-btn">
          <ArrowLeft className="mr-2 h-5 w-5" aria-hidden />
          {t('common.back')}
        </Button>
      </div>
      <div className="flex flex-1 items-center justify-center p-8" aria-hidden>
        <div className="aspect-square w-full max-w-sm rounded-3xl border-4 border-card shadow-overlay" />
      </div>
      <div className="safe-gutter pb-[calc(var(--safe-bottom)+1.5rem)] text-center">
        <span className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-lg font-semibold text-card-foreground">
          <QrCode className="h-6 w-6 shrink-0" aria-hidden />
          {caption}
        </span>
      </div>
    </main>
  )
}
