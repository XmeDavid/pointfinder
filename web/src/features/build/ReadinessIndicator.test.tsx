import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import en from '@pointfinder/i18n/locales/en.json'
import pt from '@pointfinder/i18n/locales/pt.json'
import de from '@pointfinder/i18n/locales/de.json'
import { server } from '@/test/msw/server'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import { readinessKey, type GameReadiness, type ReadinessCode, type ReadinessIssue } from '@/lib/api/readiness'
import ReadinessIndicator from './ReadinessIndicator'

const endpoint = '/api/games/:gameId/readiness'
const ready: GameReadiness = { issues: [], totalRules: 20, legacyNote: false, legacyChoiceNote: false }
const params = { name: 'Oak', start: '2030-01-01T09:00:00Z', required: '3', available: '1', min: '5', max: '200',
  challenge: 'Riddle', challengeId: 'clue', other: 'Pine', otherId: 'b2', team: 'Owls', variable: 'color', teamId: 't1', assignment: 'entity' }
const issue = (code: ReadinessCode): ReadinessIssue => ({ code, entityId: 'entity', params })
function respond(data: Partial<GameReadiness>) {
  server.use(http.get(endpoint, () => HttpResponse.json({ ...ready, ...data })))
}
function Location() { return <output data-testid="path">{useLocation().pathname}</output> }
function renderIndicator(gameStatus = 'setup') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<MemoryRouter><QueryClientProvider client={client}>
    <ReadinessIndicator gameId="game-1" gameStatus={gameStatus} /><Location />
  </QueryClientProvider></MemoryRouter>)
  return client
}
beforeEach(() => { useWorkspaceStore.getState().reset() })
afterEach(() => { onlineManager.setOnline(true) })

it('does not offer launch when the server reports a scheduled start', async () => {
  respond({ issues: [issue('scheduledStart')] })
  renderIndicator()
  expect(await screen.findByTestId('readiness-toggle')).toBeInTheDocument()
  expect(screen.queryByTestId('go-live-btn')).not.toBeInTheDocument()
})

const cases = {
  alreadyLive: ['already live', 'command'], activeGameLimit: ['active-game limit', 'personal'],
  orgLiveLimit: ['Oak has reached', 'org'], scheduledStart: ['scheduled to start', 'retry'],
  noBases: ['first base', 'bases'], nfcUnlinked: ['NFC tag to Oak', 'base'], locationPlan: ['NFC or QR for Oak', 'base'],
  coordinates: ['coordinates for Oak', 'base'], radius: ['between 5 and 200 m', 'base'], overlap: ['Oak and Pine overlap', 'base'],
  noTeams: ['at least one team', 'teams'], challengeCount: ['1 of 3', 'challenges'],
  invalidAssignment: ['conflicting challenge assignment at Oak', 'base'], routeDependency: ['Riddle so an earlier base can unlock Oak', 'route'],
  invalidPin: ['unavailable fixed challenge at Oak', 'base'],
  invalidLink: ['Assignment entity refers', 'assignment'],
  gameVariable: ['missing team values for “color”', 'team'], challengeVariable: ['In Oak, fill in', 'challenge'],
  variableReference: ['“color” for Owls', 'challenge'], locationUnassigned: ['location-bound challenge Oak', 'challenge'],
  assignmentPool: ['receive a challenge at Oak', 'base'],
} satisfies Record<ReadinessCode, [string, string]>

it.each(Object.keys(cases) as ReadinessCode[])('renders the %s server issue and opens its repair action', async code => {
  let reads = 0
  server.use(http.get(endpoint, () => { reads++; return HttpResponse.json({ ...ready, issues: [issue(code)] }) }))
  useWorkspaceStore.getState().setReadinessExpanded(true)
  renderIndicator()
  const button = await screen.findByRole('button', { name: new RegExp(cases[code][0], 'i') })
  // Portuguese and German load on demand at runtime, so check every shipped catalog directly.
  for (const [lang, catalog] of Object.entries({ en, pt, de })) expect((catalog as { readiness: { issues: Record<string, string> } }).readiness.issues[code], lang).toBeTruthy()
  expect(screen.queryByTestId('go-live-btn')).not.toBeInTheDocument()
  await userEvent.click(button)
  const state = useWorkspaceStore.getState()
  const target = cases[code][1]
  switch (target) {
    case 'base': expect(state.selectedBaseId).toBe('entity'); break
    case 'team': expect(state.selectedTeamId).toBe('entity'); break
    case 'challenge': expect(state.selectedChallengeId).toBe('entity'); break
    case 'route': expect(state.selectedChallengeId).toBe('clue'); break
    case 'assignment': expect(await screen.findByRole('dialog')).toHaveTextContent('Assignment entity refers'); break
    case 'command': expect(state.mode).toBe('command'); break
    case 'retry': await waitFor(() => expect(reads).toBeGreaterThan(1)); break
    case 'org': case 'personal':
      expect(screen.getByTestId('path')).toHaveTextContent('/dashboard')
      expect(useWorkspaceContext.getState().active.type).toBe(target); break
    default: expect(state.drawerOpen).toBe(true); expect(state.drawerTab).toBe(target)
  }
})

it('shows only blockers, counts the steps an organizer knows, and remembers expansion', async () => {
  respond({ issues: [issue('nfcUnlinked'), { ...issue('nfcUnlinked'), entityId: 'other' }, issue('noTeams')] })
  renderIndicator()
  await waitFor(() => expect(screen.getByTestId('readiness-count')).toHaveTextContent('3 of 5 steps done'))
  await userEvent.click(screen.getByTestId('readiness-toggle'))
  expect(screen.getAllByTestId('check-fail')).toHaveLength(3)
  expect(useWorkspaceStore.getState().readinessExpanded).toBe(true)
  expect(screen.queryByTestId('check-pass')).not.toBeInTheDocument()
})

it('opens the list a step stands for', async () => {
  respond({ issues: [issue('noTeams')] })
  useWorkspaceStore.getState().setReadinessExpanded(true)
  renderIndicator()
  await userEvent.click(await screen.findByRole('button', { name: 'Teams' }))
  expect(useWorkspaceStore.getState()).toMatchObject({ drawerOpen: true, drawerTab: 'teams' })
  await userEvent.click(screen.getByRole('button', { name: 'Rules and route' }))
  expect(useWorkspaceStore.getState().settingsPanelOpen).toBe(true)
})

it('folds a long list of findings of one step', async () => {
  respond({ issues: Array.from({ length: 5 }, (_, n) => ({ ...issue('nfcUnlinked'), entityId: `b${n}` })) })
  useWorkspaceStore.getState().setReadinessExpanded(true)
  renderIndicator()
  expect(await screen.findAllByTestId('check-fail')).toHaveLength(3)
  await userEvent.click(screen.getByRole('button', { name: 'Show 2 more' }))
  expect(screen.getAllByTestId('check-fail')).toHaveLength(5)
})

it('shows compatibility notices without blocking a ready game', async () => {
  respond({ legacyNote: true, legacyChoiceNote: true })
  renderIndicator()
  expect(await screen.findByTestId('go-live-btn')).toBeEnabled()
  expect(screen.getByTestId('readiness-legacy-note')).toBeInTheDocument()
  expect(screen.getByTestId('readiness-legacy-choice-note')).toBeInTheDocument()
  expect(screen.queryByTestId('readiness-toggle')).not.toBeInTheDocument()
})

it('removes a broken assignment only after explicit confirmation and rechecks', async () => {
  let removed = false
  server.use(http.get(endpoint, () => HttpResponse.json({ ...ready, issues: removed ? [] : [issue('invalidLink')] })),
    http.delete('/api/games/game-1/assignments/entity', () => { removed = true; return new HttpResponse(null, { status: 204 }) }))
  useWorkspaceStore.getState().setReadinessExpanded(true)
  renderIndicator()
  await userEvent.click(await screen.findByTestId('check-fail'))
  await userEvent.click(await screen.findByTestId('cancel-action-btn'))
  expect(removed).toBe(false)
  await userEvent.click(screen.getByTestId('check-fail'))
  await userEvent.click(await screen.findByTestId('confirm-action-btn'))
  expect(await screen.findByTestId('go-live-btn')).toBeEnabled()
  expect(removed).toBe(true)
})

it('never launches from a pending, offline or invalidated result', async () => {
  let complete!: () => void
  const delayed = new Promise<void>(resolve => { complete = resolve })
  server.use(http.get(endpoint, async () => { await delayed; return HttpResponse.json(ready) }))
  const client = renderIndicator()
  expect(await screen.findByTestId('readiness-loading')).toBeInTheDocument()
  expect(screen.queryByTestId('go-live-btn')).not.toBeInTheDocument()
  complete()
  expect(await screen.findByTestId('go-live-btn')).toBeEnabled()
  act(() => onlineManager.setOnline(false))
  expect(await screen.findByTestId('readiness-stale')).toBeInTheDocument()
  expect(screen.queryByTestId('go-live-btn')).not.toBeInTheDocument()
  act(() => onlineManager.setOnline(true))
  await screen.findByTestId('go-live-btn')
  let repair!: () => void
  const pending = new Promise<void>(resolve => { repair = resolve })
  server.use(http.get(endpoint, async () => { await pending; return HttpResponse.json({ ...ready, issues: [issue('noTeams')] }) }))
  act(() => { void client.invalidateQueries({ queryKey: readinessKey('game-1') }) })
  expect(await screen.findByTestId('readiness-stale')).toBeInTheDocument()
  expect(screen.queryByTestId('go-live-btn')).not.toBeInTheDocument()
  repair()
  expect(await screen.findByTestId('readiness-toggle')).toBeEnabled()
})

it('opens the live view even when an editor replaced the checklist while launching', async () => {
  respond({})
  let started!: () => void
  const live = new Promise<void>(resolve => { started = resolve })
  let asked = false
  server.use(http.get('/api/games/game-1/quizzes/drafts', () => HttpResponse.json([])),
    http.patch('/api/games/game-1/status', async () => { asked = true; await live; return HttpResponse.json({ id: 'game-1', status: 'live' }) }))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { unmount } = render(<MemoryRouter><QueryClientProvider client={client}><ReadinessIndicator gameId="game-1" gameStatus="setup" /></QueryClientProvider></MemoryRouter>)
  await userEvent.click(await screen.findByTestId('go-live-btn'))
  await waitFor(() => expect(asked).toBe(true))
  unmount()
  expect(useWorkspaceStore.getState().mode).toBe('build')
  started()
  await waitFor(() => expect(useWorkspaceStore.getState().mode).toBe('command'))
})

it.each(['unavailable', 'unrecognized'])('fails closed and retries an %s readiness response', async variant => {
  server.use(http.get(endpoint, () => variant === 'unavailable' ? new HttpResponse(null, { status: 503 })
    : HttpResponse.json({ ...ready, issues: [{ code: 'newRule', params: {} }] })))
  renderIndicator()
  expect(await screen.findByRole('alert')).toHaveTextContent('Readiness could not be checked')
  expect(screen.queryByTestId('go-live-btn')).not.toBeInTheDocument()
  respond(ready)
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByTestId('go-live-btn')).toBeEnabled()
})

it('does not fetch or show setup readiness for a live game', () => {
  const client = renderIndicator('live')
  expect(screen.queryByTestId('readiness-indicator')).not.toBeInTheDocument()
  expect(client.getQueryState(readinessKey('game-1'))).toBeUndefined()
})

describe('launch transition', () => {
  it('goes live through the server and only then switches to command mode', async () => {
    const user = userEvent.setup()
    let statusBody: Record<string, unknown> = {}
    server.use(
      http.patch('/api/games/:gameId/status', async ({ request }) => {
        statusBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json({ id: 'game-1', status: 'live' })
      }),
    )
    renderIndicator()

    await user.click(await screen.findByTestId('go-live-btn'))

    await waitFor(() => expect(statusBody.status).toBe('live'))
    await waitFor(() => expect(useWorkspaceStore.getState().mode).toBe('command'))
  })

  it('keeps the game in setup and shows what the server said when the launch fails, then lets the operator retry', async () => {
    const user = userEvent.setup()
    let launches = 0
    server.use(
      http.patch('/api/games/:gameId/status', () => {
        launches += 1
        if (launches === 1) {
          return HttpResponse.json({ message: 'Game changed; check setup again' }, { status: 409 })
        }
        return HttpResponse.json({ id: 'game-1', status: 'live' })
      }),
    )
    renderIndicator()

    await user.click(await screen.findByTestId('go-live-btn'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Game changed; check setup again')
    expect(useWorkspaceStore.getState().mode).toBe('build')

    await user.click(await screen.findByTestId('go-live-btn'))
    await waitFor(() => expect(useWorkspaceStore.getState().mode).toBe('command'))
    expect(launches).toBe(2)
  })

})
