export type ActivityEventType =
  | 'check_in'
  | 'submission'
  | 'approval'
  | 'rejection'
  | 'operator_override'
  | 'team_join'
  | 'team_switch'

export interface ActivityEvent {
  id: string
  gameId: string
  type: ActivityEventType
  teamId: string
  baseId?: string
  challengeId?: string
  message: string
  timestamp: string
}
