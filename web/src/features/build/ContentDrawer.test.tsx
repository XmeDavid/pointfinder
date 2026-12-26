import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { server } from '@/test/msw/server'
import { createMockBase } from '@/test/factories/base'
import { createMockChallenge } from '@/test/factories/challenge'
import { ContentDrawer } from './ContentDrawer'

const platform = vi.hoisted(() => ({ native: false }))
const layout = vi.hoisted(() => ({ mobile: false }))
vi.mock('@/hooks/ui/useMediaQuery', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/ui/useMediaQuery')>()),
  useIsMobile: () => layout.mobile,
}))
vi.mock('@/platform/runtime', () => ({
  isNative: () => platform.native,
  isNativeEntry: () => platform.native,
}))

// Mock workspace store
const mockStore = {
  drawerOpen: true,
  drawerTab: 'bases' as const,
  setDrawerTab: vi.fn(),
  closeDrawer: vi.fn(),
  selectedBaseId: null as string | null,
  selectBase: vi.fn(),
  selectChallenge: vi.fn(),
  selectedStageId: null as string | null,
  selectStage: vi.fn(),
  settingsPanelOpen: false,
}

vi.mock('@/stores/workspace', () => ({
  useWorkspaceStore: Object.assign(
    (selector: (s: typeof mockStore) => unknown) => selector(mockStore),
    { getState: () => mockStore },
  ),
}))

// Mock framer motion so AnimatePresence doesn't interfere
vi.mock('motion/react', () => ({
  motion: {
    div: ({
      children,
      ...props
    }: React.PropsWithChildren<Record<string, unknown>>) => {
      const htmlProps = Object.fromEntries(
        Object.entries(props).filter(
          ([key]) =>
            ![
              'initial',
              'animate',
              'exit',
              'transition',
              'variants',
              'whileHover',
              'whileTap',
            ].includes(key),
        ),
      )
      return <div {...htmlProps}>{children}</div>
    },
  },
  AnimatePresence: ({ children }: React.PropsWithChildren) => <>{children}</>,
}))

function renderDrawer() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <ContentDrawer gameId="game-1" onCreateBase={() => {}} />
    </QueryClientProvider>,
  )
}

describe('ContentDrawer', () => {
  beforeEach(() => {
    platform.native = false
    layout.mobile = false
    mockStore.drawerOpen = true
    mockStore.settingsPanelOpen = false
    mockStore.drawerTab = 'bases'
    mockStore.setDrawerTab.mockClear()
    mockStore.closeDrawer.mockClear()
  })

  it('renders all four tabs', () => {
    renderDrawer()
    expect(screen.getByTestId('tab-bases')).toBeInTheDocument()
    expect(screen.getByTestId('tab-challenges')).toBeInTheDocument()
    expect(screen.getByTestId('tab-teams')).toBeInTheDocument()
    expect(screen.getByTestId('tab-stages')).toBeInTheDocument()
  })

  it('offers tags and codes in the browser as well as the phone app', () => {
    renderDrawer()
    expect(screen.getByTestId('tab-nfc')).toHaveTextContent('Tags')

    platform.native = true
    const { container } = renderDrawer()
    expect(
      container.querySelector('[data-testid="tab-nfc"]'),
    ).toBeInTheDocument()
  })

  it('clicking a tab calls setDrawerTab', async () => {
    const user = userEvent.setup()
    renderDrawer()

    await user.click(screen.getByTestId('tab-challenges'))
    expect(mockStore.setDrawerTab).toHaveBeenCalledWith('challenges')
  })

  it('shows "New base" button on bases tab', () => {
    renderDrawer()
    expect(screen.getByTestId('new-entity-btn')).toHaveTextContent('New base')
  })

  it('shows "New challenge" button on challenges tab', () => {
    mockStore.drawerTab = 'challenges'
    renderDrawer()
    expect(screen.getByTestId('new-entity-btn')).toHaveTextContent(
      'New challenge',
    )
  })

  it('shows auto-assign button only on bases tab', () => {
    renderDrawer()
    expect(screen.getByTestId('auto-assign-btn')).toBeInTheDocument()

    mockStore.drawerTab = 'challenges'
    const { container } = renderDrawer()
    expect(
      container.querySelector('[data-testid="auto-assign-btn"]'),
    ).not.toBeInTheDocument()
  })

  it('auto-assign pairs open bases with unused challenges and keeps existing assignments', async () => {
    const user = userEvent.setup()
    let sent: Array<{ baseId: string; challengeId: string; teamId?: string }> =
      []
    server.use(
      http.get('/api/games/game-1/bases', () =>
        HttpResponse.json([
          createMockBase({ id: 'b1', name: 'Mill' }),
          createMockBase({ id: 'b2', name: 'Bridge' }),
          createMockBase({ id: 'b3', name: 'Lookout', fixedChallengeId: 'c9' }),
          createMockBase({ id: 'b4', name: 'Chapel' }),
        ]),
      ),
      http.get('/api/games/game-1/challenges', () =>
        HttpResponse.json([
          createMockChallenge({ id: 'c1', title: 'One' }),
          createMockChallenge({ id: 'c2', title: 'Two' }),
          createMockChallenge({ id: 'c3', title: 'Three' }),
          createMockChallenge({ id: 'c9', title: 'Pinned to Lookout' }),
        ]),
      ),
      http.get('/api/games/game-1/assignments', () =>
        HttpResponse.json([
          {
            id: 'a1',
            gameId: 'game-1',
            baseId: 'b2',
            challengeId: 'c2',
            teamId: 'team-1',
          },
        ]),
      ),
      http.put('/api/games/game-1/assignments', async ({ request }) => {
        const body = (await request.json()) as { assignments: typeof sent }
        sent = body.assignments
        return HttpResponse.json(
          sent.map((a, i) => ({ id: `n${i}`, gameId: 'game-1', ...a })),
        )
      }),
    )
    renderDrawer()
    await waitFor(() => expect(screen.getByText('Mill')).toBeInTheDocument())

    await user.click(screen.getByTestId('auto-assign-btn'))

    await waitFor(() => expect(sent.length).toBeGreaterThan(0))
    // b2 keeps its per-team assignment, b3 is fixed to c9 (so c9 is taken too),
    // leaving b1 and b4 to take c1 and c3.
    expect(sent).toEqual([
      { baseId: 'b2', challengeId: 'c2', teamId: 'team-1' },
      { baseId: 'b1', challengeId: 'c1' },
      { baseId: 'b4', challengeId: 'c3' },
    ])
  })

  it('creates the next stage and opens it', async () => {
    const user = userEvent.setup()
    mockStore.drawerTab = 'stages' as never
    let body: { name?: string } = {}
    server.use(
      http.get('/api/games/game-1/stages', () => HttpResponse.json([])),
      http.post('/api/games/game-1/stages', async ({ request }) => {
        body = (await request.json()) as typeof body
        return HttpResponse.json({ id: 'new-stage', gameId: 'game-1', name: 'Stage 1', baseIds: [] }, { status: 201 })
      }),
    )
    renderDrawer()
    await user.click(screen.getByTestId('new-entity-btn'))
    await waitFor(() => expect(mockStore.selectStage).toHaveBeenCalledWith('new-stage'))
    expect(body.name).toBe('Stage 1')
  })

  it('makes room for the settings, which use the same place', () => {
    mockStore.settingsPanelOpen = true
    renderDrawer()
    expect(screen.queryByTestId('slide-drawer')).not.toBeInTheDocument()
  })

  it('close button calls closeDrawer', async () => {
    const user = userEvent.setup()
    renderDrawer()

    await user.click(screen.getByTestId('drawer-close'))
    expect(mockStore.closeDrawer).toHaveBeenCalled()
  })

  it('renders BasesTab content when bases tab is active', async () => {
    renderDrawer()
    // MSW will return base data; after loading we should see base names
    await waitFor(() => {
      expect(screen.getByText('Base Alpha')).toBeInTheDocument()
    })
  })

  it('renders TeamsTab when teams tab is active', () => {
    mockStore.drawerTab = 'teams'
    renderDrawer()
    expect(screen.getByTestId('teams-tab')).toBeInTheDocument()
  })

  it('does not render content when drawer is closed', () => {
    mockStore.drawerOpen = false
    const { container } = renderDrawer()
    // SlideDrawer should not render when open=false
    expect(
      container.querySelector('[data-testid="slide-drawer"]'),
    ).not.toBeInTheDocument()
  })
})

describe('ContentDrawer on a phone (OW-36)', () => {
  beforeEach(() => {
    layout.mobile = true
    mockStore.drawerOpen = true
    mockStore.drawerTab = 'bases'
    mockStore.setDrawerTab.mockClear()
  })

  it('replaces the tab strip with one section chooser and keeps the New action', async () => {
    renderDrawer()
    const chooser = screen.getByTestId('drawer-section-chooser')
    expect(chooser).toHaveTextContent('Bases')
    expect(screen.queryByTestId('tab-challenges')).not.toBeInTheDocument()
    expect(screen.getByTestId('new-entity-btn')).toHaveTextContent('New base')
    await userEvent.click(chooser)
    await userEvent.click(screen.getByTestId('tab-stages'))
    expect(mockStore.setDrawerTab).toHaveBeenCalledWith('stages')
  })
})
