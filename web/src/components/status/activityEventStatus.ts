import type { ActivityEvent } from '@/types'
import type { StatusBadgeTone } from './StatusBadge'

export type ActivityEventStatus = ActivityEvent['type']

/** Translation keys; render with `t(activityEventLabelKey[status])`. */
export const activityEventLabelKey: Record<ActivityEventStatus, string> = {
  check_in: 'status.activity.check_in',
  submission: 'status.activity.submission',
  approval: 'status.activity.approval',
  rejection: 'status.activity.rejection',
  operator_override: 'status.activity.operator_override',
  team_join: 'status.activity.team_join',
  team_switch: 'status.activity.team_switch',
}

export const activityEventTone: Record<ActivityEventStatus, StatusBadgeTone> = {
  check_in: 'info',
  submission: 'warning',
  approval: 'success',
  rejection: 'destructive',
  operator_override: 'muted',
  team_join: 'muted',
  team_switch: 'muted',
}

export const activityEventBorderClass: Record<ActivityEventStatus, string> = {
  check_in: 'border-l-info',
  submission: 'border-l-warning',
  approval: 'border-l-success',
  rejection: 'border-l-destructive',
  operator_override: 'border-l-muted-foreground',
  team_join: 'border-l-muted-foreground',
  team_switch: 'border-l-muted-foreground',
}
