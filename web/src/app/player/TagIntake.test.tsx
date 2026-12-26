import 'fake-indexeddb/auto'
import { act, screen, waitFor } from '@testing-library/react'
import { useLocation } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { memoryPlatform, playerAuth, renderPlayer } from '@/features/player/test/renderPlayer'
import { bindTagJoin, joinIntent, startTagJoin } from './tagJoin'
import { TagIntake } from './TagIntake'
import { startSignIn } from '@/lib/auth/oidc'
import { listenForLinks } from '@/platform/deepLinks'
import { classifyLink } from '@/platform/tauri/deepLinks'

vi.mock('@/platform/deepLinks', () => ({ listenForLinks: vi.fn(async () => () => {}) }))
vi.mock('@/platform/navigation', () => ({ leaveFor: vi.fn(), openExternal: vi.fn() }))
vi.mock('@tauri-apps/plugin-deep-link', () => ({ getCurrent: vi.fn(async () => null), onOpenUrl: vi.fn() }))

function Location() { const { pathname, search, hash } = useLocation(); return <span data-testid="location">{pathname + search + hash}</span> }

it.each([
  ['https://pointfinder.ch/auth/native-callback?handoff=a%2Bb', '/auth/oidc-complete#handoff=a%2Bb'],
  ['https://pointfinder.pt/auth/native-callback?error=blocked', '/join/account?authError=blocked&next=%2Faccount'],
])('comes back from the login service by the link %s', async (url, end) => {
  await startSignIn({ intent: 'account', next: '/account' })
  const { services } = await renderPlayer(<><TagIntake /><Location /></>, { auth: playerAuth, route: '/account' })
  const open = vi.mocked(listenForLinks).mock.calls.at(-1)![0]
  act(() => open(classifyLink(url)))
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(end))
  expect(services.client.session.current).toMatchObject({ kind: 'player', playerId: 'p1' })
})

it('takes a sign-in only from its own sites', () => {
  expect(classifyLink('https://evil.test/auth/native-callback?handoff=x').kind).toBe('unknown')
  expect(classifyLink('https://pointfinder.pt/auth/native-callback/x?handoff=x').kind).toBe('unknown')
})

it('captures both scoped joins even when another tab finishes before the first navigation commits', async () => {
  const platform = await memoryPlatform()
  const first = await startTagJoin({ baseId: 'first', token: 'one', format: 'url' })
  await bindTagJoin(first, playerAuth)
  const intent = await joinIntent(first)
  let release!: () => void
  const hold = new Promise<void>(resolve => { release = resolve })
  const insert = platform.queue.insert.bind(platform.queue)
  vi.spyOn(platform.queue, 'insert').mockImplementation(async row => {
    await insert(row)
    if (row.baseId === 'first') await hold
  })
  try {
    const { services } = await renderPlayer(<TagIntake />, { platform, route: { pathname: '/join', state: first } })
    await waitFor(async () => expect(await services.queue.list()).toMatchObject([{ id: intent!.intentId, baseId: 'first', createdAt: new Date(intent!.capturedAt).toISOString() }]))
    const second = await startTagJoin({ baseId: 'second', token: 'two', format: 'url' })
    await bindTagJoin(second, playerAuth)
    await renderPlayer(<TagIntake />, { platform, route: { pathname: '/join', state: second } })
    await waitFor(async () => expect(await joinIntent(second)).toBeNull())
    expect(await joinIntent(first)).not.toBeNull()
    await act(async () => release())
    await waitFor(async () => expect((await services.queue.list()).map(row => row.baseId)).toEqual(['first', 'second']))
    await waitFor(async () => expect(await joinIntent(first)).toBeNull())
  } finally { release() }
})
