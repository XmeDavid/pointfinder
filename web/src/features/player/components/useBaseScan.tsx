import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { parseTagUrl, type TagPayload } from '@pointfinder/game-core'
import { nfcErrorMessage, scanTag } from '@/platform/nfc'
import { scanQr } from '@/platform/qr'
import { QrScannerOverlay } from './QrScannerOverlay'

/** Tap any tag or scan any code, then go to the base it belongs to. While `scanner` is set, render only that. */
export function useBaseScan() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const overlay = useCallback((node: HTMLDivElement | null) => { if (node) return () => abort.current?.abort() }, [])

  const open = (tag: TagPayload) => navigate(`/base/${encodeURIComponent(tag.baseId)}?token=${encodeURIComponent(tag.token ?? '')}`)

  async function tapTag() {
    setError(null)
    try {
      const { tag } = await scanTag(t)
      if (!tag) return setError(t('nfc.invalid'))
      open(tag)
    } catch (err) {
      setError(nfcErrorMessage(err, t))
    }
  }

  async function scanCode() {
    setError(null)
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setScanning(true)
    try {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      const text = await scanQr({ signal: controller.signal, windowed: true })
      if (text === null) return
      const tag = parseTagUrl(text)
      if (!tag) return setError(t('base.unknownTag'))
      open(tag)
    } catch (err) {
      const code = (err as { code?: string }).code ?? 'failed'
      setError(code === 'denied' ? t('join.cameraDisabled') : code === 'unavailable' ? t('join.scanUnavailable') : t('common.unknownError'))
    } finally {
      if (abort.current === controller) abort.current = null
      setScanning(false)
    }
  }

  const scanner = scanning ? <div ref={overlay}><QrScannerOverlay onBack={() => abort.current?.abort()} caption={t('checkIn.scanQrHint')} testId="player-map-qr-scanner" /></div> : null
  return { error, scanner, tapTag, scanCode }
}
