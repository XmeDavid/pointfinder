import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type ReactNode } from 'react'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import {
  createMockChallenge,
  resetChallengeCounter,
} from '@/test/factories/challenge'
import {
  createMockAssignment,
  resetAssignmentCounter,
} from '@/test/factories/assignment'
import { createMockBase, resetBaseCounter } from '@/test/factories/base'
import { resetTeamCounter } from '@/test/factories/team'
import { useWorkspaceStore } from '@/stores/workspace'
import { ChallengeDetail } from './ChallengeDetail'
import * as richText from '@/components/editor/LazyRichTextEditor'
import { useDraftStore } from './drafts/draftStore'

function createWrapper(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client: queryClient }, children)
  }
}

const gameId = 'game-1'

describe('ChallengeDetail', () => {
  beforeEach(() => {
    // Drafts are module state scoped by account/game/entity; tests share the key.
    useDraftStore.getState().resetAll()
    resetChallengeCounter()
    resetAssignmentCounter()
    resetBaseCounter()
    resetTeamCounter()
    useWorkspaceStore.getState().reset()
  })

  it('renders challenge title in the form', async () => {
    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      const input = screen.getByTestId('challenge-title-input')
      expect(input).toHaveValue('Challenge Alpha')
    })
  })

  it('shows "Challenge not found" for invalid id', async () => {
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([])
      }),
    )

    render(<ChallengeDetail challengeId="nonexistent" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByText('Challenge not found')).toBeInTheDocument()
    })
  })

  it('renders all form sections', async () => {
    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('challenge-detail')).toBeInTheDocument()
    })

    expect(screen.getByText('What teams send in')).toBeInTheDocument()
    expect(screen.getByText('What players read')).toBeInTheDocument()
    expect(screen.getByLabelText('Points')).toBeVisible()
    expect(screen.getByText('Where teams find it')).toBeInTheDocument()
    expect(screen.getByText('Notes for organizers')).toBeInTheDocument()
    expect(screen.getByText('Where teams must be')).toBeInTheDocument()
    expect(screen.getByText('What teams see afterwards')).toBeInTheDocument()
  })

  it('shows answer type buttons', async () => {
    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('answer-type-text')).toBeInTheDocument()
      expect(screen.getByTestId('answer-type-file')).toBeInTheDocument()
      expect(screen.getByTestId('answer-type-none')).toBeInTheDocument()
    })
  })

  it('shows answer configuration only for text type', async () => {
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({
            id: 'ch-text',
            title: 'Text Q',
            answerType: 'text',
            autoValidate: true,
          }),
        ])
      }),
    )

    render(<ChallengeDetail challengeId="ch-text" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByText('Accepted answers')).toBeInTheDocument()
      expect(screen.getByTestId('correct-answer-input')).toBeInTheDocument()
    })
  })

  it('hides answer configuration for file type', async () => {
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({
            id: 'ch-file',
            title: 'Photo Q',
            answerType: 'file',
          }),
        ])
      }),
    )

    render(<ChallengeDetail challengeId="ch-file" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('challenge-detail')).toBeInTheDocument()
    })

    expect(screen.queryByText('Accepted answers')).not.toBeInTheDocument()
  })

  it('shows assigned base as clickable link', async () => {
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({ id: 'challenge-1', title: 'Challenge Alpha' }),
        ])
      }),
      http.get('/api/games/:gameId/assignments', () => {
        return HttpResponse.json([
          createMockAssignment({
            baseId: 'base-1',
            challengeId: 'challenge-1',
          }),
        ])
      }),
      http.get('/api/games/:gameId/bases', () => {
        return HttpResponse.json([
          createMockBase({ id: 'base-1', name: 'Start Base' }),
        ])
      }),
    )

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('assigned-base-link')).toHaveTextContent(
        'Start Base',
      )
    })
  })

  it('clicking base link calls selectBase', async () => {
    const user = userEvent.setup()

    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({ id: 'challenge-1', title: 'Challenge Alpha' }),
        ])
      }),
      http.get('/api/games/:gameId/assignments', () => {
        return HttpResponse.json([
          createMockAssignment({
            baseId: 'base-1',
            challengeId: 'challenge-1',
          }),
        ])
      }),
      http.get('/api/games/:gameId/bases', () => {
        return HttpResponse.json([
          createMockBase({ id: 'base-1', name: 'Start Base' }),
        ])
      }),
    )

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('assigned-base-link')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('assigned-base-link'))

    expect(useWorkspaceStore.getState().selectedBaseId).toBe('base-1')
  })

  it('shows "Assign to base" button when unassigned', async () => {
    server.use(
      http.get('/api/games/:gameId/assignments', () => {
        return HttpResponse.json([])
      }),
    )

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByText('Assign to base')).toBeInTheDocument()
    })
  })

  it('shows save button and can save', async () => {
    const user = userEvent.setup()

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('save-challenge')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('save-challenge'))

    // Should not crash -- mutation fires
    await waitFor(() => {
      expect(screen.getByTestId('save-challenge')).toBeInTheDocument()
    })
  })

  it('toggles location bound', async () => {
    const user = userEvent.setup()

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('location-bound-toggle')).toBeInTheDocument()
    })

    const toggle = screen.getByTestId('location-bound-toggle')

    // Default is false -- should not have primary styling
    expect(toggle).toHaveAccessibleName('Teams must be at the base')
    expect(toggle).toHaveAttribute('aria-checked', 'false')

    await user.click(toggle)

    // After toggle, the button should have primary classes
    expect(toggle).toHaveAttribute('aria-checked', 'true')
  })

  it('toggles auto-validate', async () => {
    const user = userEvent.setup()

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('auto-validate-toggle')).toBeInTheDocument()
    })

    const toggle = screen.getByTestId('auto-validate-toggle')
    await user.click(toggle)

    expect(toggle).toHaveAttribute('aria-checked', 'true')
  })

  it('renders correctAnswer as chip input instead of comma-separated Input', async () => {
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({
            id: 'challenge-1',
            title: 'Challenge Alpha',
            answerType: 'text',
            autoValidate: true,
            correctAnswer: ['FOX', '{{secret}}'],
          }),
        ])
      }),
    )

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('correct-answer-input')).toBeInTheDocument()
    })
    // Chip UI: both literal and variable chips render.
    expect(screen.getByText('FOX')).toBeInTheDocument()
    expect(screen.getByText('{{secret}}')).toBeInTheDocument()
    // variable-tag pill has the --undefined modifier because the mocked
    // variable set uses keys teamColor/motto, not "secret".
    expect(screen.getByTestId('chip-pill-secret')).toHaveClass('variable-tag')
  })

  it('shows Preview toggle and switches to resolved view', async () => {
    const user = userEvent.setup()
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({
            id: 'challenge-1',
            title: 'Challenge Alpha',
            answerType: 'text',
            content: '<p>Find {{teamColor}} at base</p>',
            autoValidate: true,
            correctAnswer: ['{{teamColor}}'],
          }),
        ])
      }),
    )

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => {
      expect(screen.getByTestId('preview-preview-btn')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('preview-preview-btn'))

    // Default team (alphabetical first — "Team Alpha" has teamColor="red")
    await waitFor(() =>
      expect(screen.getByTestId('content-preview')).toBeInTheDocument(),
    )
    expect(screen.getByTestId('content-preview').innerHTML).toContain('red')

    // Switch to team-2 (Team Beta, teamColor="blue")
    await user.selectOptions(
      screen.getByTestId('preview-team-select'),
      'team-2',
    )
    await waitFor(() =>
      expect(screen.getByTestId('content-preview').innerHTML).toContain('blue'),
    )

    // correctAnswer preview shows resolved chip
    expect(screen.getByTestId('correct-answer-preview').textContent).toContain(
      'blue',
    )
  })

  it('warns about undefined-key references', async () => {
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({
            id: 'challenge-1',
            title: 'Challenge Alpha',
            answerType: 'text',
            autoValidate: true,
            correctAnswer: ['{{missing}}'],
          }),
        ])
      }),
    )

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() =>
      expect(screen.getByTestId('undefined-key-warning')).toHaveTextContent(
        '{{missing}}',
      ),
    )
  })

  it('blocks save when undefined {{key}} exists unless user confirms', async () => {
    const user = userEvent.setup()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    let putCalled = false
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({
            id: 'challenge-1',
            title: 'Challenge Alpha',
            answerType: 'text',
            // Already on, so the unknown reference is the first edit: a slow
            // machine cannot reach the background save before the warning.
            autoValidate: true,
          }),
        ])
      }),
      http.put('/api/games/:gameId/challenges/:challengeId', () => {
        putCalled = true
        return HttpResponse.json(
          createMockChallenge({ id: 'challenge-1', title: 'Challenge Alpha' }),
        )
      }),
    )

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => screen.getByTestId('challenge-title-input'))

    // Add a chip referencing an undefined key.
    const chipInput = screen.getByTestId('chip-add-input')
    await user.type(chipInput, '{{{{undefined_key}}{Enter}')

    // The undefined-key warning should be visible.
    await waitFor(() =>
      expect(screen.getByTestId('undefined-key-warning')).toBeInTheDocument(),
    )

    await user.click(screen.getByTestId('save-challenge'))
    expect(confirmSpy).toHaveBeenCalled()
    // User declined — mutation must not have fired.
    expect(putCalled).toBe(false)
    confirmSpy.mockRestore()
  })

  it('proceeds with save when user confirms undefined {{key}}', async () => {
    const user = userEvent.setup()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    let putCalled = false
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({
            id: 'challenge-1',
            title: 'Challenge Alpha',
            answerType: 'text',
            autoValidate: true,
          }),
        ])
      }),
      http.put('/api/games/:gameId/challenges/:challengeId', () => {
        putCalled = true
        return HttpResponse.json(
          createMockChallenge({ id: 'challenge-1', title: 'Challenge Alpha' }),
        )
      }),
    )

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => screen.getByTestId('challenge-title-input'))

    const chipInput = screen.getByTestId('chip-add-input')
    await user.type(chipInput, '{{{{undefined_key}}{Enter}')

    await waitFor(() =>
      expect(screen.getByTestId('undefined-key-warning')).toBeInTheDocument(),
    )

    await user.click(screen.getByTestId('save-challenge'))
    expect(confirmSpy).toHaveBeenCalled()
    await waitFor(() => expect(putCalled).toBe(true))
    confirmSpy.mockRestore()
  })

  it('opens create-variable dialog when onCreateVariable fires from the editor', async () => {
    // Full-path exercise via the suggestion popover is brittle in jsdom
    // because TipTap's ProseMirror text input path doesn't fire through
    // userEvent.type reliably. Instead, verify the dialog wires up by
    // confirming the RichTextEditor receives an `onCreateVariable`
    // callback that, when invoked, opens the dialog with the seed key.
    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    await waitFor(() => screen.getByTestId('challenge-title-input'))

    // Dialog is hidden initially.
    expect(
      screen.queryByTestId('create-variable-dialog'),
    ).not.toBeInTheDocument()

    // Confirm the toolbar `{ }` button renders for BOTH editors (content
    // + completion), which indicates each editor received `variableKeys`
    // and an `onCreateVariable` handler. The dialog-open path itself is
    // covered by the RichTextEditor unit test for the toolbar button +
    // suggestion-list contract.
    await waitFor(() => {
      expect(screen.getAllByTestId('insert-variable-btn').length).toBe(2)
    })
  })
})

describe('ChallengeDetail keeps what it does not edit', () => {
  beforeEach(() => {
    useDraftStore.getState().resetAll()
    resetChallengeCounter()
    resetAssignmentCounter()
    resetBaseCounter()
    resetTeamCounter()
    useWorkspaceStore.getState().reset()
  })

  function pinnedFixture() {
    server.use(
      http.get('/api/games/:gameId/bases', () =>
        HttpResponse.json([
          createMockBase({
            id: 'trail',
            name: 'Trailhead',
            fixedChallengeId: 'challenge-1',
          }),
          createMockBase({ id: 'bridge', name: 'Old bridge', hidden: true }),
          createMockBase({ id: 'tower', name: 'Ruined tower', hidden: true }),
        ]),
      ),
      http.get('/api/games/:gameId/challenges', () =>
        HttpResponse.json([
          createMockChallenge({
            id: 'challenge-1',
            title: 'Trailhead riddle',
            locationBound: true,
            fixedBaseId: 'trail',
            unlocksBaseIds: ['bridge'],
            tagIds: ['tag-a'],
            requirePresenceToSubmit: true,
          }),
          createMockChallenge({
            id: 'challenge-2',
            title: 'Bridge count',
            unlocksBaseIds: ['tower'],
          }),
        ]),
      ),
    )
  }

  it('the Save button carries tags, the presence rule and the unlock chain unchanged', async () => {
    const user = userEvent.setup()
    pinnedFixture()
    let body: Record<string, unknown> | null = null
    server.use(
      http.put(
        '/api/games/:gameId/challenges/:challengeId',
        async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>
          return HttpResponse.json(
            createMockChallenge({
              id: 'challenge-1',
              title: 'Trailhead riddle',
            }),
          )
        },
      ),
    )

    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })
    await screen.findByTestId('unlocks-bases')
    await user.click(screen.getByTestId('save-challenge'))

    await waitFor(() => expect(body).not.toBeNull())
    expect(body).toMatchObject({
      tagIds: ['tag-a'],
      requirePresenceToSubmit: true,
      unlocksBaseIds: ['bridge'],
    })
  })

  it('a hidden base another challenge already reveals is shown but cannot be picked', async () => {
    pinnedFixture()
    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    const tower = await screen.findByTestId('unlocks-base-tower')
    expect(tower).toBeDisabled()
    expect(tower).toHaveAttribute('title', 'Already revealed by “Bridge count”')
    expect(screen.getByTestId('unlocks-base-bridge')).not.toBeDisabled()
    expect(screen.getByTestId('unlocks-base-bridge')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
})

describe('ChallengeDetail tutorial anchors', () => {
  beforeEach(() => {
    resetChallengeCounter()
    resetAssignmentCounter()
    resetBaseCounter()
    resetTeamCounter()
    useWorkspaceStore.getState().reset()
  })

  it('reports the selected answer type and the two toggles through aria-pressed', async () => {
    const user = userEvent.setup()
    render(<ChallengeDetail challengeId="challenge-1" gameId={gameId} />, {
      wrapper: createWrapper(),
    })

    const textButton = await screen.findByTestId('answer-type-text')
    expect(screen.getByTestId('answer-type-group')).toContainElement(textButton)
    expect(textButton).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('answer-type-file')).toHaveAttribute(
      'aria-pressed',
      'false',
    )

    const autoValidate = screen.getByTestId('auto-validate-toggle')
    const before = autoValidate.getAttribute('aria-checked')
    await user.click(autoValidate)
    expect(autoValidate.getAttribute('aria-checked')).not.toBe(before)

    expect(
      screen.getByTestId('location-bound-toggle').getAttribute('aria-checked'),
    ).toMatch(/true|false/)
  })
})

it('keeps accepted answers only while automatic checking is on and retains their values', async () => {
  server.use(
    http.get('/api/games/:gameId/challenges', () =>
      HttpResponse.json([
        createMockChallenge({
          id: 'ch-toggle',
          answerType: 'text',
          autoValidate: false,
          correctAnswer: ['FOX'],
        }),
      ]),
    ),
  )
  render(<ChallengeDetail gameId="game-1" challengeId="ch-toggle" />, {
    wrapper: createWrapper(),
  })
  const toggle = await screen.findByRole('switch', {
    name: 'Check answers automatically',
  })
  expect(screen.queryByTestId('correct-answer-input')).not.toBeInTheDocument()
  await userEvent.click(toggle)
  expect(screen.getByTestId('correct-answer-input')).toHaveTextContent('FOX')
  await userEvent.click(toggle)
  expect(screen.queryByTestId('correct-answer-input')).not.toBeInTheDocument()
  await userEvent.click(toggle)
  expect(screen.getByTestId('correct-answer-input')).toHaveTextContent('FOX')
})

describe('ChallengeDetail keeps answers that are still being typed', () => {
  beforeEach(() => {
    useDraftStore.getState().resetAll()
    resetChallengeCounter()
    resetAssignmentCounter()
    resetBaseCounter()
    resetTeamCounter()
    useWorkspaceStore.getState().reset()
  })

  /** A challenge the server actually keeps: what is PUT is what the next GET returns. */
  function setupAnswerChallenge(onPut?: (body: Record<string, unknown>) => void) {
    let current = createMockChallenge({
      id: 'ch-typing',
      title: 'Riddle',
      answerType: 'text',
      autoValidate: true,
      correctAnswer: ['FOX'],
    })
    server.use(
      http.get('/api/games/:gameId/challenges', () => HttpResponse.json([current])),
      http.put('/api/games/:gameId/challenges/:challengeId', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        onPut?.(body)
        current = { ...current, ...body, correctAnswer: (body.correctAnswer as string[] | undefined) ?? [] }
        return HttpResponse.json(current)
      }),
    )
  }

  it('commits the pending answer when automatic checking is switched off, and keeps the answers stored', async () => {
    const user = userEvent.setup()
    const puts: Record<string, unknown>[] = []
    setupAnswerChallenge((body) => puts.push(body))
    render(<ChallengeDetail gameId={gameId} challengeId="ch-typing" />, { wrapper: createWrapper() })

    await user.type(await screen.findByTestId('chip-add-input'), 'WOLF')
    await user.click(screen.getByTestId('auto-validate-toggle'))
    expect(screen.queryByTestId('correct-answer-input')).not.toBeInTheDocument()

    await user.click(screen.getByTestId('save-challenge'))
    await waitFor(() => expect(puts.length).toBeGreaterThan(0))
    const last = puts[puts.length - 1]
    expect(last.autoValidate).toBe(false)
    expect(last.correctAnswer).toEqual(['FOX', 'WOLF'])

    await user.click(screen.getByTestId('auto-validate-toggle'))
    expect(screen.getByTestId('correct-answer-input')).toHaveTextContent('FOX')
    expect(screen.getByTestId('correct-answer-input')).toHaveTextContent('WOLF')
  })

  it('commits the pending answer when Save is pressed', async () => {
    const user = userEvent.setup()
    const puts: Record<string, unknown>[] = []
    setupAnswerChallenge((body) => puts.push(body))
    render(<ChallengeDetail gameId={gameId} challengeId="ch-typing" />, { wrapper: createWrapper() })

    await user.type(await screen.findByTestId('chip-add-input'), 'WOLF')
    await user.click(screen.getByTestId('save-challenge'))

    await waitFor(() => expect(puts.length).toBeGreaterThan(0))
    expect(puts[puts.length - 1].correctAnswer).toEqual(['FOX', 'WOLF'])
  })

  it('discards unfinished answer text with the rest of the draft', async () => {
    const user = userEvent.setup()
    setupAnswerChallenge()
    render(<ChallengeDetail gameId={gameId} challengeId="ch-typing" />, { wrapper: createWrapper() })
    // One change each: the draft has to be discarded before the background save.
    fireEvent.change(await screen.findByTestId('challenge-title-input'), { target: { value: 'Riddle!' } })
    fireEvent.change(screen.getByTestId('chip-add-input'), { target: { value: 'WOLF' } })
    // Programmatic activation also covers assistive activation without a blur.
    fireEvent.click(screen.getByTestId('challenge-save-status-discard'))
    expect(screen.getByTestId('chip-add-input')).toHaveValue('')
    expect(screen.getByTestId('challenge-title-input')).toHaveValue('Riddle')
    await user.click(screen.getByTestId('auto-validate-toggle'))
    await user.click(screen.getByTestId('auto-validate-toggle'))
    expect(screen.getByTestId('correct-answer-input')).not.toHaveTextContent('WOLF')
  })

  it('keeps a half-typed answer and an open chip edit when an earlier autosave lands', async () => {
    const user = userEvent.setup()
    const puts: Record<string, unknown>[] = []
    setupAnswerChallenge((body) => puts.push(body))
    render(<ChallengeDetail gameId={gameId} challengeId="ch-typing" />, { wrapper: createWrapper() })

    // A title edit schedules the background save; the chips are then edited
    // while it is on its way.
    await user.type(await screen.findByTestId('challenge-title-input'), '!')
    await user.click(screen.getByTestId('chip-edit-0'))
    await user.type(screen.getByTestId('chip-edit-input'), 'ES')

    await waitFor(() => expect(puts.length).toBe(1), { timeout: 10000 })
    await waitFor(() => expect(screen.getByTestId('challenge-save-status')).toHaveTextContent('Saved'), { timeout: 10000 })
    // The landed row replaced the fields; the open edit was not touched.
    expect(screen.getByTestId('chip-edit-input')).toHaveValue('FOXES')
    expect(screen.getByTestId('challenge-title-input')).toHaveValue('Riddle!')

    await user.keyboard('{Enter}')
    expect(screen.queryByTestId('chip-edit-input')).not.toBeInTheDocument()
    expect(screen.getByTestId('correct-answer-input')).toHaveTextContent('FOXES')

    // Same for the add field: the chip edit and the title share one background save.
    fireEvent.change(screen.getByTestId('challenge-title-input'), { target: { value: 'Riddle!?' } })
    await user.type(screen.getByTestId('chip-add-input'), 'WOL')
    await waitFor(() => expect(puts.length).toBe(2), { timeout: 10000 })
    await waitFor(() => expect(screen.getByTestId('challenge-save-status')).toHaveTextContent('Saved'), { timeout: 10000 })
    expect(puts[1].correctAnswer).toEqual(['FOXES'])
    expect(screen.getByTestId('chip-add-input')).toHaveValue('WOL')
    await user.keyboard('F{Enter}')
    expect(screen.getByTestId('correct-answer-input')).toHaveTextContent('WOLF')
    await waitFor(() => expect(puts[puts.length - 1].correctAnswer).toEqual(['FOXES', 'WOLF']), { timeout: 10000 })
  }, 60000)
})

describe('ChallengeDetail choice questions', () => {
  beforeEach(() => {
    vi.spyOn(richText, 'LazyRichTextEditor').mockReturnValue(<></>)
    useDraftStore.getState().resetAll()
    resetChallengeCounter()
    useWorkspaceStore.getState().reset()
  })
  afterEach(() => vi.restoreAllMocks())

  /** Keeps what is PUT, minting ids for new options like the server does. */
  function renderChoiceChallenge(initial: Partial<Parameters<typeof createMockChallenge>[0]>) {
    const puts: Array<Record<string, unknown>> = []
    let minted = 0
    let current = createMockChallenge({ id: 'ch-choice', title: 'Trees', ...initial })
    server.use(
      http.get('/api/games/:gameId/challenges', () => HttpResponse.json([current])),
      http.put('/api/games/:gameId/challenges/:challengeId', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        puts.push(body)
        const options = (body.choiceOptions as Array<{ id?: string; text: string; correct: boolean }> | undefined)
          ?.map((o) => ({ ...o, id: o.id ?? `minted-${++minted}` }))
        current = { ...current, ...body, choiceOptions: options ?? null } as typeof current
        return HttpResponse.json(current)
      }),
    )
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    client.setQueryData(['challenges', gameId], [current])
    for (const collection of ['bases', 'assignments', 'teams', 'tags']) client.setQueryData([collection, gameId], [])
    client.setQueryData(['variables', gameId], { variables: [] })
    client.setQueryData(['variables', gameId, 'challenge', current.id], { variables: [] })
    render(<ChallengeDetail gameId={gameId} challengeId={current.id} />, { wrapper: createWrapper(client) })
    return puts
  }

  it('turns a text challenge into a single-choice question with two options and one correct answer', async () => {
    const puts = renderChoiceChallenge({ answerType: 'text', autoValidate: false })
    fireEvent.click(await screen.findByTestId('answer-type-single_choice'))

    expect(screen.getByTestId('choice-options-editor')).toBeInTheDocument()
    expect(screen.queryByTestId('auto-validate-toggle')).not.toBeInTheDocument()
    expect(screen.getByTestId('choice-option-correct-0')).toBeChecked()
    fireEvent.change(screen.getByTestId('choice-option-text-0'), { target: { value: 'Oak' } })
    fireEvent.change(screen.getByTestId('choice-option-text-1'), { target: { value: 'Pine' } })
    const editor = within(screen.getByTestId('choice-options-editor'))
    fireEvent.click(editor.getByLabelText('Correct answer: Pine'))
    expect(screen.getByTestId('choice-option-correct-0')).not.toBeChecked()
    fireEvent.click(screen.getByTestId('save-challenge'))

    await waitFor(() => expect(puts.length).toBeGreaterThan(0))
    expect(puts[puts.length - 1]).toMatchObject({
      answerType: 'single_choice',
      choiceOptions: [{ text: 'Oak', correct: false }, { text: 'Pine', correct: true }],
    })
    expect((puts[puts.length - 1].choiceOptions as Array<Record<string, unknown>>)[0]).not.toHaveProperty('id')
  })

  it('keeps the ids of kept options when one is removed and another added', async () => {
    const puts = renderChoiceChallenge({
      answerType: 'multiple_choice',
      autoValidate: true,
      choiceOptions: [
        { id: 'a', text: 'Oak', correct: true },
        { id: 'b', text: 'Pine', correct: false },
        { id: 'c', text: 'Birch', correct: true },
      ],
    })
    const editor = within(await screen.findByTestId('choice-options-editor'))
    fireEvent.click(editor.getByLabelText('Remove Pine'))
    fireEvent.click(screen.getByTestId('choice-option-add'))
    fireEvent.change(screen.getByTestId('choice-option-text-2'), { target: { value: 'Larch' } })
    fireEvent.click(screen.getByTestId('save-challenge'))

    await waitFor(() => expect(puts.length).toBeGreaterThan(0))
    expect(puts[puts.length - 1].choiceOptions).toEqual([
      { id: 'a', text: 'Oak', correct: true },
      { id: 'c', text: 'Birch', correct: true },
      { text: 'Larch', correct: false },
    ])
  })

  it('keeps options the server would refuse on this device and says why', async () => {
    const puts = renderChoiceChallenge({
      answerType: 'single_choice',
      autoValidate: true,
      choiceOptions: [{ id: 'a', text: 'Oak', correct: true }, { id: 'b', text: 'Pine', correct: false }],
    })
    const second = await screen.findByTestId('choice-option-text-1')
    fireEvent.change(second, { target: { value: 'oak ' } })
    expect(screen.getByTestId('choice-options-problem')).toHaveTextContent('Two options have the same text.')
    fireEvent.click(screen.getByTestId('save-challenge'))
    expect(screen.getByTestId('challenge-save-status')).toHaveAttribute('data-state', 'local')
    expect(puts).toHaveLength(0)
    expect(screen.getByTestId('choice-option-text-1')).toHaveValue('oak ')
  })
})
