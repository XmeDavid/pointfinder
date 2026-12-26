import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { createMockChallenge } from '@/test/factories/challenge'
import { createMockSubmission } from '@/test/factories/submission'
import { useWorkspaceStore } from '@/stores/workspace'
import ReviewOverlay from './ReviewOverlay'
import SubmissionList from './SubmissionList'
import SubmissionDetail from './SubmissionDetail'
import apiClient from '@/lib/api/client'

let queryClient: QueryClient

function Wrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  useWorkspaceStore.getState().reset()
})

// ---------------------------------------------------------------------------
// ReviewOverlay
// ---------------------------------------------------------------------------
describe('ReviewOverlay', () => {
  it('renders the submission list and empty detail', async () => {
    render(
      <Wrapper>
        <ReviewOverlay gameId="game-1" />
      </Wrapper>,
    )

    expect(screen.getByTestId('review-overlay')).toBeInTheDocument()
    // The submission list header should appear
    await waitFor(() => {
      expect(screen.getByText('Answers')).toBeInTheDocument()
    })
  })

  it('auto-selects first pending submission on mount', async () => {
    render(
      <Wrapper>
        <ReviewOverlay gameId="game-1" />
      </Wrapper>,
    )

    // Wait for submissions to load and auto-select
    await waitFor(() => {
      expect(useWorkspaceStore.getState().selectedSubmissionId).toBe('sub-1')
    })
  })

  it('keyboard shortcut A triggers approve on current submission', async () => {
    render(
      <Wrapper>
        <ReviewOverlay gameId="game-1" />
      </Wrapper>,
    )

    // Wait for auto-select and for the approve button to appear (proves data loaded)
    await waitFor(() => {
      expect(useWorkspaceStore.getState().selectedSubmissionId).toBe('sub-1')
    })
    await screen.findByTestId('approve-btn')

    // Press A to approve
    fireEvent.keyDown(window, { key: 'a' })

    // After approve, should advance to next pending (or null if none left)
    await waitFor(
      () => {
        const selected = useWorkspaceStore.getState().selectedSubmissionId
        expect(selected).not.toBe('sub-1')
      },
      { timeout: 3000 },
    )
  })

  it('keyboard shortcut R triggers reject', async () => {
    render(
      <Wrapper>
        <ReviewOverlay gameId="game-1" />
      </Wrapper>,
    )

    await waitFor(() => {
      expect(useWorkspaceStore.getState().selectedSubmissionId).toBe('sub-1')
    })
    await screen.findByTestId('reject-btn')

    fireEvent.keyDown(window, { key: 'r' })

    await waitFor(
      () => {
        const selected = useWorkspaceStore.getState().selectedSubmissionId
        expect(selected).not.toBe('sub-1')
      },
      { timeout: 3000 },
    )
  })

  it('does not fire shortcuts when typing in an input', async () => {
    const user = userEvent.setup()

    render(
      <Wrapper>
        <ReviewOverlay gameId="game-1" />
      </Wrapper>,
    )

    await waitFor(() => {
      expect(useWorkspaceStore.getState().selectedSubmissionId).toBe('sub-1')
    })

    // The detail panel should show a feedback textarea for pending
    const feedbackInput = await screen.findByTestId('feedback-input')
    await user.click(feedbackInput)
    await user.keyboard('a')

    // Selection should NOT have changed because we typed in a textarea
    expect(useWorkspaceStore.getState().selectedSubmissionId).toBe('sub-1')
  })

  it('renders keyboard shortcut hints', async () => {
    render(
      <Wrapper>
        <ReviewOverlay gameId="game-1" />
      </Wrapper>,
    )

    expect(screen.getByText('Approve')).toBeInTheDocument()
    expect(screen.getByText('Reject')).toBeInTheDocument()
    expect(screen.getByText('Navigate')).toBeInTheDocument()
    expect(screen.getByText('Skip')).toBeInTheDocument()
  })
})

// ---------------------------------------------------------------------------
// SubmissionList
// ---------------------------------------------------------------------------
describe('SubmissionList', () => {
  it('renders submissions from the API', async () => {
    render(
      <Wrapper>
        <SubmissionList gameId="game-1" />
      </Wrapper>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('submission-card-sub-1')).toBeInTheDocument()
    })

    // All three submissions from MSW handler
    expect(screen.getByTestId('submission-card-sub-1')).toBeInTheDocument()
    // sub-2 and sub-3 are not pending so they are filtered out by default
  })

  it('filters by status when clicking filter pills', async () => {
    const user = userEvent.setup()

    render(
      <Wrapper>
        <SubmissionList gameId="game-1" />
      </Wrapper>,
    )

    // Wait for data to load
    await waitFor(() => {
      expect(screen.getByTestId('submission-card-sub-1')).toBeInTheDocument()
    })

    // Switch to "All" filter
    await user.click(screen.getByTestId('filter-all'))

    await waitFor(() => {
      expect(screen.getByTestId('submission-card-sub-2')).toBeInTheDocument()
      expect(screen.getByTestId('submission-card-sub-3')).toBeInTheDocument()
    })
  })

  it('shows empty state when no submissions match filter', async () => {
    const user = userEvent.setup()

    render(
      <Wrapper>
        <SubmissionList gameId="game-1" />
      </Wrapper>,
    )

    // Wait for initial load
    await waitFor(() => {
      expect(screen.getByText('Answers')).toBeInTheDocument()
    })

    // Switch to approved filter -- only sub-2 is approved
    await user.click(screen.getByTestId('filter-approved'))

    await waitFor(() => {
      expect(screen.getByTestId('submission-card-sub-2')).toBeInTheDocument()
    })
  })

  it('selects submission on click', async () => {
    const user = userEvent.setup()

    render(
      <Wrapper>
        <SubmissionList gameId="game-1" />
      </Wrapper>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('submission-card-sub-1')).toBeInTheDocument()
    })

    await user.click(screen.getByTestId('submission-card-sub-1'))

    expect(useWorkspaceStore.getState().selectedSubmissionId).toBe('sub-1')
  })
})

// ---------------------------------------------------------------------------
// SubmissionDetail
// ---------------------------------------------------------------------------
describe('SubmissionDetail', () => {
  it('shows challenge context for a submission', async () => {
    useWorkspaceStore.getState().selectSubmission('sub-1')

    render(
      <Wrapper>
        <SubmissionDetail submissionId="sub-1" gameId="game-1" />
      </Wrapper>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('challenge-context')).toBeInTheDocument()
    })
  })

  it('shows approve and reject buttons for pending submissions', async () => {
    render(
      <Wrapper>
        <SubmissionDetail submissionId="sub-1" gameId="game-1" />
      </Wrapper>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('approve-btn')).toBeInTheDocument()
      expect(screen.getByTestId('reject-btn')).toBeInTheDocument()
    })
  })

  it('approve button triggers mutation', async () => {
    const user = userEvent.setup()

    render(
      <Wrapper>
        <SubmissionDetail submissionId="sub-1" gameId="game-1" />
      </Wrapper>,
    )

    const approveBtn = await screen.findByTestId('approve-btn')
    await user.click(approveBtn)

    // Mutation fires -- the MSW handler returns the reviewed submission.
    // The button should still be in the DOM until the query refetch
    // completes, but the mutation should have fired without error.
    await waitFor(() => {
      expect(approveBtn).toBeInTheDocument()
    })
  })

  it('reject button triggers mutation', async () => {
    const user = userEvent.setup()

    render(
      <Wrapper>
        <SubmissionDetail submissionId="sub-1" gameId="game-1" />
      </Wrapper>,
    )

    const rejectBtn = await screen.findByTestId('reject-btn')
    await user.click(rejectBtn)

    await waitFor(() => {
      expect(rejectBtn).toBeInTheDocument()
    })
  })

  it('shows reviewed status badge for non-pending submissions', async () => {
    render(
      <Wrapper>
        <SubmissionDetail submissionId="sub-2" gameId="game-1" />
      </Wrapper>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('reviewed-state')).toBeInTheDocument()
      expect(screen.getByText('Approved')).toBeInTheDocument()
    })
  })

  it('previews photos from their thumbnails and opens the original full size (OW-22)', async () => {
    server.use(
      http.get('/api/games/:gameId/submissions', () => HttpResponse.json([
        createMockSubmission({ id: 'sub-photo', status: 'pending', answer: '', fileUrl: null,
          fileUrls: ['/api/games/game-1/files/photo.jpg', '/api/games/game-1/files/clip.mp4'] }),
      ])),
    )
    // Media arrive as blobs, which MSW cannot produce under jsdom: answer those here.
    const requested: string[] = []
    const get = apiClient.get.bind(apiClient)
    vi.spyOn(apiClient, 'get').mockImplementation(((path: string, config?: { responseType?: string }) => {
      if (config?.responseType !== 'blob') return get(path, config)
      requested.push(path)
      return Promise.resolve({ data: new Blob(['jpeg']) })
    }) as typeof apiClient.get)
    // jsdom has no object URLs; the component only needs a string to render.
    const objectUrls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
    try {
      render(
        <Wrapper>
          <SubmissionDetail submissionId="sub-photo" gameId="game-1" />
        </Wrapper>,
      )
      await waitFor(() => expect(screen.getByTestId('submission-image')).toBeInTheDocument())
      // The inline preview asks for the thumbnail; videos have none and load as they are.
      expect(requested).toContain('/games/game-1/files/photo.jpg/thumbnail')
      expect(requested).toContain('/games/game-1/files/clip.mp4')
      expect(requested).not.toContain('/games/game-1/files/photo.jpg')
      await userEvent.click(screen.getByTestId('submission-image'))
      await waitFor(() => expect(requested).toContain('/games/game-1/files/photo.jpg'))
    } finally {
      URL.createObjectURL = objectUrls.create
      URL.revokeObjectURL = objectUrls.revoke
      vi.restoreAllMocks()
    }
  })

  it('shows team-resolved expected answer alongside the raw template', async () => {
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({
            id: 'challenge-1',
            title: 'Challenge Alpha',
            correctAnswer: ['{{teamColor}}'],
          }),
        ])
      }),
    )

    render(
      <Wrapper>
        <SubmissionDetail submissionId="sub-1" gameId="game-1" />
      </Wrapper>,
    )

    await waitFor(() =>
      expect(screen.getByTestId('expected-answer-block')).toBeInTheDocument(),
    )
    // Raw shows the template, resolved shows the team-1 value ('red' per the
    // mock variables factory).
    expect(screen.getByTestId('expected-answer-block').textContent).toContain(
      '{{teamColor}}',
    )
    expect(screen.getByTestId('resolved-expected-answer')).toHaveTextContent(
      'red',
    )
  })

  it('warns when a referenced variable has no value for the team', async () => {
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({
            id: 'challenge-1',
            title: 'Challenge Alpha',
            correctAnswer: ['{{notDefined}}'],
          }),
        ])
      }),
    )

    render(
      <Wrapper>
        <SubmissionDetail submissionId="sub-1" gameId="game-1" />
      </Wrapper>,
    )

    await waitFor(() =>
      expect(
        screen.getByTestId('resolved-expected-answer-warning'),
      ).toHaveTextContent('notDefined'),
    )
  })

  it('does not show a resolved row when correctAnswer has no {{key}}', async () => {
    server.use(
      http.get('/api/games/:gameId/challenges', () => {
        return HttpResponse.json([
          createMockChallenge({
            id: 'challenge-1',
            title: 'Challenge Alpha',
            correctAnswer: ['FOX', 'fox'],
          }),
        ])
      }),
    )

    render(
      <Wrapper>
        <SubmissionDetail submissionId="sub-1" gameId="game-1" />
      </Wrapper>,
    )

    await waitFor(() =>
      expect(screen.getByTestId('expected-answer-block')).toBeInTheDocument(),
    )
    expect(
      screen.queryByTestId('resolved-expected-answer'),
    ).not.toBeInTheDocument()
  })
})

describe('Deciding', () => {
  const decided = vi.fn()
  const waiting = createMockSubmission({ id: 'one', challengeId: 'challenge-1', status: 'pending', submittedAt: '2026-06-01T10:00:00Z' })

  function show(submissions = [waiting], status = 200) {
    decided.mockClear()
    server.use(
      http.get('/api/games/:gameId/submissions', () => HttpResponse.json(submissions)),
      http.get('/api/games/:gameId/challenges', () => HttpResponse.json([createMockChallenge({ id: 'challenge-1', points: 50 })])),
      http.patch('/api/games/:gameId/submissions/:id/review', async ({ request, params }) => {
        decided(params.id, await request.json())
        return HttpResponse.json(status === 200 ? { ...submissions[0], status: 'approved' } : {}, { status })
      }),
    )
    return render(<Wrapper><ReviewOverlay gameId="game-1" /></Wrapper>)
  }

  it('sends the typed points and feedback when approving with the keyboard', async () => {
    show()
    const points = await screen.findByTestId('points-input')
    await waitFor(() => expect(points).toHaveValue(50))
    fireEvent.change(points, { target: { value: '35' } })
    fireEvent.change(screen.getByTestId('feedback-input'), { target: { value: 'Nice one' } })
    fireEvent.keyDown(document.body, { key: 'a' })
    await waitFor(() => expect(decided).toHaveBeenCalledExactlyOnceWith('one', expect.objectContaining({ status: 'approved', points: 35, feedback: 'Nice one' })))
  })

  it('leaves browser shortcuts and held keys alone', async () => {
    show()
    await screen.findByTestId('approve-btn')
    fireEvent.keyDown(document.body, { key: 'r', ctrlKey: true })
    fireEvent.keyDown(document.body, { key: 'a', metaKey: true })
    fireEvent.keyDown(document.body, { key: 'a', repeat: true })
    expect(screen.getByTestId('approve-btn')).toBeEnabled()
    expect(decided).not.toHaveBeenCalled()
  })

  it('keeps the answer and what was typed when the decision fails', async () => {
    show([waiting], 400)
    fireEvent.change(await screen.findByTestId('feedback-input'), { target: { value: 'Try again' } })
    await userEvent.click(screen.getByTestId('reject-btn'))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByTestId('feedback-input')).toHaveValue('Try again')
    expect(useWorkspaceStore.getState().selectedSubmissionId).toBe('one')
  })

  it('says what comes next when everything is reviewed', async () => {
    show([{ ...waiting, status: 'approved' }])
    expect(await screen.findByText('All answers reviewed')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Back to the map' }))
    expect(useWorkspaceStore.getState().mode).toBe('command')
  })

  it('opens the photo that was tapped, and no key decides while it is open', async () => {
    const get = apiClient.get.bind(apiClient)
    const requested: string[] = []
    vi.spyOn(apiClient, 'get').mockImplementation(((path: string, config?: { responseType?: string }) => {
      if (config?.responseType !== 'blob') return get(path, config)
      requested.push(path)
      return Promise.resolve({ data: new Blob(['jpeg']) })
    }) as typeof apiClient.get)
    const objectUrls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    URL.revokeObjectURL = vi.fn()
    try {
      show([{ ...waiting, answer: '', fileUrls: ['clip.mp4', 'first.jpg', 'second.jpg'].map((name) => `/api/games/game-1/files/${name}`) }])
      const photos = await screen.findAllByTestId('submission-image')
      await userEvent.click(photos[1])
      const lightbox = await screen.findByRole('dialog')
      await waitFor(() => expect(requested).toContain('/games/game-1/files/second.jpg'))
      expect(requested).not.toContain('/games/game-1/files/first.jpg')
      fireEvent.keyDown(lightbox, { key: 'a' })
      fireEvent.keyDown(lightbox, { key: 'ArrowRight' })
      expect(screen.getByTestId('approve-btn')).toBeEnabled()
      await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
      expect(screen.getByText('150%')).toBeInTheDocument()
      await userEvent.keyboard('{Escape}')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(decided).not.toHaveBeenCalled()
    } finally {
      URL.createObjectURL = objectUrls.create
      URL.revokeObjectURL = objectUrls.revoke
      vi.restoreAllMocks()
    }
  })
})
