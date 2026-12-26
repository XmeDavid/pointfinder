import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'
import { failurePath, mayJump, ownPath, pendingSignIn, resumeJumping, startSignIn, stopJumping, takeGuestToSave } from './oidc'

const leaveFor = vi.hoisted(() => vi.fn())
vi.mock('@/platform/navigation', () => ({ leaveFor, openExternal: vi.fn() }))

beforeEach(() => {
  leaveFor.mockClear()
  resumeJumping()
})

const target = () => new URL(leaveFor.mock.calls.at(-1)![0] as string)

describe('leaving for the login service', () => {
  it('names the purpose, the language and a challenge whose secret stays here', async () => {
    await i18n.changeLanguage('pt')
    await startSignIn({ intent: 'account', next: '/account', guest: 'p1' })
    await i18n.changeLanguage('en')
    const { pathname, searchParams } = target()
    expect(pathname).toBe('/api/auth/oidc/start')
    expect(Object.fromEntries(searchParams)).toMatchObject({ intent: 'account', next: '/account', locale: 'pt' })
    expect(searchParams.has('platform')).toBe(false)
    const { verifier } = (await pendingSignIn())!
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
    expect(searchParams.get('challenge')).toBe(btoa(String.fromCharCode(...digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''))
    expect(target().href).not.toContain(verifier)
  })

  it('remembers the guest once, for that guest only, and forgets one from an earlier try', async () => {
    await startSignIn({ intent: 'account', guest: 'p1' })
    expect(await takeGuestToSave('p2')).toBe(false)
    expect(await takeGuestToSave('p1')).toBe(true)
    expect(await takeGuestToSave('p1')).toBe(false)
    await startSignIn({ intent: 'account', guest: 'p1' })
    await startSignIn({ intent: 'account' })
    expect(await takeGuestToSave('p1')).toBe(false)
  })

  it('goes by itself once per half minute', async () => {
    vi.useFakeTimers({ now: Date.now(), toFake: ['Date'] })
    try {
      expect(mayJump()).toBe(true)
      await startSignIn({ intent: 'login' }, true)
      expect(leaveFor).toHaveBeenLastCalledWith(expect.any(String), true)
      expect(mayJump()).toBe(false)
      vi.setSystemTime(Date.now() + 29_000)
      expect(mayJump()).toBe(false)
      vi.setSystemTime(Date.now() + 2_000)
      expect(mayJump()).toBe(true)
    } finally { vi.useRealTimers() }
  })

  it('stays put from the moment a sign-out starts, until somebody taps', async () => {
    stopJumping()
    expect(mayJump()).toBe(false)
    await startSignIn({ intent: 'login' })
    expect(mayJump()).toBe(true)
  })
})

describe('where a sign-in ends', () => {
  it('only follows paths of this site', () => {
    expect(ownPath('/game/1?tab=a')).toBe('/game/1?tab=a')
    for (const bad of ['//evil.test', '/\\evil.test', 'https://evil.test', 'javascript:alert(1)', '', null]) expect(ownPath(bad)).toBe('/dashboard')
  })

  it('sends a failed try back to the page it began on', () => {
    const base = { verifier: 'v', next: null, inviteToken: null, state: null, at: 0 }
    expect(failurePath('1', null)).toBe('/login?authError=1')
    expect(failurePath('1', { ...base, intent: 'account', next: '/account' })).toBe('/join/account?authError=1&next=%2Faccount')
    expect(failurePath('inviteAddress', { ...base, intent: 'invite', inviteToken: 'abc' })).toBe('/register/abc?authError=inviteAddress')
  })
})
