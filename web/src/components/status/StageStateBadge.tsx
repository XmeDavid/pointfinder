import { useTranslation } from 'react-i18next'
import type { Stage } from '@/types/stage'
import { StatusBadge, type StatusBadgeProps } from './StatusBadge'

export interface StageStateBadgeProps extends Pick<StatusBadgeProps, 'size' | 'className'> {
  stage: Pick<Stage, 'isActive'>
}

/** Whether teams can see this stage's bases now. */
export function StageStateBadge({ stage, ...props }: StageStateBadgeProps) {
  const { t } = useTranslation()
  return <StatusBadge tone={stage.isActive ? 'success' : 'muted'} label={t(stage.isActive ? 'status.stage.open' : 'status.stage.closed')} {...props} />
}
