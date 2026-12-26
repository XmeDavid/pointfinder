import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { resourcesApi } from '@/lib/api/resources'
import type { Resource } from '@/types/resource'
import { useDraftStore } from '@/features/build/drafts/draftStore'
import { kv } from '@/platform'
import { ResourceBrowser } from './ResourceBrowser'
vi.mock('@/components/editor/LazyRichTextEditor', () => ({
  LazyRichTextEditor: ({
    content,
    onChange,
  }: {
    content: string
    onChange: (value: string) => void
  }) => (
    <textarea
      aria-label="Content"
      value={content}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}))
beforeEach(() => useDraftStore.getState().resetAll())
afterEach(() => vi.restoreAllMocks())

const guide = {
  id: 'doc-1',
  name: 'Guide',
  type: 'document',
  content: '<p>Meet at the gate</p>',
  contentType: 'text/html',
  sizeBytes: 0,
  sharedWithPlayers: false,
  createdAt: '2026-09-10',
  updatedAt: '2026-09-10',
} as Resource
const map = {
  id: 'file-1',
  name: 'Map.pdf',
  type: 'file',
  content: null,
  contentType: 'application/pdf',
  sizeBytes: 2048,
  sharedWithPlayers: true,
  downloadUrl: 'https://files.example/old',
  createdAt: '2026-09-10',
  updatedAt: '2026-09-10',
} as Resource

function setup(resources: Resource[] = [guide], { listed = false } = {}) {
  const list = vi.spyOn(resourcesApi, 'listGameResources').mockResolvedValue(resources)
  vi.spyOn(resourcesApi, 'listGameFolders').mockResolvedValue([])
  const query = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  if (listed) query.setQueryData(['game-resources', 'game-1', {}], resources)
  const view = render(
    <QueryClientProvider client={query}>
      <ResourceBrowser gameId="game-1" showShareToggle />
    </QueryClientProvider>,
  )
  return { list, view }
}

async function editGuide() {
  fireEvent.click(await screen.findByTestId('resource-open-doc-1'))
  fireEvent.click(screen.getByTestId('resource-viewer-edit'))
  return screen.findByLabelText<HTMLTextAreaElement>('Content')
}

it('returns to reading after a successful save', async () => {
  const update = vi.spyOn(resourcesApi, 'update').mockImplementation(async (_id, data) => ({ ...guide, ...data }) as Resource)
  setup()
  const content = await editGuide()
  fireEvent.change(content, { target: { value: `${content.value} at noon` } })
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  await waitFor(() => expect(screen.getByTestId('resource-viewer-edit')).toBeInTheDocument())
  expect(update).toHaveBeenCalledWith('doc-1', { name: 'Guide', content: '<p>Meet at the gate</p> at noon' })
})

it('keeps the document editor and changes after a failed save', async () => {
  const update = vi
    .spyOn(resourcesApi, 'update')
    .mockRejectedValue(new Error('Unavailable'))
  setup([{ ...guide, content: '' }])
  const content = await editGuide()
  fireEvent.change(screen.getByRole('textbox', { name: 'Document title' }), { target: { value: 'Field guide' } })
  fireEvent.change(content, { target: { value: 'Meet at the harbour' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  await screen.findByRole('alert')
  expect(update).toHaveBeenCalledWith('doc-1', {
    name: 'Field guide',
    content: 'Meet at the harbour',
  })
  expect(screen.getByRole('textbox', { name: 'Content' })).toHaveValue(
    'Meet at the harbour',
  )
  expect(screen.getByTestId('resource-viewer-save-status')).toHaveTextContent('Could not save')
})

it('keeps unsaved edits when the viewer closes and reopens straight into them', async () => {
  setup()
  const content = await editGuide()
  fireEvent.change(content, { target: { value: `${content.value} by the bridge` } })
  fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  fireEvent.click(screen.getByTestId('resource-open-doc-1'))
  expect(await screen.findByRole('textbox', { name: 'Content' })).toHaveValue('<p>Meet at the gate</p> by the bridge')
})

describe('an open document', () => {
  beforeEach(() => {
    setup([guide], { listed: true })
    fireEvent.click(screen.getByTestId('resource-open-doc-1'))
  })

  it('opens a document to read first, with an explicit Edit action', () => {
    const open = screen.getByTestId('resource-open-doc-1')
    expect(open).toHaveRole('button')
    expect(open).toHaveAccessibleName('Guide')
    const viewer = screen.getByRole('dialog', { name: 'Guide' })
    expect(within(viewer).getByText('Meet at the gate')).toBeInTheDocument()
    expect(within(viewer).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(viewer).getByRole('button', { name: 'Edit' })).toBeInTheDocument()
  })

  it('asks before discarding unsaved edits, then shows the saved document', async () => {
    const update = vi.spyOn(resourcesApi, 'update')
    const viewer = within(screen.getByTestId('resource-viewer'))
    fireEvent.click(viewer.getByTestId('resource-viewer-edit'))
    const content = await viewer.findByLabelText<HTMLTextAreaElement>('Content')
    fireEvent.change(content, { target: { value: `${content.value} changed` } })
    fireEvent.click(screen.getByTestId('resource-viewer-cancel'))
    expect(screen.getByTestId('resource-viewer-discard')).toHaveTextContent('Discard your unsaved changes')
    fireEvent.click(within(screen.getByTestId('resource-viewer-discard')).getByText('Keep editing', { selector: 'button' }))
    const kept = viewer.getByLabelText('Content')
    expect(kept).toHaveRole('textbox')
    expect(kept).toHaveValue('<p>Meet at the gate</p> changed')
    fireEvent.click(screen.getByTestId('resource-viewer-cancel'))
    fireEvent.click(screen.getByTestId('resource-viewer-discard-confirm'))
    expect(await screen.findByText('Meet at the gate')).toBeInTheDocument()
    expect(update).not.toHaveBeenCalled()
  })
})

it('waits for the local document draft before offering editable fields', async () => {
  let release!: (record: string) => void
  const stored = new Promise<string>(resolve => { release = resolve })
  vi.spyOn(kv, 'get').mockReturnValueOnce(stored)
  setup()
  fireEvent.click(await screen.findByTestId('resource-open-doc-1'))
  fireEvent.click(screen.getByTestId('resource-viewer-edit'))
  const baseline = { name: guide.name, content: guide.content }
  const fields = { name: 'Local guide', content: 'Saved on the phone' }
  try {
    expect(screen.queryByLabelText('Document title')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Content')).not.toBeInTheDocument()
    expect(screen.getByTestId('resource-viewer-save')).toBeDisabled()
  } finally {
    await act(async () => { release(JSON.stringify({ fields, baseline, updatedAt: 1 })) })
  }
  expect(screen.getByLabelText('Document title')).toHaveValue(fields.name)
  expect(await screen.findByLabelText('Content')).toHaveValue(fields.content)
})

it('opens a file with a freshly signed link', async () => {
  const { list } = setup([map])
  const tab = { location: { href: '' }, close: vi.fn(), opener: {} as unknown }
  // `noopener` makes window.open return null even on success, so it must not be requested.
  const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window)
  list.mockResolvedValue([{ ...map, downloadUrl: 'https://files.example/fresh' }])
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Map.pdf' }))
  await user.click(screen.getByRole('button', { name: 'Open file' }))
  await waitFor(() => expect(tab.location.href).toBe('https://files.example/fresh'))
  expect(open).toHaveBeenCalledWith('', '_blank')
  expect(tab.opener).toBeNull()
  expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
})

it('asks before deleting a resource', async () => {
  const remove = vi.spyOn(resourcesApi, 'delete').mockResolvedValue(undefined as never)
  setup()
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Delete Guide' }))
  expect(screen.getByRole('dialog', { name: 'Delete Guide?' })).toBeInTheDocument()
  expect(remove).not.toHaveBeenCalled()
  await user.click(screen.getByTestId('confirm-action-btn'))
  await waitFor(() => expect(remove).toHaveBeenCalledWith('doc-1'))
})

it('keeps sharing off when the server refuses the change', async () => {
  const update = vi
    .spyOn(resourcesApi, 'update')
    .mockRejectedValue(new Error('Unavailable'))
  setup()
  const toggle = await screen.findByRole('switch', {
    name: 'Share with players',
  })
  await userEvent.click(toggle)
  await screen.findByRole('alert')
  await waitFor(() => expect(toggle).toBeEnabled())
  expect(toggle).not.toBeChecked()
  expect(update).toHaveBeenCalledWith('doc-1', { sharedWithPlayers: true })
})
