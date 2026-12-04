import { http, HttpResponse } from 'msw'

/** Player-facing endpoints. Registered before the operator handlers so the shared snapshot path resolves to the player shape here. */
export const playerFixtures = {
  gameId: 'g1',
  playerId: 'p1',
  teamId: 'team1',
  bases: [
    { id: 'b1', gameId: 'g1', lat: 40.09, lng: -8.87, nfcLinked: true, checkInMethod: 'NFC', checkInRadiusM: 15, hidden: false, fixedChallengeId: null },
    { id: 'b2', gameId: 'g1', lat: 40.091, lng: -8.871, nfcLinked: true, checkInMethod: 'NFC', checkInRadiusM: 15, hidden: false, fixedChallengeId: null },
    { id: 'b3', gameId: 'g1', lat: 40.092, lng: -8.872, nfcLinked: false, checkInMethod: 'NFC', checkInRadiusM: 15, hidden: false, fixedChallengeId: null },
  ],
  challenges: [
    { id: 'c1', gameId: 'g1', title: 'The old mill', description: 'Count the wheels', content: '<p>How many wheels?</p>', answerType: 'text', points: 10, completionContent: '<p>Well done, the mill dates from 1850.</p>' },
    { id: 'c2', gameId: 'g1', title: 'Granite boulder', description: 'Team photo', content: '', answerType: 'file', points: 20 },
    { id: 'c3', gameId: 'g1', title: 'Chapel', description: 'Just be there', content: '', answerType: 'none', points: 5 },
  ],
  assignments: [
    { id: 'a1', gameId: 'g1', baseId: 'b1', challengeId: 'c1', teamId: null },
    { id: 'a2', gameId: 'g1', baseId: 'b2', challengeId: 'c2', teamId: null },
    { id: 'a3', gameId: 'g1', baseId: 'b3', challengeId: 'c3', teamId: null },
  ],
  progress: [
    { baseId: 'b1', challengeTitle: 'The old mill', lat: 40.09, lng: -8.87, nfcLinked: true, checkInMethod: 'NFC', checkInRadiusM: 15, status: 'completed', checkedInAt: '2026-09-05T09:00:00Z', challengeId: 'c1', submissionStatus: 'correct' },
    { baseId: 'b2', challengeTitle: 'Granite boulder', lat: 40.091, lng: -8.871, nfcLinked: true, checkInMethod: 'NFC', checkInRadiusM: 15, status: 'checked_in', checkedInAt: '2026-09-05T09:30:00Z', challengeId: 'c2', submissionStatus: null },
    { baseId: 'b3', challengeTitle: 'Chapel', lat: 40.092, lng: -8.872, nfcLinked: false, checkInMethod: 'NFC', checkInRadiusM: 15, status: 'submitted', checkedInAt: '2026-09-05T09:40:00Z', challengeId: 'c3', submissionStatus: 'pending' },
  ],
  accountToken: `header.${btoa(JSON.stringify({ exp: 4102444800 })).replace(/=+$/, '')}.signature`,
  accountMe: { id: 'u-ana', email: 'ana@example.com', name: 'Ana', role: 'participant', emailVerified: false, participations: [
    { playerId: 'p9', gameId: 'g1', gameName: 'Serra da Estrela', gameStatus: 'live', teamId: 'team9', teamName: 'Owls', teamColor: '#8b5cf6', joinedAt: '2026-09-05T08:00:00Z' },
  ] },
  files: [
    { id: 'r1', gameId: 'g1', type: 'file', name: 'Site map.pdf', contentType: 'application/pdf', content: null, sizeBytes: 245760, sharedWithPlayers: true, downloadUrl: 'https://files.example.test/site-map.pdf?sig=1', createdAt: '2026-09-04T08:00:00Z' },
    { id: 'r2', gameId: 'g1', type: 'document', name: 'Camp rules', contentType: 'text/html', content: '<p>Stay with your team at all times.</p>', sizeBytes: 0, sharedWithPlayers: true, downloadUrl: null, createdAt: '2026-09-04T08:05:00Z' },
  ],
  notifications: [
    { id: 'n1', gameId: 'g1', message: 'Lunch is at the chapel at 12:30.', targetTeamId: null, sentAt: '2026-09-05T10:00:00Z', sentBy: 'op1' },
    { id: 'n2', gameId: 'g1', message: 'Falcons, your photo at the boulder was great!', targetTeamId: 'team1', sentAt: '2026-09-05T10:20:00Z', sentBy: 'op1' },
  ],
}

export const playerHandlers = [
  http.get('/api/player/games/:gameId/data', () =>
    HttpResponse.json({ gameStatus: 'live', unlockTrigger: 'CHECK_IN', bases: playerFixtures.bases, challenges: playerFixtures.challenges, assignments: playerFixtures.assignments, progress: playerFixtures.progress }),
  ),
  http.get('/api/games/:gameId/snapshot', ({ request }) => {
    // Operator sessions use the same path; only answer for the player fixture game.
    const url = new URL(request.url)
    if (!url.pathname.includes(`/games/${playerFixtures.gameId}/`)) return undefined
    return HttpResponse.json({
      stateVersion: 3,
      serverTime: '2026-09-05T10:30:00Z',
      game: { id: 'g1', name: 'Serra da Estrela', status: 'live', tileSource: 'osm' },
      team: { id: 'team1', name: 'Falcons', color: '#22c55e', memberCount: 4 },
      progress: playerFixtures.progress,
      submissions: [],
      uploadSessions: [],
    })
  }),
  http.get('/api/player/games/:gameId/files', () => HttpResponse.json(playerFixtures.files)),
  http.get('/api/player/account', () => HttpResponse.json({ linked: false, email: null, name: null, emailVerified: false })),
  http.post('/api/player/guest-resume', () => HttpResponse.json({ joinCode: null })),
  http.delete('/api/player/account/link', () => HttpResponse.json({ linked: false, email: null, name: null, emailVerified: false })),
  http.post('/api/auth/participant/register', async ({ request }) => {
    const body = (await request.json()) as { email: string; name: string; password: string }
    if (body.email === 'taken@example.com') return HttpResponse.json({ status: 400, message: 'Email already registered', code: 'EMAIL_ALREADY_TAKEN' }, { status: 400 })
    return HttpResponse.json({ accessToken: playerFixtures.accountToken, refreshToken: 'refresh-ana', user: { id: 'u-ana', email: body.email, name: body.name, role: 'participant', createdAt: '2026-09-05T08:00:00Z' } })
  }),
  http.get('/api/account/profile', () => HttpResponse.json({ level: 1, xp: 250, xpForCurrentLevel: 200, xpForNextLevel: 510, gamesPlayed: 1, gamesCompleted: 1, basesCompleted: 3, placements: [
    { gameId: 'g1', gameName: 'Serra da Estrela', endedAt: '2026-09-06T17:00:00Z', teamName: 'Owls', placement: 1, tied: false, teams: 4, completed: true, eligible: true, ineligibleReason: null, xp: 250 },
  ] })),
  http.get('/api/explore/games', () => HttpResponse.json({ items: [
    { gameId: 'gx', title: 'Coastal trail', summary: 'A walk along the cliffs.', place: 'Nazaré', lat: 39.6, lng: -9.07, category: 'coast', organizer: 'Sea Scouts', gameStatus: 'live', admission: 'open', joinable: true, featured: true, startDate: null, endDate: null, publishedAt: '2026-09-10T08:00:00Z', distanceKm: null, joined: false, playerId: null },
  ], page: 0, size: 20, total: 1, hasMore: false })),
  http.get('/api/account/me', ({ request }) => {
    if (request.headers.get('Authorization') !== `Bearer ${playerFixtures.accountToken}`) return HttpResponse.json({ status: 401, message: 'Unauthorized' }, { status: 401 })
    return HttpResponse.json(playerFixtures.accountMe)
  }),
  http.post('/api/account/join', async ({ request }) => {
    const body = (await request.json()) as { joinCode: string; displayName: string; deviceId: string }
    if (body.joinCode === 'BADCODE') return HttpResponse.json({ status: 400, message: 'Invalid join code', code: 'INVALID_JOIN_CODE' }, { status: 400 })
    // FALCONS1 is where Ana already plays: same row comes back. Anything else joins fresh.
    const existing = body.joinCode === 'FALCONS1'
    return HttpResponse.json({
      token: existing ? 'recovered-token' : 'joined-token',
      player: { id: existing ? 'p9' : 'p2', displayName: existing ? 'Ana' : body.displayName, deviceId: body.deviceId },
      team: existing ? { id: 'team9', name: 'Owls', color: '#8b5cf6' } : { id: 'team1', name: 'Falcons', color: '#22c55e' },
      game: { id: 'g1', name: 'Serra da Estrela', description: '', status: 'live', tileSource: 'osm' },
    })
  }),
  http.post('/api/account/participations/:gameId/recover', async ({ params, request }) => {
    const body = (await request.json()) as { deviceId: string }
    return HttpResponse.json({ token: 'recovered-token', player: { id: 'p9', displayName: 'Ana', deviceId: body.deviceId }, team: { id: 'team9', name: 'Owls', color: '#8b5cf6' }, game: { id: String(params.gameId), name: 'Serra da Estrela', description: '', status: 'live', tileSource: 'osm' } })
  }),
  http.post('/api/account/resend-verification', () => HttpResponse.json({ message: 'sent' })),
  http.delete('/api/account', () => new HttpResponse(null, { status: 204 })),
  http.post('/api/auth/logout', () => new HttpResponse(null, { status: 204 })),
  http.post('/api/player/account/link', async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string; name?: string; createAccount: boolean }
    if (body.email === 'taken@example.com') return HttpResponse.json({ status: 400, message: 'Email already registered', code: 'EMAIL_ALREADY_TAKEN' }, { status: 400 })
    if (body.email === 'elsewhere@example.com') return HttpResponse.json({ status: 409, message: 'This account already plays in this game', code: 'ACCOUNT_ALREADY_IN_GAME', errors: { teamId: 'team9', teamName: 'Owls', sameTeam: 'false' } }, { status: 409 })
    if (!body.createAccount && body.password !== 'Secret123') return HttpResponse.json({ status: 400, message: 'Invalid credentials', code: 'INVALID_CREDENTIALS' }, { status: 400 })
    return HttpResponse.json({ linked: true, email: body.email, name: body.name ?? 'Ana', emailVerified: !body.createAccount })
  }),
  http.post('/api/auth/player/recover', async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string; deviceId: string; joinCode?: string; gameId?: string }
    if (body.password !== 'Secret123') return HttpResponse.json({ status: 400, message: 'Invalid credentials', code: 'INVALID_CREDENTIALS' }, { status: 400 })
    if (body.joinCode === 'NOPE01') return HttpResponse.json({ status: 400, message: 'This account has not joined this game', code: 'NO_PARTICIPATION_FOUND' }, { status: 400 })
    return HttpResponse.json({
      token: 'recovered-token',
      player: { id: 'p9', displayName: 'Ana', deviceId: body.deviceId },
      team: { id: 'team9', name: 'Owls', color: '#8b5cf6' },
      game: { id: 'g1', name: 'Serra da Estrela', description: '', status: 'live', tileSource: 'osm' },
    })
  }),
  http.get('/api/player/notifications', () => HttpResponse.json(playerFixtures.notifications)),
  http.get('/api/player/notifications/unseen-count', () => HttpResponse.json({ count: 2 })),
  http.post('/api/player/notifications/mark-seen', () => new HttpResponse(null, { status: 204 })),
  http.post('/api/player/games/:gameId/location', () => new HttpResponse(null, { status: 204 })),
  http.delete('/api/player/me', () => new HttpResponse(null, { status: 204 })),

  http.post('/api/player/games/:gameId/bases/:baseId/check-in', async ({ params, request }) => {
    const body = (await request.json()) as { method?: string; token?: string; nfcToken?: string }
    const token = body.token ?? body.nfcToken
    if (body.method !== 'geo' && !token) return HttpResponse.json({ status: 400, message: 'NFC token required', code: 'NFC_TOKEN_REQUIRED' }, { status: 400 })
    if (token === 'wrong') return HttpResponse.json({ status: 400, message: 'Invalid check-in token', code: 'CHECK_IN_TOKEN_INVALID' }, { status: 400 })
    const method = body.method === 'geo' ? 'LOCATION' : body.method === 'qr' ? 'QR' : 'NFC'
    return HttpResponse.json({ checkInId: 'ci-1', baseId: params.baseId, checkedInAt: '2026-09-05T10:45:00Z', method, verification: 'VERIFIED' })
  }),
  http.post('/api/player/games/:gameId/submissions', async ({ request }) => {
    const body = (await request.json()) as { baseId: string; challengeId: string; answer: string; fileUrls?: string[]; idempotencyKey?: string }
    const correct = body.answer.trim() === '7'
    const base = { id: `sub-${body.idempotencyKey ?? 'x'}`, teamId: 'team1', challengeId: body.challengeId, baseId: body.baseId, answer: body.answer, submittedAt: '2026-09-05T10:50:00Z', fileUrls: body.fileUrls ?? null }
    if (body.fileUrls?.length) return HttpResponse.json({ ...base, status: 'pending' })
    if (body.challengeId === 'c3') return HttpResponse.json({ ...base, status: 'approved', completionContent: '<p>The chapel bell is from 1720.</p>' })
    return HttpResponse.json(correct
      ? { ...base, status: 'correct', points: 10, completionContent: '<p>Well done, the mill dates from 1850.</p>' }
      : { ...base, status: 'rejected', feedback: 'Count only the wheels inside the circle.' })
  }),
  http.post('/api/player/games/:gameId/uploads/sessions', async ({ params, request }) => {
    const body = (await request.json()) as { contentType: string; totalSizeBytes: number; originalFileName?: string; mediaItemKey?: string }
    const chunk = 1024 * 1024
    return HttpResponse.json({ sessionId: 'up-1', gameId: params.gameId, mediaItemKey: body.mediaItemKey ?? null, originalFileName: body.originalFileName ?? null, contentType: body.contentType, totalSizeBytes: body.totalSizeBytes, chunkSizeBytes: chunk, totalChunks: Math.max(1, Math.ceil(body.totalSizeBytes / chunk)), uploadedChunks: [], status: 'active', fileUrl: null, expiresAt: '2026-09-06T00:00:00Z' })
  }),
  http.get('/api/player/games/:gameId/uploads/sessions/:sessionId', ({ params }) =>
    HttpResponse.json({ sessionId: params.sessionId, gameId: params.gameId, contentType: 'image/jpeg', totalSizeBytes: 3, chunkSizeBytes: 1024 * 1024, totalChunks: 1, uploadedChunks: [], status: 'active', fileUrl: null, expiresAt: '2026-09-06T00:00:00Z' })),
  http.put('/api/player/games/:gameId/uploads/sessions/:sessionId/chunks/:index', ({ params }) =>
    HttpResponse.json({ sessionId: params.sessionId, gameId: params.gameId, contentType: 'image/jpeg', totalSizeBytes: 3, chunkSizeBytes: 1024 * 1024, totalChunks: 1, uploadedChunks: [Number(params.index)], status: 'active', fileUrl: null, expiresAt: '2026-09-06T00:00:00Z' })),
  http.post('/api/player/games/:gameId/uploads/sessions/:sessionId/complete', ({ params }) =>
    HttpResponse.json({ sessionId: params.sessionId, gameId: params.gameId, contentType: 'image/jpeg', totalSizeBytes: 3, chunkSizeBytes: 1024 * 1024, totalChunks: 1, uploadedChunks: [0], status: 'completed', fileUrl: 'https://cdn.test/photo.jpg', expiresAt: '2026-09-06T00:00:00Z' })),
  http.post('/api/auth/player/join', async ({ request }) => {
    const body = (await request.json()) as { joinCode: string; displayName: string; deviceId: string }
    if (body.joinCode === 'BADCODE') return HttpResponse.json({ status: 404, message: 'Unknown code', code: 'INVALID_JOIN_CODE' }, { status: 404 })
    return HttpResponse.json({ token: 'player-token', player: { id: 'p1', displayName: body.displayName, deviceId: body.deviceId }, team: { id: 'team1', name: 'Falcons', color: '#22c55e' }, game: { id: 'g1', name: 'Serra da Estrela', description: '', status: 'live', tileSource: 'osm' } })
  }),
]
