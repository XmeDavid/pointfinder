import { useTranslation } from 'react-i18next'
import { BasePin } from '@/components/map/BasePin'
import { useCheckInMethodLabel } from '@/components/status'
import { resolveCheckInMethod } from '@/types/checkIn'
import type { Base } from '@/types/base'
import { needsTag } from './readinessSteps'

/** The pin of a base while the game is built: how teams check in, whether its tag is there, whether it is hidden. */
export function SetupPin({ base, text, size = 'md' }: { base: Base; text?: string; size?: 'sm' | 'md' }) {
  const { t } = useTranslation()
  const methodLabel = useCheckInMethodLabel()
  const method = resolveCheckInMethod(base.checkInMethod)
  const label = method === 'NFC' ? t(base.nfcLinked ? 'status.nfc.linked' : 'status.nfc.missing') : methodLabel(method)
  return (
    <span className="inline-flex shrink-0" title={base.hidden ? `${t('bases.hiddenTag')} · ${label}` : label}>
      <BasePin size={size} text={text} state={needsTag(base) ? 'unlinked' : base.hidden ? 'hidden' : 'ready'} />
    </span>
  )
}
