import { expect, it, vi } from 'vitest'
import { createServices } from '@/app/player/client'
import { memoryPlatform, playerAuth } from '@/features/player/test/renderPlayer'

it('silently enrolls the restored player after a successful request and retries the same proof after interruption', async () => {
  const platform = await memoryPlatform()
  const proposals: string[] = []
  let status = 503
  platform.fetch = async (input, init) => {
    if (!String(input).endsWith('/guest-resume')) return Response.json({}, { status })
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${playerAuth.token}`)
    proposals.push(JSON.parse(String(init?.body)).secret)
    return Response.json({ joinCode: 'FOREST' }, { status: proposals.length === 1 ? 503 : 200 })
  }
  const services = await createServices(platform)
  await expect(services.client.api.player.account()).rejects.toThrow()
  expect(proposals).toEqual([])
  status = 200
  await services.client.api.player.account()
  await vi.waitFor(() => expect(proposals).toHaveLength(1))
  await vi.waitFor(async () => {
    await services.client.api.player.account()
    expect(await services.guestResume.read('FOREST')).toBe(proposals[0])
  })
  expect(proposals[0]).toMatch(/^[a-f0-9]{64}$/)
  expect(proposals).toEqual([proposals[0], proposals[0]])
  await services.client.session.logout()
  expect(await services.guestResume.read('FOREST')).toBe(proposals[0])
})
