import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { Route, Routes } from 'react-router-dom'
import { server } from '@/test/msw/server'
import { renderPlayer, playerAuth } from '@/features/player/test/renderPlayer'
import { playerFixtures } from '@/test/msw/handlers/player'
import * as platform from '@/platform'
import * as runtime from '@/platform/runtime'
import * as navigation from '@/platform/navigation'
import DocumentsScreen from './DocumentsScreen'
import DocumentScreen from './DocumentScreen'

afterEach(() => vi.restoreAllMocks())

describe('DocumentsScreen', () => {
  it('lists shared files and documents with their kind and size', async () => {
    await renderPlayer(<DocumentsScreen />)
    const list = await screen.findByRole('list', { name: 'Documents' })
    expect(list).toBeInTheDocument()
    const map = screen.getByTestId('document-r1')
    expect(map).toHaveTextContent('Site map.pdf')
    expect(map).toHaveTextContent('File · 240 KB')
    expect(map.querySelector('a')).toHaveAttribute('href', 'https://files.example.test/site-map.pdf?sig=1')
    const rules = screen.getByTestId('document-r2')
    expect(rules).toHaveTextContent('Camp rules')
    expect(rules).toHaveTextContent('Document')
    expect(rules.querySelector('a')).toHaveAttribute('href', '/documents/r2')
  })

  it('shows an empty state when nothing is shared', async () => {
    server.use(http.get('/api/player/games/:gameId/files', () => HttpResponse.json([])))
    await renderPlayer(<DocumentsScreen />)
    expect(await screen.findByText('No documents yet')).toBeInTheDocument()
  })

  it('offers a retry when loading fails', async () => {
    server.use(http.get('/api/player/games/:gameId/files', () => HttpResponse.json({ message: 'down' }, { status: 500 })))
    await renderPlayer(<DocumentsScreen />)
    expect(await screen.findByText("Couldn't load documents.")).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('keeps the offline state when the list is served again from memory', async () => {
    vi.spyOn(platform.gameCache, 'load').mockResolvedValue({ stateVersion: 0, fetchedAt: '2026-09-05T09:00:00Z', snapshot: playerFixtures.files })
    server.use(http.get('/api/player/games/:gameId/files', () => HttpResponse.error()))
    const { queryClient } = await renderPlayer(<DocumentsScreen />)
    await screen.findByTestId('documents-offline-hint')
    const data = queryClient.getQueryData<{ fromCache: boolean; fetchedAt: number }>(['documents', playerAuth.gameId])
    expect(data).toMatchObject({ fromCache: true, fetchedAt: Date.parse('2026-09-05T09:00:00Z') })
  })

  it('opens a file through the system opener on native', async () => {
    vi.spyOn(runtime, 'isNative').mockReturnValue(true)
    const open = vi.spyOn(navigation, 'openExternal').mockResolvedValue()
    await renderPlayer(<DocumentsScreen />)
    await userEvent.click(await screen.findByRole('link', { name: /Site map\.pdf/ }))
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://files.example.test/site-map.pdf?sig=1'))
  })

  it('falls back to the cached list offline and marks files as needing a connection', async () => {
    const load = vi.spyOn(platform.gameCache, 'load').mockResolvedValue({ stateVersion: 0, fetchedAt: '2026-09-05T09:00:00Z', snapshot: playerFixtures.files })
    server.use(http.get('/api/player/games/:gameId/files', () => HttpResponse.error()))
    await renderPlayer(
      <Routes>
        <Route path="/documents" element={<DocumentsScreen />} />
        <Route path="/documents/:resourceId" element={<DocumentScreen />} />
      </Routes>,
      { route: '/documents' },
    )
    expect(await screen.findByTestId('documents-offline-hint')).toBeInTheDocument()
    expect(load).toHaveBeenCalledWith(`files:${playerAuth.playerId}:${playerAuth.gameId}`)
    expect(screen.getByTestId('document-r1')).toHaveTextContent('Needs a connection')
    expect(screen.getByTestId('document-r1').querySelector('a')).toBeNull()
    expect(screen.getByRole('button', { name: /Site map\.pdf/ })).toHaveAttribute('aria-disabled', 'true')
    // Documents still open: their content came with the cached list.
    await userEvent.click(screen.getByRole('link', { name: /Camp rules/ }))
    expect(await screen.findByTestId('document-body')).toHaveTextContent('Stay with your team at all times.')
  })
})

describe('DocumentScreen', () => {
  it('renders a document inline with a way back to the list', async () => {
    await renderPlayer(<DocumentScreen />, { route: '/documents/r2', path: '/documents/:resourceId' })
    const body = await screen.findByTestId('document-body')
    expect(body).toHaveTextContent('Camp rules')
    expect(body).toHaveTextContent('Stay with your team at all times.')
    expect(screen.getByRole('link', { name: /Documents/ })).toHaveAttribute('href', '/documents')
  })

  it('explains when the document is gone or is not a document', async () => {
    await renderPlayer(<DocumentScreen />, { route: '/documents/r1', path: '/documents/:resourceId' })
    expect(await screen.findByTestId('document-missing')).toHaveTextContent('This document is no longer available.')
  })
})

describe('DocumentsScreen follows organizer changes (OW-08)', () => {
  it('refetches the list when the game signals a document change', async () => {
    const { services } = await renderPlayer(<DocumentsScreen />)
    expect(await screen.findByTestId('document-r2')).toHaveTextContent('Camp rules')
    // Leaving the map drops the game's connection, so this screen must hold one itself.
    expect((services.client.realtime as unknown as { desiredGameId: string | null }).desiredGameId).toBe('g1')
    server.use(http.get('/api/player/games/:gameId/files', () => HttpResponse.json([
      ...playerFixtures.files,
      { id: 'r9', gameId: 'g1', type: 'document', name: 'Lunch moved', contentType: 'application/vnd.pointfinder.doc', content: '<p>13:00</p>', sizeBytes: 12, sharedWithPlayers: true, downloadUrl: null, createdAt: '2026-09-05T11:00:00Z' },
    ])))
    // The realtime client is the app's; the test hands it the refresh signal the server sends.
    const listeners = (services.client.realtime as unknown as { eventListeners: Set<(e: unknown) => void> }).eventListeners
    listeners.forEach((listener) => listener({ version: 1, type: 'game_config', gameId: 'g1', data: { entity: 'resources', action: 'updated' } }))
    expect(await screen.findByTestId('document-r9')).toHaveTextContent('Lunch moved')
  })

  it('ignores configuration signals about other parts of the game', async () => {
    let fetches = 0
    server.use(http.get('/api/player/games/:gameId/files', () => { fetches++; return HttpResponse.json(playerFixtures.files) }))
    const { services } = await renderPlayer(<DocumentsScreen />)
    await screen.findByTestId('document-r2')
    const before = fetches
    const listeners = (services.client.realtime as unknown as { eventListeners: Set<(e: unknown) => void> }).eventListeners
    listeners.forEach((listener) => listener({ version: 1, type: 'game_config', gameId: 'g1', data: { entity: 'bases', action: 'updated' } }))
    await new Promise((r) => setTimeout(r, 50))
    expect(fetches).toBe(before)
  })
})
