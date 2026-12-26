import { describe, expect, it, vi } from 'vitest'
import { ApiError, HttpClient, createApi, type CheckInResponse, type PlayerSnapshotResponse, type SubmissionResponse } from '@pointfinder/api'
import { overlayReceipts } from './receipts'
import type { CheckInProof } from './proof'
import { MemoryQueueStore, OfflineQueue, backoffMs, sortForSync, type PendingAction, type PendingCheckIn, type LegacySubmission, type QueueExecutor } from './queue'

const nfc = (token = 't'): CheckInProof => ({ type: 'nfc', token })
const receipt = (baseId = 'b'): CheckInResponse => ({ checkInId: 'c', baseId, checkedInAt: '2026-12-02T12:00:00Z', method: 'NFC', verification: 'VERIFIED' })
const accepted = (action: LegacySubmission): SubmissionResponse => ({ id: `server-${action.id}`, baseId: action.baseId, challengeId: action.challengeId, teamId: 't', answer: action.answer, status: 'pending', submittedAt: '2026-12-02T12:00:00Z' })

function make(executor: Partial<QueueExecutor> = {}, nowMs = 1_000_000) {
  const store = new MemoryQueueStore()
  let now = nowMs
  const exec: QueueExecutor = {
    checkIn: executor.checkIn ?? vi.fn(async (action) => receipt(action.baseId)),
    submit: executor.submit ?? vi.fn(async (action) => accepted(action)),
  }
  const queue = new OfflineQueue({ store, executor: exec, now: () => now })
  return { queue, store, exec, tick: (ms: number) => (now += ms) }
}

describe('OfflineQueue', () => {
  it('does not replace an unrelated visit with a media draft that reuses its ID', async () => {
    const { queue } = make()
    await queue.enqueueCheckIn({ id: 'visit', gameId: 'g', baseId: 'b', proof: nfc() })
    await expect(queue.enqueueSubmission({ id: 'visit', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '', media: [] }, true)).rejects.toThrow()
    expect(await queue.list()).toMatchObject([{ type: 'check_in', id: 'visit' }])
  })

  it('leaves a due visit unclaimed while offline so another tab can replay immediately', async () => {
    const { store, exec } = make()
    const offline = new OfflineQueue({ store, executor: exec, isOnline: () => false })
    await offline.enqueueCheckIn({ id: 'visit', gameId: 'g', baseId: 'b', proof: nfc() })
    expect((await offline.sync()).outcomes).toEqual([])
    expect(await offline.list()).toMatchObject([{ state: 'pending', attempts: 0, nextAttemptAt: 0 }])
    const reopened = new OfflineQueue({ store, executor: exec, isOnline: () => true })
    expect((await reopened.sync()).outcomes).toMatchObject([{ id: 'visit', result: 'synced' }])
  })

  it('remembers a discarded visit across restart but accepts missing legacy dependencies', async () => {
    const { queue, store, exec } = make()
    await queue.enqueueCheckIn({ id: 'prior', gameId: 'g', baseId: 'one', proof: nfc() })
    await queue.discard('prior')
    const reopened = new OfflineQueue({ store, executor: exec })
    for (const [baseId, prerequisite] of [['two', 'prior'], ['legacy', 'old-ack']] as const) {
      await reopened.enqueueCheckIn({ id: baseId, gameId: 'g', baseId, proof: nfc(), prerequisiteCheckInIds: [prerequisite] })
    }
    await reopened.sync()
    expect(await reopened.list()).toMatchObject([{ id: 'two', state: 'failed', lastErrorCode: 'PREVIOUS_CHECK_IN_FAILED' }])
    expect(exec.checkIn).toHaveBeenCalledTimes(1)
  })

  it('recovers an abandoned preparation after its owner stops, without replaying the proof', async () => {
    let now = Date.now()
    const store = new MemoryQueueStore()
    const open = () => new OfflineQueue({ store, now: () => now, executor: { checkIn: vi.fn(), submit: vi.fn() } })
    await open().enqueueCheckIn({ id: 'visit', gameId: 'g', baseId: 'start', proof: nfc() }, true)
    expect(await open().failedCount()).toBe(0)
    now += 121_000
    expect(await open().list()).toMatchObject([{ lastErrorCode: 'ROUTE_INTAKE_INTERRUPTED' }])
    expect((await open().sync()).outcomes).toEqual([])
  })

  it('keeps an earlier physical visit still undergoing validation as a conditional prerequisite', async () => {
    const { queue, exec } = make()
    await queue.enqueueCheckIn({ id: 'first', gameId: 'g', baseId: '1', proof: nfc() }, true)
    const later = await queue.enqueueCheckIn({ id: 'second', gameId: 'g', baseId: '2', proof: nfc() }, true)
    expect(later.earlierVisits).toEqual([{ id: 'first', baseId: '1' }])
    await queue.releaseRouteIntake('second', ['first'], nfc())
    expect((await queue.sync()).outcomes).toEqual([])
    expect((await queue.list()).find(row => row.id === 'second')?.state).toBe('pending')
    await queue.releaseRouteIntake('first', [], nfc())
    await queue.sync()
    expect(vi.mocked(exec.checkIn).mock.calls.map(([row]) => row.id)).toEqual(['first', 'second'])
  })
  it.each([
    ['other file', ['/api/games/g/files/other.jpg']],
    ['other game', ['/api/games/other/files/mine.jpg']],
    ['different order', ['/api/games/g/files/mine.jpg', '/api/games/g/files/first.jpg']],
    ['duplicate file', ['/api/games/g/files/first.jpg', '/api/games/g/files/first.jpg']],
  ] as const)('retains queued media when the receipt has %s', async (_, urls) => {
    const cleanup = vi.fn()
    const queue = new OfflineQueue({ store: new MemoryQueueStore(), onRemoved: cleanup, executor: {
      checkIn: vi.fn(), submit: async action => ({ ...accepted(action), fileUrls: [...urls] }),
    } })
    await queue.enqueueSubmission({ id: 'original', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '',
      fileUrls: urls.length > 1 ? ['/uploads/g/first.jpg'] : [],
      media: [{ id: 'photo', name: 'mine.jpg', size: 4, uploadedBytes: 4, contentType: 'image/jpeg', fileUrl: '/api/player/files/g/mine.jpg' }] })
    expect((await queue.sync()).outcomes[0]?.result).toBe('retry_later')
    expect(await queue.list()).toMatchObject([{ id: 'original', media: [{ id: 'photo' }] }])
    expect(cleanup).not.toHaveBeenCalled()
  })

  it('accepts a canonical single file for a legacy URL and empty file list', async () => {
    const { queue } = make({ submit: async action => ({ ...accepted(action), fileUrl: '/api/games/g/files/mine.jpg', fileUrls: [] }) })
    await queue.enqueueSubmission({ id: 'original', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '', fileUrls: ['/uploads/g/mine.jpg'] })
    expect((await queue.sync()).outcomes[0]?.result).toBe('synced')
  })

  it.each([['red'], ['blue', 'blue']])('rejects mismatching player choice IDs (%s)', async (...selectedOptionIds) => {
    const { queue } = make({ submit: async action => ({ ...accepted(action), answer: 'Blue, Yellow', selectedOptionIds: ['blue', 'yellow'] }) })
    await queue.enqueueSubmission({ id: 'original', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '', selectedOptionIds })
    expect((await queue.sync()).outcomes[0]?.result).toBe('retry_later')
  })

  it('accepts the Java-normalized choice set from a restored queue row', async () => {
    const { store, exec } = make({ submit: async action => ({ ...accepted(action), selectedOptionIds: ['blue', 'red'] }) })
    await store.insert({ type: 'submission', id: 'old', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '',
      selectedOptionIds: ['red', ' blue ', '', 'red'], state: 'pending', attempts: 0, nextAttemptAt: 0, createdAt: '' })
    const queue = new OfflineQueue({ store, executor: exec })
    expect((await queue.sync()).outcomes).toMatchObject([{ id: 'old', result: 'synced' }])
    expect(await queue.list()).toEqual([])
  })

  it('returns the reset despite a failed coverage write, then retries only the captured receipt at the original version', async () => {
    const store = new MemoryQueueStore()
    const queue = new OfflineQueue({ store, owner: () => 'player', executor: { checkIn: vi.fn(), submit: async action => accepted(action) } })
    const input = { gameId: 'g', baseId: 'b', challengeId: 'c', answer: '42' }
    await queue.enqueueSubmission({ ...input, id: 'before' })
    await queue.sync()
    const prior = (await queue.view('g')).receipts
    const reset = { stateVersion: 12, game: { id: 'g' }, team: { id: 't' }, progress: [], submissions: [] } as unknown as PlayerSnapshotResponse
    const fresh = await queue.readSnapshot('g', 'player', async () => {
      await queue.enqueueSubmission({ ...input, id: 'during' })
      await queue.sync()
      vi.spyOn(store, 'replace').mockRejectedValueOnce(new Error('Storage full'))
      return reset
    })
    expect(overlayReceipts(fresh, prior).submissions).toEqual([])
    const { receipts } = await queue.view('g')
    expect(overlayReceipts(fresh, receipts).submissions.map(row => row.id)).toEqual(['server-during'])
    expect(receipts.every(row => row.coveredAtVersion === undefined)).toBe(true)
    await queue.sync()
    expect((await queue.view('g')).receipts.map(row => [row.id, row.coveredAtVersion])).toEqual([['before', 12], ['during', undefined]])
  })

  it.each([['00Z', '00.100Z'], ['00.100Z', '00.100001Z']])('keeps the newer verdict across precision changes (%s, %s)', async (earlier, later) => {
    const { queue } = make({ submit: async action => ({ ...accepted(action), status: 'rejected', submittedAt: `2026-12-02T10:00:${earlier}` }) })
    await queue.enqueueSubmission({ id: 'old', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '42' })
    await queue.sync()
    const snapshot = { game: { id: 'g' }, team: { id: 't' }, progress: [{ baseId: 'b', status: 'completed' }], submissions: [
      { id: 'new', baseId: 'b', submittedAt: `2026-12-02T10:00:${later}`, status: 'correct' },
    ] } as PlayerSnapshotResponse
    expect(overlayReceipts(snapshot, (await queue.view('g')).receipts).progress[0]?.status).toBe('completed')
  })

  it('retries eligible backoffs without changing a dependent or a refused proof', async () => {
    const { queue, exec } = make({ checkIn: async () => { throw ApiError.fromResponse(400, { code: 'PREVIOUS_BASE_REQUIRED' }) },
      submit: vi.fn(async () => { throw ApiError.network(null) }) })
    await queue.enqueueCheckIn({ id: 'refused', gameId: 'g', baseId: 'b', proof: nfc() })
    for (const id of ['blocked', 'eligible', 'also-eligible']) await queue.enqueueSubmission({ id, gameId: 'g', baseId: id === 'blocked' ? 'b' : id, challengeId: 'c', answer: '' })
    await queue.sync()
    const blocked = (await queue.list()).filter(action => ['blocked', 'refused'].includes(action.id))
    await queue.retryPending('g')
    expect((await queue.sync()).outcomes.map(outcome => outcome.id)).toEqual(['eligible', 'also-eligible'])
    expect(exec.submit).toHaveBeenCalledTimes(4)
    expect((await queue.list()).filter(action => ['blocked', 'refused'].includes(action.id))).toEqual(blocked)
  })

  it('keeps a covered receipt for stale tabs but never overlays a newer canonical verdict or reset', async () => {
    const store = new MemoryQueueStore()
    const queue = new OfflineQueue({ store, owner: () => 'player', teamId: () => 't', executor: { checkIn: vi.fn(), submit: async action => accepted(action) } })
    await queue.enqueueSubmission({ gameId: 'g', id: 'original', baseId: 'b', challengeId: 'c', answer: '42' })
    await queue.sync()
    const stale = { stateVersion: 1, game: { id: 'g' }, team: { id: 't' }, progress: [{ baseId: 'b', status: 'checked_in' }], submissions: [] } as unknown as PlayerSnapshotResponse
    const reviewed = { ...stale, stateVersion: 2, submissions: [{ id: 'server-original', status: 'approved' }] }
    await queue.readSnapshot('g', 'player', async () => reviewed)
    const { pending, receipts } = await queue.view('g')
    expect(pending).toEqual([])
    expect(overlayReceipts(stale, receipts)).toMatchObject({ progress: [{ status: 'submitted' }] })
    expect(overlayReceipts(reviewed, receipts)).toBe(reviewed)
    const reset = { ...stale, stateVersion: 3 }
    expect(overlayReceipts(reset, receipts)).toBe(reset)
  })

  it('keeps a base completed when a queued answer to the same challenge is delivered late', async () => {
    const store = new MemoryQueueStore()
    const queue = new OfflineQueue({ store, owner: () => 'player', teamId: () => 't', executor: { checkIn: vi.fn(), submit: async action => accepted(action) } })
    await queue.enqueueSubmission({ gameId: 'g', id: 'late', baseId: 'b', challengeId: 'c', answer: '42' })
    await queue.sync()
    const { receipts } = await queue.view('g')
    const completed = (challengeId: string) => ({ stateVersion: 1, game: { id: 'g' }, team: { id: 't' }, progress: [{ baseId: 'b', status: 'completed', submissionStatus: 'approved' }],
      submissions: [{ id: 'teammate', baseId: 'b', challengeId, status: 'approved', submittedAt: '2020-01-01T00:00:00Z' }] }) as unknown as PlayerSnapshotResponse

    expect(overlayReceipts(completed('c'), receipts).progress).toEqual([{ baseId: 'b', status: 'completed', submissionStatus: 'approved' }])
    expect(overlayReceipts(completed('earlier-challenge'), receipts).progress).toMatchObject([{ status: 'submitted' }])
  })

  it('keeps media and retries the original action when the receipt write fails', async () => {
    const store = new MemoryQueueStore()
    const replace = store.replace.bind(store)
    let now = 1, rejectWrite = true
    vi.spyOn(store, 'replace').mockImplementation(async (current, next) => {
      if (rejectWrite && next?.state === 'acknowledged') throw new Error('Storage unavailable')
      return replace(current, next)
    })
    const cleanup = vi.fn(async () => {})
    const submit = vi.fn(async (action: LegacySubmission) => ({ ...accepted(action), fileUrls: ['/files/clip'] }))
    const queue = new OfflineQueue({ store, now: () => now, onRemoved: cleanup, executor: { checkIn: vi.fn(), submit } })
    await queue.enqueueSubmission({ gameId: 'g', id: 'original', baseId: 'b', challengeId: 'c', answer: '', media: [{ id: 'clip', name: 'clip', contentType: 'video/mp4', size: 8, uploadedBytes: 8, fileUrl: '/files/clip' }] })
    await expect(queue.sync()).rejects.toThrow('Storage unavailable')
    expect(cleanup).not.toHaveBeenCalled()
    expect(await queue.list()).toMatchObject([{ id: 'original', media: [{ id: 'clip' }] }])
    rejectWrite = false
    now += 600_000
    expect((await queue.sync()).outcomes).toMatchObject([{ id: 'original', result: 'synced' }])
    expect(submit.mock.calls.map(([action]) => action.id)).toEqual(['original', 'original'])
  })
  it.each([undefined, 'gateway', {}, { id: '' }, { idempotencyKey: 'different' }, { challengeId: 'different' }, { baseId: 'different' }, { teamId: 'different' }, { answer: 'different' }, { status: 'submitted' }])('retries an ambiguous receipt with the original key (%j)', async override => {
    const store = new MemoryQueueStore()
    let duringCleanup: unknown
    const cleanup = vi.fn(async () => { duringCleanup = (await store.records())[0] })
    let valid = false
    const submit = vi.fn(async (action: LegacySubmission) => {
      const good = accepted(action)
      return valid ? good : (typeof override === 'object' && Object.keys(override).length ? { ...good, ...override } : override) as typeof good
    })
    const queue = new OfflineQueue({ store, executor: { submit, checkIn: vi.fn() }, teamId: () => 't', onRemoved: cleanup })
    await queue.enqueueSubmission({ id: 'original', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '' })
    expect((await queue.sync()).outcomes[0]).toMatchObject({ id: 'original', result: 'retry_later' })
    expect(cleanup).not.toHaveBeenCalled()
    valid = true
    await queue.retry('original')
    expect((await queue.sync()).outcomes[0]).toMatchObject({ id: 'original', result: 'synced' })
    expect(submit.mock.calls.map(([action]) => action.id)).toEqual(['original', 'original'])
    expect(cleanup).toHaveBeenCalledTimes(1)
    expect(duringCleanup).toMatchObject({ state: 'acknowledged', submission: { id: 'server-original' } })
  })

  it.each([{ baseId: 'other' }, { checkInId: '' }, { checkedInAt: 'invalid' }])('keeps an unconfirmed check-in (%j)', async override => {
    const { queue } = make({ checkIn: async () => ({ ...receipt(), ...override }) })
    await queue.enqueueCheckIn({ id: 'scan', gameId: 'g', baseId: 'b', proof: nfc('saved') })
    expect((await queue.sync()).outcomes[0]).toMatchObject({ result: 'retry_later' })
    expect(await queue.list()).toMatchObject([{ id: 'scan', proof: nfc('saved') }])
  })

  it('releases the runner after a response-body timeout', async () => {
    const stalled = new ReadableStream<Uint8Array>({ start() {} })
    const http = new HttpClient({ baseUrl: 'https://api.test', defaultTimeoutMs: 10, fetch: async () => new Response(stalled, { headers: { 'content-type': 'application/json' } }) })
    const submit = vi.fn(async (action: LegacySubmission) => accepted(action)).mockImplementationOnce(action => createApi(http).player.submit(action.gameId, { ...action, idempotencyKey: action.id }))
    const { queue, tick } = make({ submit })
    await queue.enqueueSubmission({ id: 'original', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '' })
    expect((await queue.sync()).outcomes[0]).toMatchObject({ result: 'retry_later' })
    tick(2001)
    expect((await queue.sync()).outcomes[0]).toMatchObject({ result: 'synced' })
  })

  it('keeps enqueue order across equal timestamps, rollback and restore, but resolves prerequisites first', async () => {
    const { queue, store, exec, tick } = make()
    await queue.enqueueCheckIn({ id: 'z-first', gameId: 'g', baseId: '1', proof: nfc(), prerequisiteCheckInIds: ['a-third'] })
    await queue.enqueueCheckIn({ id: 'p-second', gameId: 'g', baseId: '2', proof: nfc() })
    tick(-60_000)
    await queue.enqueueCheckIn({ id: 'a-third', gameId: 'g', baseId: '3', proof: nfc() })
    await queue.enqueueCheckIn({ id: 'b-fourth', gameId: 'g', baseId: '4', proof: nfc() })
    const restored = new OfflineQueue({ store, executor: exec })
    expect((await restored.sync()).outcomes.map(outcome => outcome.id)).toEqual(['a-third', 'z-first', 'p-second', 'b-fourth'])
  })

  it('does not extend an active backoff when the wall clock slips within the cap', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(150)
    try {
      const { queue, tick } = make({ checkIn: async () => { throw ApiError.network(null) } })
      await queue.enqueueCheckIn({ id: 'scan', gameId: 'g', baseId: 'b', proof: nfc() })
      await queue.sync()
      tick(-5000)
      clock.mockReturnValue(2149)
      expect((await queue.sync()).outcomes).toEqual([])
      clock.mockReturnValue(2150)
      expect((await queue.sync()).outcomes[0]).toMatchObject({ result: 'retry_later' })
    } finally { clock.mockRestore() }
  })
  it('keeps the original submission and media through an HTML success response', async () => {
    const http = new HttpClient({ baseUrl: 'https://api.test', fetch: async () => new Response('<html>Network sign-in</html>', { headers: { 'content-type': 'text/html' } }) })
    const submit = createApi(http).player.submit
    const cleanup = vi.fn(async () => {})
    const queue = new OfflineQueue({ store: new MemoryQueueStore(), onRemoved: cleanup, executor: { checkIn: vi.fn(), submit: action => submit(action.gameId, { ...action, idempotencyKey: action.id }) } })
    await queue.enqueueSubmission({ id: 'original', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '', media: [{ id: 'file', name: 'clip', contentType: 'video/mp4', size: 8, uploadedBytes: 8, fileUrl: '/saved/file' }] })
    expect((await queue.sync()).outcomes[0]).toMatchObject({ result: 'retry_later' })
    expect(await queue.list()).toMatchObject([{ id: 'original', state: 'pending', media: [{ id: 'file' }] }])
    expect(cleanup).not.toHaveBeenCalled()
  })

  it('retries within the cap after a one-hour backward clock correction', async () => {
    const submit = vi.fn().mockRejectedValue(ApiError.network(null))
    const { queue, tick } = make({ submit }, 7_200_000)
    await queue.enqueueSubmission({ id: 'original', gameId: 'g', baseId: 'b', challengeId: 'c', answer: '' })
    await queue.sync()
    tick(-3_600_000 + 61_000)
    await queue.sync()
    expect(submit).toHaveBeenCalledTimes(2)
  })
  it('holds a submission behind its failed check-in without sending it', async () => {
    const { queue, exec } = make({ checkIn: async () => { throw ApiError.fromResponse(400, { code: 'CHECK_IN_TOKEN_INVALID' }) } })
    await queue.enqueueCheckIn({ id: 'check-in', gameId: 'g', baseId: 'b', proof: nfc('proof') })
    await queue.enqueueSubmission({ id: 'submit', gameId: 'g', baseId: 'b', challengeId: 'c', answer: 'answer' })
    await queue.sync()
    expect(exec.submit).not.toHaveBeenCalled()
    expect(await queue.list()).toMatchObject([{ state: 'failed' }, { state: 'pending' }])
  })

  it('does not attribute an action to a new account if ownership changes during enqueue', async () => {
    let owner = 'alice'
    const store = new MemoryQueueStore()
    store.list = async () => { owner = 'bob'; return [] }
    const queue = new OfflineQueue({ store, owner: () => owner, executor: { checkIn: vi.fn(), submit: vi.fn() } })
    const write = vi.spyOn(store, 'insert')
    await expect(queue.enqueueSubmission({ id: 'submit', gameId: 'g', baseId: 'b', challengeId: 'c', answer: 'Alice’s answer' })).rejects.toMatchObject({ status: 401 })
    expect(write).not.toHaveBeenCalled()
  })

  it('orders check-ins before submissions, oldest first', () => {
    const mk = (type: PendingAction['type'], createdAt: string, id: string) =>
      ({ type, id, gameId: 'g', baseId: 'b', createdAt, attempts: 0, nextAttemptAt: 0, state: 'pending', proof: nfc(), challengeId: 'c', answer: '' }) as PendingAction
    const sorted = sortForSync([mk('submission', '2026-01-01T00:00:01Z', 's1'), mk('check_in', '2026-01-01T00:00:02Z', 'c2'), mk('check_in', '2026-01-01T00:00:00Z', 'c1')])
    expect(sorted.map((a) => a.id)).toEqual(['c1', 'c2', 's1'])
  })

  it('backs off exponentially from two seconds', () => {
    expect(backoffMs(1)).toBe(2000)
    expect(backoffMs(3)).toBe(8000)
    expect(backoffMs(20)).toBe(60_000)
  })

  it('does not enqueue the same check-in twice', async () => {
    const { queue } = make()
    const a = await queue.enqueueCheckIn({ id: '1', gameId: 'g', baseId: 'b', proof: nfc() })
    const b = await queue.enqueueCheckIn({ id: '2', gameId: 'g', baseId: 'b', proof: nfc() })
    expect(b.id).toBe(a.id)
    expect(await queue.pendingCount()).toBe(1)
  })

  it('syncs due actions in order and removes them', async () => {
    const calls: string[] = []
    const { queue } = make({
      checkIn: vi.fn(async (a) => { calls.push(`ci:${a.baseId}`); return receipt(a.baseId) }),
      submit: vi.fn(async (a) => { calls.push(`sub:${a.baseId}:${a.id}`); return accepted(a) }),
    })
    await queue.enqueueSubmission({ id: 's1', gameId: 'g', baseId: 'b1', challengeId: 'ch', answer: '42' })
    await queue.enqueueCheckIn({ id: 'c1', gameId: 'g', baseId: 'b1', proof: nfc() })
    const report = await queue.sync()
    expect(calls).toEqual(['ci:b1', 'sub:b1:s1'])
    expect(report.outcomes.map((o) => o.result)).toEqual(['synced', 'synced'])
    expect(await queue.pendingCount()).toBe(0)
  })

  it('keeps retryable failures with a backoff and skips them until due', async () => {
    const checkIn = vi.fn(async () => { throw ApiError.network(new Error('offline')) })
    const { queue, tick } = make({ checkIn })
    await queue.enqueueCheckIn({ id: 'c1', gameId: 'g', baseId: 'b', proof: nfc() })
    const r1 = await queue.sync()
    expect(r1.outcomes[0]).toMatchObject({ result: 'retry_later', inMs: 2000 })
    const r2 = await queue.sync()
    expect(r2.outcomes).toEqual([])
    expect(checkIn).toHaveBeenCalledTimes(1)
    tick(2001)
    const r3 = await queue.sync()
    expect(r3.outcomes[0]).toMatchObject({ result: 'retry_later', inMs: 4000 })
    expect(await queue.pendingCount()).toBe(1)
  })

  it('marks server refusals as failed but never drops them', async () => {
    const { queue, store } = make({
      submit: vi.fn(async () => { throw ApiError.fromResponse(400, { message: 'No challenge assigned', code: 'X' }) }),
    })
    await queue.enqueueSubmission({ id: 's1', gameId: 'g', baseId: 'b', challengeId: 'ch', answer: 'a' })
    const report = await queue.sync()
    expect(report.outcomes[0]).toMatchObject({ result: 'failed', code: 'X' })
    const stored = (await store.list())[0]!
    expect(stored.state).toBe('failed')
    expect(stored.lastError).toBe('No challenge assigned')
    expect(await queue.failedCount()).toBe(1)
    await queue.retry('s1')
    expect((await store.list())[0]!.state).toBe('pending')
  })

  it('treats "already done" refusals as synced', async () => {
    const { queue } = make({
      checkIn: vi.fn(async () => { throw ApiError.fromResponse(409, { message: 'dup', code: 'MANUAL_CHECKIN_ALREADY_CHECKED_IN' }) }),
    })
    await queue.enqueueCheckIn({ id: 'c1', gameId: 'g', baseId: 'b', proof: nfc() })
    const report = await queue.sync()
    expect(report.outcomes[0]).toMatchObject({ result: 'synced' })
    expect(await queue.pendingCount()).toBe(0)
  })

  it('stops the run on a 401 and leaves everything pending', async () => {
    const submit = vi.fn()
    const { queue } = make({
      checkIn: vi.fn(async () => { throw ApiError.fromResponse(401, { message: 'expired' }) }),
      submit,
    })
    await queue.enqueueCheckIn({ id: 'c1', gameId: 'g', baseId: 'b', proof: nfc() })
    await queue.enqueueSubmission({ id: 's1', gameId: 'g', baseId: 'b', challengeId: 'ch', answer: 'a' })
    const report = await queue.sync()
    expect(report.authRequired).toBe(true)
    expect(submit).not.toHaveBeenCalled()
    expect(await queue.pendingCount()).toBe(2)
  })

  it('shares one run between concurrent sync calls', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const checkIn = vi.fn(async () => { await gate; return receipt() })
    const { queue } = make({ checkIn })
    await queue.enqueueCheckIn({ id: 'c1', gameId: 'g', baseId: 'b', proof: nfc() })
    const p1 = queue.sync()
    const p2 = queue.sync()
    expect(p1).toBe(p2)
    release()
    await p1
    expect(checkIn).toHaveBeenCalledTimes(1)
  })
})

describe('typed proofs', () => {
  it('replays a queued geo proof with the fix that was captured at the base', async () => {
    const seen: CheckInProof[] = []
    const { queue } = make({ checkIn: vi.fn(async (a) => { seen.push(a.proof); return receipt(a.baseId) }) })
    const proof: CheckInProof = { type: 'geo', lat: 41.1, lng: -8.6, accuracy: 8.5, capturedAt: '2026-09-05T10:00:00Z', claimed: false }
    await queue.enqueueCheckIn({ id: 'g1', gameId: 'g', baseId: 'b', proof })
    await queue.sync()
    expect(seen).toEqual([proof])
    expect(await queue.list()).toEqual([])
  })

  it('replays a claim with its dwell buffer intact', async () => {
    const seen: CheckInProof[] = []
    const { queue } = make({ checkIn: vi.fn(async (a) => { seen.push(a.proof); return receipt(a.baseId) }) })
    const proof: CheckInProof = {
      type: 'geo', lat: 41.1, lng: -8.6, accuracy: 22, capturedAt: '2026-09-05T10:00:00Z', claimed: true,
      dwell: [{ lat: 41.1, lng: -8.6, accuracy: 30, capturedAt: '2026-09-05T09:58:50Z' }],
    }
    await queue.enqueueCheckIn({ id: 'g2', gameId: 'g', baseId: 'b', proof })
    await queue.sync()
    expect(seen).toEqual([proof])
  })

  it('reads a row written before proofs were typed as an nfc proof', async () => {
    const store = new MemoryQueueStore()
    await store.insert({ type: 'check_in', id: 'legacy', gameId: 'g', baseId: 'b', nfcToken: 'ab12cd34', createdAt: '2026-09-05T09:00:00Z', attempts: 0, nextAttemptAt: 0, state: 'pending' } as unknown as PendingAction)
    const seen: CheckInProof[] = []
    const queue = new OfflineQueue({ store, executor: { checkIn: vi.fn(async (a) => { seen.push(a.proof); return receipt(a.baseId) }), submit: vi.fn() } })
    expect(await queue.list()).toMatchObject([{ id: 'legacy', proof: { type: 'nfc', token: 'ab12cd34' } }])
    await queue.sync()
    expect(seen).toEqual([{ type: 'nfc', token: 'ab12cd34' }])
    expect(await store.list()).toEqual([])
  })

  it('leaves a stored proof alone when both fields somehow exist', async () => {
    const store = new MemoryQueueStore()
    await store.insert({ type: 'check_in', id: 'both', gameId: 'g', baseId: 'b', nfcToken: 'old', proof: nfc('new'), createdAt: '', attempts: 0, nextAttemptAt: 0, state: 'pending' } as unknown as PendingAction)
    const queue = new OfflineQueue({ store, executor: { checkIn: vi.fn(async () => receipt()), submit: vi.fn() } })
    expect((await queue.list())[0] as PendingCheckIn).toMatchObject({ proof: { type: 'nfc', token: 'new' } })
  })
})

describe('ordered offline check-ins', () => {
  it('holds later check-ins behind a network failure and syncs them in order after recovery', async () => {
    const checkIn = vi.fn(async (action: PendingCheckIn) => receipt(action.baseId)).mockRejectedValueOnce(ApiError.network(null))
    const { queue, tick } = make({ checkIn })
    await queue.enqueueCheckIn({ id: 'q1', gameId: 'g', baseId: 'b1', proof: nfc() })
    await queue.enqueueCheckIn({ id: 'q2', gameId: 'g', baseId: 'b2', proof: nfc(), prerequisiteCheckInIds: ['q1'] })
    await queue.sync()
    expect(checkIn).toHaveBeenCalledTimes(1)
    tick(2001)
    await queue.sync()
    expect(checkIn.mock.calls.map(([a]) => a.baseId)).toEqual(['b1', 'b1', 'b2'])
    expect(await queue.list()).toEqual([])
  })

  it('permanently rejects dependent proofs after an earlier tag fails, requiring a fresh scan', async () => {
    const checkIn = vi.fn().mockRejectedValue(ApiError.fromResponse(403, { code: 'CHECK_IN_TOKEN_INVALID' }))
    const { queue } = make({ checkIn })
    await queue.enqueueCheckIn({ id: 'q1', gameId: 'g', baseId: 'b1', proof: nfc() })
    await queue.enqueueCheckIn({ id: 'q2', gameId: 'g', baseId: 'b2', proof: nfc(), prerequisiteCheckInIds: ['q1'] })
    await queue.sync()
    expect(checkIn).toHaveBeenCalledTimes(1)
    expect((await queue.list())[1]).toMatchObject({ state: 'failed', lastErrorCode: 'PREVIOUS_CHECK_IN_FAILED' })
    await queue.retry('q2')
    await queue.discard('q1')
    await queue.sync()
    expect(checkIn).toHaveBeenCalledTimes(1)
  })

  it('does not treat a discarded prerequisite as a successful check-in', async () => {
    const { queue, exec } = make()
    await queue.enqueueCheckIn({ id: 'q1', gameId: 'g', baseId: 'b1', proof: nfc() })
    await queue.enqueueCheckIn({ id: 'q2', gameId: 'g', baseId: 'b2', proof: nfc(), prerequisiteCheckInIds: ['q1'] })
    await queue.discard('q1')
    await queue.sync()
    expect(exec.checkIn).not.toHaveBeenCalled()
    expect((await queue.list())[0]).toMatchObject({ state: 'failed', lastErrorCode: 'PREVIOUS_CHECK_IN_FAILED' })
  })

  it('preserves the missing base number and does not retry refused out-of-order proofs', async () => {
    const { queue } = make({ checkIn: async () => { throw ApiError.fromResponse(400, { code: 'PREVIOUS_BASE_REQUIRED', errors: { nextRequiredBaseNumber: '2' } }) } })
    await queue.enqueueCheckIn({ id: 'q3', gameId: 'g', baseId: 'b3', proof: nfc() })
    expect((await queue.sync()).outcomes[0]).toMatchObject({ result: 'failed', details: { nextRequiredBaseNumber: '2' } })
    await queue.retry('q3')
    expect((await queue.list())[0]).toMatchObject({ state: 'failed', lastErrorDetails: { nextRequiredBaseNumber: '2' } })
  })
})

it('a fresh scan replaces the refused proof so it cannot block later submissions', async () => {
  const checkIn = vi.fn().mockRejectedValueOnce(ApiError.fromResponse(400, { code: 'PREVIOUS_BASE_REQUIRED', errors: { nextRequiredBaseNumber: '1' } })).mockResolvedValue(receipt('b2'))
  const { queue, exec } = make({ checkIn })
  await queue.enqueueCheckIn({ id: 'old', gameId: 'g', baseId: 'b2', proof: nfc('old') })
  await queue.sync()
  await queue.enqueueCheckIn({ id: 'fresh', gameId: 'g', baseId: 'b2', proof: nfc('new') })
  await queue.enqueueSubmission({ id: 'answer', gameId: 'g', baseId: 'b2', challengeId: 'c2', answer: 'yes' })
  await queue.sync()
  expect(exec.submit).toHaveBeenCalledTimes(1)
  expect(await queue.list()).toEqual([])
})
