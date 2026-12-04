import { expect, it, vi } from 'vitest'
import { HttpClient, createApi } from './index'

it('sends distinct preconditions for attach, edit, and detach and keeps the base id in one path segment', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => new Response(null, { status: 204 }))
  const quizzes = createApi(new HttpClient({ baseUrl: 'https://example.test', fetch })).quizzes
  const config = { challengeId: 'host', minPassMarks: 1, questions: [] }
  await quizzes.save('game', 'base/1', config, null)
  await quizzes.save('game', 'base/1', config, 'rev')
  await quizzes.detach('game', 'base/1', 'rev')
  expect(fetch.mock.calls.map(([url, init]) => [String(url), init?.method, new Headers(init?.headers).get('If-Match'), new Headers(init?.headers).get('If-None-Match')]))
    .toEqual(['PUT', 'PUT', 'DELETE'].map((method, index) => ['https://example.test/api/games/game/bases/base%2F1/quiz', method, index ? '"rev"' : null, index ? null : '*']))
})
