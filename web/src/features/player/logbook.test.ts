import { describe, expect, it } from 'vitest'
import type { BaseProgress, GameDataResponse } from '@pointfinder/api'
import type { PendingAction } from '@pointfinder/game-core'
import { buildLogbook, challengeForBase, newlyUnlocked, nextStop } from '@/features/player/logbook'

const p = (baseId: string, status: BaseProgress['status'], title: string | null = 'T'): BaseProgress => ({
  baseId, challengeTitle: title, lat: 0, lng: 0, nfcLinked: true, checkInMethod: 'NFC', status,
})

describe('buildLogbook', () => {
  it('lists open bases first, then hidden unlock targets as locked', () => {
    const lb = buildLogbook([p('a', 'completed'), p('b', 'not_visited')], [{ id: 'a', hidden: false }, { id: 'b', hidden: false }, { id: 'h', hidden: true }], [])
    expect(lb.entries.map((e) => `${e.kind}:${e.baseId}`)).toEqual(['open:a', 'open:b', 'locked:h'])
    expect(lb.summary.completed).toBe(1)
  })

  it('never lists a hidden location geofence, which exists only for the arrival detector', () => {
    const lb = buildLogbook([p('a', 'not_visited')], [{ id: 'a', hidden: false }, { id: 'secret', hidden: true, checkInMethod: 'LOCATION' }], [])
    expect(lb.entries.map((e) => `${e.kind}:${e.baseId}`)).toEqual(['open:a'])
  })

  it('does not lock a hidden base the team already unlocked', () => {
    const lb = buildLogbook([p('h', 'checked_in')], [{ id: 'h', hidden: true }], [])
    expect(lb.entries).toHaveLength(1)
    expect(lb.entries[0]!.kind).toBe('open')
  })

  it('reflects a queued check-in', () => {
    const pending: PendingAction = { type: 'check_in', id: 'q', gameId: 'g', baseId: 'b', proof: { type: 'nfc', token: 't' }, createdAt: '', attempts: 0, nextAttemptAt: 0, state: 'pending' }
    const lb = buildLogbook([p('b', 'not_visited')], [], [pending])
    const e = lb.entries[0]!
    expect(e.kind === 'open' && e.view.effectiveStatus).toBe('checked_in')
    expect(e.kind === 'open' && e.view.pendingSync).toBe(true)
  })
})

describe('newlyUnlocked', () => {
  it('reports bases that turned from locked to open', () => {
    const before = buildLogbook([p('a', 'completed')], [{ id: 'h', hidden: true }], [])
    const after = buildLogbook([p('a', 'completed'), p('h', 'not_visited')], [{ id: 'h', hidden: true }], [])
    expect(newlyUnlocked(before, after)).toEqual(['h'])
    expect(newlyUnlocked(null, after)).toEqual([])
  })
})

describe('challengeForBase', () => {
  const data = {
    bases: [{ id: 'b1', name: '', description: '', lat: 0, lng: 0, nfcLinked: true, fixedChallengeId: 'cf' }],
    challenges: [
      { id: 'ct', title: 'team', description: '', content: '', answerType: 'text', points: 0 },
      { id: 'cg', title: 'global', description: '', content: '', answerType: 'text', points: 0 },
      { id: 'cf', title: 'fixed', description: '', content: '', answerType: 'text', points: 0 },
    ],
    assignments: [
      { id: '1', baseId: 'b1', challengeId: 'cg', teamId: null },
      { id: '2', baseId: 'b1', challengeId: 'ct', teamId: 'team' },
    ],
    progress: [],
  } as unknown as GameDataResponse

  it('prefers the team assignment, then the global one, then the fixed challenge', () => {
    expect(challengeForBase(data, 'b1', 'team')?.id).toBe('ct')
    expect(challengeForBase(data, 'b1', 'other')?.id).toBe('cg')
    expect(challengeForBase({ ...data, assignments: [] }, 'b1', 'team')?.id).toBe('cf')
  })
})

describe('nextStop', () => {
  const at = (baseId: string, status: BaseProgress['status'], more: Partial<BaseProgress> = {}): BaseProgress => ({ ...p(baseId, status, baseId), ...more })
  function next(progress: BaseProgress[], { types = {}, pending = [], ...rest }: { types?: Record<string, string>; pending?: PendingAction[]; route?: { enabled: true; nextRequiredBaseNumber: number }; fix?: { lat: number; lng: number } } = {}) {
    const data = {
      bases: progress.map((b) => ({ id: b.baseId })), assignments: progress.filter((b) => types[b.baseId] !== 'nothing').map((b) => ({ id: b.baseId, baseId: b.baseId, challengeId: `c-${b.baseId}`, teamId: null })),
      challenges: progress.map((b) => ({ id: `c-${b.baseId}`, answerType: types[b.baseId] ?? 'text' })), progress,
    } as unknown as GameDataResponse
    const stop = nextStop({ logbook: buildLogbook(progress, [], pending), data, teamId: 'team', ...rest })
    return stop && `${stop.reason} ${stop.entry.baseId}`
  }

  it('keeps the team at the base it checked in to before sending it anywhere else', () => {
    expect(next([at('a', 'not_visited'), at('b', 'checked_in', { checkedInAt: '2026-09-05T10:00:00Z' }), at('c', 'checked_in', { checkedInAt: '2026-09-05T11:00:00Z' })])).toBe('solve c')
  })

  it('moves on from a base where checking in was everything', () => {
    expect(next([at('a', 'checked_in'), at('b', 'not_visited')], { types: { a: 'nothing' } })).toBe('go b')
  })

  it('brings back an answer that can be tried again, but not a closed question', () => {
    expect(next([at('a', 'rejected'), at('b', 'not_visited')])).toBe('retry a')
    expect(next([at('a', 'rejected'), at('b', 'not_visited')], { types: { a: 'single_choice' } })).toBe('go b')
  })

  it('points at the nearest base, unless the organizer set an order', () => {
    const progress = [at('far', 'not_visited', { lat: 1, sequenceNumber: 1 }), at('near', 'not_visited', { lat: 0.001, sequenceNumber: 2 })]
    expect(next(progress)).toBe('go far')
    expect(next(progress, { fix: { lat: 0, lng: 0 } })).toBe('go near')
    expect(next(progress, { fix: { lat: 0, lng: 0 }, route: { enabled: true, nextRequiredBaseNumber: 1 } })).toBe('go far')
  })

  it('says nothing is left once every base is answered', () => {
    expect(next([at('a', 'completed'), at('b', 'submitted')])).toBeNull()
  })
})
