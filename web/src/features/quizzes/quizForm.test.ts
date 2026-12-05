import { describe, expect, it } from 'vitest'
import { newQuestion, quizValid, sharedImages } from './quizForm'
import type { Resource } from '@/types/resource'

describe('quiz definition', () => {
  it('uses integer question marks, not the host game points, for the inclusive pass mark', () => {
    const question = { ...newQuestion(), promptHtml: '<p>Which tree?</p>', weight: 3, options: [{ text: 'Oak', correct: true }, { text: 'Elm', correct: false }] }
    const config = { challengeId: 'host', questions: [question, { ...question, id: 'another', weight: 1 }], minPassMarks: 4 }
    expect(quizValid(config, [])).toBe(true)
    for (const minPassMarks of [0, 4.1, 5, 40]) expect(quizValid({ ...config, minPassMarks }, [])).toBe(false)
    for (const patch of [newQuestion(), { weight: 1.2 }, { promptHtml: '<p>&nbsp;</p>' }, { promptHtml: '{{key}}' }, { image: { resourceId: 'missing', alt: 'Tree' } }, { options: [] }]) {
      expect(quizValid({ ...config, questions: [question, { ...question, id: 'other', ...patch }] }, [])).toBe(false)
    }
  })

  it('offers only supported images already shared with players of this game', () => {
    const image: Resource = { id: 'photo', gameId: 'game', orgId: null, folderId: null, type: 'file', name: 'Oak tree', contentType: 'image/jpeg', content: null, sizeBytes: 1024, sharedWithPlayers: true, downloadUrl: null, createdAt: '', updatedAt: '', createdBy: '', createdByName: '' }
    expect(sharedImages('game', [image, { ...image, sharedWithPlayers: false }, { ...image, gameId: 'other' }, { ...image, gameId: null }, { ...image, type: 'document' }, { ...image, contentType: 'image/svg+xml' }])).toEqual([image])
  })
})
