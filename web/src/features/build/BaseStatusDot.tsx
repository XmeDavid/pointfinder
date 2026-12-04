import type { Base } from '@/types/base'
import { useTranslation } from 'react-i18next'
import { useCheckInMethodLabel } from '@/components/status'
import { resolveCheckInMethod } from '@/types/checkIn'

/**
 * Check-in method and tag provisioning, not launch readiness.
 */
export function BaseStatusDot({ base }: { base: Base }) {
  const { t } = useTranslation()
  const methodLabel = useCheckInMethodLabel()
  const method = resolveCheckInMethod(base.checkInMethod)
  const tagged = method !== 'NFC' || base.nfcLinked
  const label = method === 'NFC' ? t(tagged ? 'status.nfc.linked' : 'status.nfc.missing') : methodLabel(method)
  if (base.hidden) {
    const color = tagged
      ? 'border-primary/60 bg-primary/20'
      : 'border-destructive/60 bg-destructive/20'
    const title = `${t('bases.hiddenTag')} · ${label}`
    return (
      <span
        className={`inline-block h-2 w-2 rounded-full border border-dashed shrink-0 ${color}`}
        title={title}
      />
    )
  }
  if (!tagged) {
    return (
      <span
        className="inline-block h-2 w-2 rounded-full bg-destructive shrink-0"
        title={label}
      />
    )
  }
  return (
    <span
      className="inline-block h-2 w-2 rounded-full bg-primary shrink-0"
      title={label}
    />
  )
}
