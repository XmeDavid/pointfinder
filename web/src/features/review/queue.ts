import type { Submission } from '@/types'

/** The order everything in Review follows: newest first. */
export function newestFirst(submissions: Submission[]): Submission[] {
  return [...submissions].sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime())
}

export const waitingAnswers = (submissions: Submission[]) => newestFirst(submissions.filter((s) => s.status === 'pending'))

/** True when a key belongs to a field, so Review's shortcuts leave it alone. */
export function isTyping({ target }: KeyboardEvent): boolean {
  return target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable="true"]')
}
