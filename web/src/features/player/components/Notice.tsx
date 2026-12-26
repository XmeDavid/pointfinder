import { Alert, cn } from '@/components'
import type { ComponentProps } from 'react'

const TONE = {
  info: '[&>svg]:text-info',
  success: '[&>svg]:text-success',
  warning: '[&>svg]:text-warning',
  destructive: '[&>svg]:text-destructive',
}

export type NoticeTone = keyof typeof TONE

/** A message on a clean sheet. The colour sits in the icon, so the words stay readable over a map and in the sun. */
export function Notice({ tone = 'info', className, ...props }: Omit<ComponentProps<typeof Alert>, 'variant'> & { tone?: NoticeTone }) {
  return <Alert variant={tone === 'success' ? 'info' : tone} className={cn('rounded-lg border border-border bg-card text-base text-foreground [&>svg]:mt-1', TONE[tone], className)} {...props} />
}
