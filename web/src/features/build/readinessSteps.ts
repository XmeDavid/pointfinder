import type { ReadinessCode } from '@/lib/api/readiness'
import type { ReadinessCheck } from './useReadinessChecks'
import type { Base } from '@/types/base'
import { resolveCheckInMethod } from '@/types/checkIn'

/** A tag is only missing where the base is opened with one. */
export const needsTag = (base: Base) => resolveCheckInMethod(base.checkInMethod) === 'NFC' && !base.nfcLinked

/** The few things an organizer prepares, in the order they are easiest to do. */
export const READINESS_STEPS = ['places', 'challenges', 'teams', 'tags', 'rules'] as const
export type ReadinessStepId = (typeof READINESS_STEPS)[number]

const stepOf: Record<ReadinessCode, ReadinessStepId> = {
  noBases: 'places', coordinates: 'places', radius: 'places', overlap: 'places', locationPlan: 'places',
  challengeCount: 'challenges', invalidAssignment: 'challenges', invalidPin: 'challenges', invalidLink: 'challenges',
  locationUnassigned: 'challenges', assignmentPool: 'challenges', challengeVariable: 'challenges', variableReference: 'challenges',
  noTeams: 'teams', gameVariable: 'teams',
  nfcUnlinked: 'tags',
  routeDependency: 'rules', scheduledStart: 'rules', activeGameLimit: 'rules', orgLiveLimit: 'rules', alreadyLive: 'rules',
}

/** What the game has so far. The server reports what is wrong; these say what is not there yet. */
export interface GameContents {
  bases: number
  challenges: number
  teams: number
  /** Bases that need a tag. */
  tags: number
}

export interface ReadinessStep {
  id: ReadinessStepId
  /** What is still to fix here, straight from the server. */
  checks: ReadinessCheck[]
  state: 'done' | 'current' | 'todo'
  /** Nothing exists yet, or it has to wait for the first base. */
  missing: 'nothing' | 'firstBase' | null
  count: number
}

/**
 * Sorts the server's findings into steps. An empty game has few findings, because most rules
 * have nothing to check yet, so a step also needs something in it before it counts as done.
 */
export function readinessSteps(checks: ReadinessCheck[], contents: GameContents): ReadinessStep[] {
  let current = false
  return READINESS_STEPS.map((id) => {
    const own = checks.filter((check) => (check.issue ? stepOf[check.issue.code] : 'challenges') === id)
    const count = id === 'places' ? contents.bases : id === 'rules' ? 0 : contents[id]
    const missing = id === 'tags' || id === 'rules'
      ? contents.bases ? null : 'firstBase'
      : count ? null : 'nothing'
    const done = own.length === 0 && !missing
    const state = done ? 'done' : current ? 'todo' : 'current'
    if (!done) current = true
    return { id, checks: own, state, missing, count }
  })
}
