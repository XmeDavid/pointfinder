import { describe, expect, it } from 'vitest'
import { readinessTargets, type ReadinessCode } from '@/lib/api/readiness'
import { readinessSteps } from './readinessSteps'

const check = (code: ReadinessCode) => ({ label: code, passed: false, issue: { code, entityId: 'x', params: {} } })
const full = { bases: 3, challenges: 3, teams: 2, tags: 1 }
const states = (steps: ReturnType<typeof readinessSteps>) => Object.fromEntries(steps.map((step) => [step.id, step.state]))

describe('readinessSteps', () => {
  it('never calls an empty game nearly ready', () => {
    const steps = readinessSteps([check('noBases'), check('noTeams')], { bases: 0, challenges: 0, teams: 0, tags: 0 })
    expect(states(steps)).toEqual({ places: 'current', challenges: 'todo', teams: 'todo', tags: 'todo', rules: 'todo' })
  })

  it('makes the first unfinished step the next one and keeps later finished steps done', () => {
    const steps = readinessSteps([check('challengeCount'), check('nfcUnlinked')], full)
    expect(states(steps)).toEqual({ places: 'done', challenges: 'current', teams: 'done', tags: 'todo', rules: 'done' })
  })

  it('counts tags as done when no base needs one', () => {
    expect(readinessSteps([], { ...full, tags: 0 })[3]).toMatchObject({ state: 'done', count: 0 })
  })

  it('shows every server finding exactly once, and an unsaved quiz with the challenges', () => {
    const codes = Object.keys(readinessTargets) as ReadinessCode[]
    const steps = readinessSteps([...codes.map(check), { label: 'quiz', quizBaseId: 'b1', passed: false }], full)
    expect(steps.flatMap((step) => step.checks)).toHaveLength(codes.length + 1)
    expect(steps[1].checks.at(-1)?.quizBaseId).toBe('b1')
  })
})
