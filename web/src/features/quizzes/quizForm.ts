import type { QuizConfig, QuizQuestion } from '@pointfinder/api'
import { choiceOptionsProblem } from '@/lib/choiceOptions'
import type { Resource } from '@/types/resource'

export function newQuestion(): QuizQuestion {
  return { id: crypto.randomUUID(), promptHtml: '', kind: 'single_choice', weight: 1, image: null,
    options: [{ text: '', correct: true }, { text: '', correct: false }] }
}

export function sharedImages(game: string, resources: Resource[]) {
  return resources.filter(image => image.gameId === game && image.sharedWithPlayers && image.type === 'file' && /^image\/(png|jpeg|webp|gif|avif)$/.test(image.contentType))
}

export const maxMarks = (config: QuizConfig) => config.questions.reduce((sum, question) => sum + question.weight, 0)
export const integer = (value: number, max: number) => Number.isInteger(value) && value >= 1 && value <= max

export function questionProblem(question: QuizQuestion, images: Resource[]) {
  const doc = new DOMParser().parseFromString(question.promptHtml, 'text/html')
  if (!doc.body.textContent?.trim() || doc.body.textContent.includes('{') || question.promptHtml.length > 8000 || doc.querySelector('img,audio,video,iframe,object,embed,svg,source')) return 'promptInvalid'
  if (!integer(question.weight, 100)) return 'weightInvalid'
  if (question.image && !images.some(image => image.id === question.image?.resourceId)) return 'missingImage'
  if (question.image && (!question.image.alt.trim() || question.image.alt.length > 500 || question.image.alt.includes('{{'))) return 'altRequired'
  if (choiceOptionsProblem(question.kind, question.options) || question.options.some(option => option.text.includes('{{'))) return 'optionsInvalid'
  return null
}

export function quizValid(config: QuizConfig, images: Resource[]) {
  return config.questions.length >= 2 && config.questions.length <= 20 && integer(config.minPassMarks, maxMarks(config)) &&
    config.questions.every(question => !questionProblem(question, images)) && new Blob([JSON.stringify(config)]).size <= 262144
}
