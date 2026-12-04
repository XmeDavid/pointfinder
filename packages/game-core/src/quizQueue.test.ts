import { describe, expect, it, vi } from 'vitest'
import { ApiError, type QuizReceipt } from '@pointfinder/api'
import { MemoryQueueStore, OfflineQueue } from './queue'

const attempt = { runId: 'run', revisionId: 'rev', expectedSlotVersion: 1, answers: [{ questionId: 'q', selectedOptionIds: ['a'] }] }
const input = { id: 'key', gameId: 'game', baseId: 'base', challengeId: 'host', teamId: 'team', playerId: 'alice', quizAttempt: attempt }
const receipt: QuizReceipt = { baseId: 'base', runId: 'run', revisionId: 'rev', slotVersionUsed: 1, attemptId: 'attempt', outcome: 'duplicate', duplicate: true, completionSubmissionId: null }

function setup() {
  let owner = 'alice', now = 1_000
  const store = new MemoryQueueStore()
  const executor = { checkIn: vi.fn(), submit: vi.fn(), finalizeQuiz: vi.fn().mockResolvedValue(receipt) }
  const open = () => new OfflineQueue({ store, executor, owner: () => owner, teamId: () => 'team', now: () => now })
  return { open, executor, tick: () => { now += 2_000 }, switchOwner: (next: string) => { owner = next } }
}

describe('durable quiz finalization', () => {
  it('waits for route validation and never stages a quiz as media', async () => {
    const { open, executor } = setup(), queue = open()
    const proof = { type: 'nfc' as const, token: 'tag' }
    const visit = await queue.enqueueCheckIn({ id: 'visit', gameId: input.gameId, baseId: input.baseId, proof }, true)
    await queue.enqueueQuiz(input)
    await expect(queue.enqueueSubmission({ id: input.id, gameId: input.gameId, baseId: input.baseId, challengeId: input.challengeId, answer: 'note' }, true)).rejects.toThrow('quiz final')
    await queue.sync()
    expect(executor.checkIn).not.toHaveBeenCalled()
    expect(executor.finalizeQuiz).not.toHaveBeenCalled()
    executor.checkIn.mockResolvedValue({ baseId: input.baseId, checkInId: visit.id, checkedInAt: '2026-12-04T12:00:00Z' })
    expect(await queue.releaseRouteIntake(visit.id, [], proof)).toBe(true)
    await queue.sync()
    expect(executor.checkIn).toHaveBeenCalledTimes(1)
    expect(executor.finalizeQuiz).toHaveBeenCalledTimes(1)
    expect(executor.submit).not.toHaveBeenCalled()
  })

  it('compares the frozen payload both before and after acknowledgement without retaining acknowledged picks', async () => {
    const { open, executor } = setup()
    const changed = { ...input, quizAttempt: { ...attempt, answers: [{ questionId: 'q', selectedOptionIds: ['b'] }] } }
    await Promise.all([open().enqueueQuiz(input), open().enqueueQuiz(input)])
    await expect(open().enqueueQuiz(changed)).rejects.toThrow('different final')
    await open().sync()
    await open().enqueueQuiz(input)
    await expect(open().enqueueQuiz(changed)).rejects.toThrow('different final')
    expect(executor.finalizeQuiz).toHaveBeenCalledTimes(1)
    const { receipts } = await open().view('game')
    expect(receipts).toHaveLength(1)
    expect(receipts[0]).not.toHaveProperty('quizAttempt')
  })

  it('waits for check-in and replays the same frozen key and answers after a timeout and restart', async () => {
    const { open, executor, tick } = setup()
    const queue = open()
    executor.checkIn.mockRejectedValueOnce(ApiError.network(null)).mockResolvedValue({ baseId: 'base', checkInId: 'visit', checkedInAt: '2026-12-02T12:00:00Z' })
    executor.finalizeQuiz.mockRejectedValueOnce(ApiError.network(null))
    await queue.enqueueCheckIn({ gameId: 'game', baseId: 'base', id: 'visit', proof: { type: 'nfc', token: 'tag' } })
    await queue.enqueueQuiz(input)
    await queue.sync()
    expect(executor.finalizeQuiz).not.toHaveBeenCalled()
    tick(); await queue.sync(); tick(); await open().sync()
    for (const [sent] of executor.finalizeQuiz.mock.calls) expect(sent).toMatchObject(input)
    expect(executor.finalizeQuiz).toHaveBeenCalledTimes(2)
    expect(executor.submit).not.toHaveBeenCalled()
    await open().enqueueQuiz(input)
    expect(await queue.list()).toEqual([])
    expect((await queue.view('game')).receipts).toContainEqual(expect.objectContaining({ id: 'key', quizReceipt: receipt }))
  })

  it('retains a terminal conflict without automatically replaying it', async () => {
    const { open, executor, tick } = setup(), queue = open()
    executor.finalizeQuiz.mockRejectedValue(new ApiError({ status: 409, code: 'QUIZ_RUN_STALE', message: 'Ended run' }))
    await queue.enqueueQuiz(input); await queue.sync(); tick(); await open().sync()
    expect(executor.finalizeQuiz).toHaveBeenCalledTimes(1)
    expect(await queue.list()).toMatchObject([{ id: 'key', state: 'failed', lastErrorCode: 'QUIZ_RUN_STALE', quizAttempt: attempt }])
  })

  it('does not promote a delayed answer into a retry granted after the first team attempt failed', async () => {
    const first = setup(), late = setup()
    let issuedSlot = 1
    const finalize = vi.fn(async (sent: typeof input) => {
      const duplicate = sent.quizAttempt.expectedSlotVersion !== issuedSlot
      return { ...receipt, slotVersionUsed: sent.quizAttempt.expectedSlotVersion, outcome: duplicate ? 'duplicate' : 'failed', duplicate }
    })
    first.executor.finalizeQuiz.mockImplementation(finalize); late.executor.finalizeQuiz.mockImplementation(finalize)
    await late.open().enqueueQuiz(input)
    await first.open().enqueueQuiz({ ...input, id: 'first-key' }); await first.open().sync()
    expect((await first.open().view('game')).receipts[0]).toMatchObject({ quizReceipt: { outcome: 'failed' } })
    issuedSlot = 3
    await late.open().sync()
    expect((await late.open().view('game')).receipts[0]).toMatchObject({ quizReceipt: { outcome: 'duplicate', slotVersionUsed: 1 } })
    await expect(late.open().enqueueQuiz({ ...input, quizAttempt: { ...attempt, expectedSlotVersion: issuedSlot } })).rejects.toThrow()
  })

  it.each([{ runId: 'another-run' }, { revisionId: 'another-revision' }, { slotVersionUsed: 3 }, { duplicate: false }])('retains the frozen action instead of accepting a mismatched receipt %o', async mismatch => {
    const { open, executor } = setup(), queue = open()
    executor.finalizeQuiz.mockResolvedValue({ ...receipt, ...mismatch })
    await queue.enqueueQuiz(input)
    expect((await queue.sync()).outcomes[0]?.result).toBe('retry_later')
    expect((await open().view('game')).receipts).toEqual([])
    expect(await open().list()).toMatchObject([{ id: 'key', quizAttempt: attempt }])
  })

  it('stops on 401 and never dispatches the old owner’s action under a new session', async () => {
    const { open, executor, switchOwner } = setup(), queue = open()
    executor.finalizeQuiz.mockRejectedValueOnce(new ApiError({ status: 401, message: 'Sign in' }))
    await queue.enqueueQuiz(input)
    expect((await queue.sync()).authRequired).toBe(true)
    switchOwner('bob'); await queue.sync()
    expect(executor.finalizeQuiz).toHaveBeenCalledTimes(1)
    await expect(queue.enqueueQuiz(input)).rejects.toMatchObject({ status: 401 })
    switchOwner('alice'); await queue.sync(); expect(await queue.list()).toEqual([])
  })
})
