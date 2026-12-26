import type { Base, BaseProgress, GameDataResponse } from '@pointfinder/api'
import { distanceM, mergeProgress, missingPreviousBase, summarize, type BaseRoute, type BaseView, type PendingAction, type ProgressSummary } from '@pointfinder/game-core'

/**
 * One row in the team's logbook.
 * `open` rows are bases the backend lets this team see, merged with the local queue.
 * `locked` rows are hidden bases the backend included only as unlock targets: the team
 * knows something is there, but not what. Hidden location bases also reach the client,
 * as bare geofences for the arrival detector, and those must stay invisible here.
 */
export type LogbookEntry =
  | { kind: 'open'; baseId: string; title: string; view: BaseView; nfcLinked: boolean }
  | { kind: 'locked'; baseId: string }

export interface Logbook {
  entries: LogbookEntry[]
  summary: ProgressSummary
}

export function buildLogbook(progress: BaseProgress[], bases: Pick<Base, 'id' | 'hidden' | 'checkInMethod'>[], pending: PendingAction[]): Logbook {
  const views = mergeProgress(progress, pending).sort((a, b) =>
    typeof a.sequenceNumber === 'number' && typeof b.sequenceNumber === 'number' ? a.sequenceNumber - b.sequenceNumber : 0,
  )
  const visible = new Set(views.map((v) => v.baseId))
  const open: LogbookEntry[] = views.map((view) => ({
    kind: 'open',
    baseId: view.baseId,
    title: view.challengeTitle ?? '',
    view,
    nfcLinked: view.nfcLinked,
  }))
  const locked: LogbookEntry[] = bases
    .filter((b) => b.hidden && !visible.has(b.id) && b.checkInMethod !== 'LOCATION')
    .map((b) => ({ kind: 'locked', baseId: b.id }))
  return { entries: [...open, ...locked], summary: summarize(views) }
}

/** Bases that became visible between two logbooks: the "you unlocked something" moment. */
export function newlyUnlocked(before: Logbook | null, after: Logbook): string[] {
  if (!before) return []
  const was = new Set(before.entries.filter((e) => e.kind === 'open').map((e) => e.baseId))
  return after.entries.filter((e) => e.kind === 'open' && !was.has(e.baseId)).map((e) => e.baseId)
}

/** The challenge the team must solve at a base, resolved from the cached game data. */
export function challengeForBase(data: GameDataResponse, baseId: string, teamId: string) {
  const base = data.bases.find((b) => b.id === baseId)
  const assignment =
    data.assignments.find((a) => a.baseId === baseId && a.teamId === teamId) ??
    data.assignments.find((a) => a.baseId === baseId && !a.teamId)
  const challengeId = assignment?.challengeId ?? base?.fixedChallengeId ?? null
  return challengeId ? (data.challenges.find((c) => c.id === challengeId) ?? null) : null
}

export type OpenEntry = Extract<LogbookEntry, { kind: 'open' }>

export const openEntries = (logbook: Logbook | null): OpenEntry[] => (logbook?.entries ?? []).filter((e): e is OpenEntry => e.kind === 'open')

export interface NextStop {
  entry: OpenEntry
  /** solve: the team stands here with a challenge open. retry: an answer came back. go: a base to walk to. */
  reason: 'solve' | 'retry' | 'go'
}

/**
 * The one thing the team should do now, shared by the map, the trail and the answer screens.
 * Null means nothing is left to do but wait for reviews.
 */
export function nextStop({ logbook, data, teamId, route, fix }: {
  logbook: Logbook | null
  data: GameDataResponse | undefined
  teamId: string | null
  route?: BaseRoute
  fix?: { lat: number; lng: number } | null
}): NextStop | null {
  const open = openEntries(logbook)
  const challenge = (e: OpenEntry) => (data && teamId ? challengeForBase(data, e.baseId, teamId) : null)

  // A check-in still waiting on this phone has no server time yet: it is the newest one.
  const arrivedAt = (e: OpenEntry) => (e.view.checkedInAt ? Date.parse(e.view.checkedInAt) : Infinity)
  const here = open
    .filter((e) => e.view.effectiveStatus === 'checked_in')
    .filter((e) => { const c = challenge(e); return c && !(c.answerType === 'none' && e.view.pendingSync) })
    .sort((a, b) => (arrivedAt(a) < arrivedAt(b) ? 1 : -1))[0]
  if (here) return { entry: here, reason: 'solve' }

  // Choice questions close after one attempt, and a quiz decides about its own retries.
  const retry = open.find((e) => {
    const c = e.view.effectiveStatus === 'rejected' ? challenge(e) : null
    return c && !c.quizRef && c.answerType !== 'single_choice' && c.answerType !== 'multiple_choice'
  })
  if (retry) return { entry: retry, reason: 'retry' }

  const reachable = open.filter((e) => e.view.effectiveStatus === 'not_visited' && (!route || missingPreviousBase(route, e.view) === null))
  const go = fix && !route?.enabled
    ? reachable.reduce<OpenEntry | undefined>((best, e) => (!best || distanceM(fix, e.view) < distanceM(fix, best.view) ? e : best), undefined)
    : reachable[0]
  return go ? { entry: go, reason: 'go' } : null
}
