import { forwardRef, type ReactNode } from 'react'
import { Alert } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils/cn'

interface CodeFieldProps {
  id: string
  label: string
  value: string
  onChange: (code: string) => void
  hint?: string
  /** What is wrong with this code, said right under it. */
  error?: ReactNode
  /** A second way to fill the field, such as a scan button. */
  action?: ReactNode
  autoFocus?: boolean
  maxLength?: number
  'data-testid'?: string
}

/**
 * A team code or live code. Big, one character apart from the next, and forgiving:
 * a pasted link gives its code, and spaces and dashes drop out. It shows capitals but leaves
 * the case to the caller, because rewriting letters while someone edits moves their cursor.
 */
export const CodeField = forwardRef<HTMLInputElement, CodeFieldProps>(function CodeField({ id, label, value, onChange, hint, error, action, maxLength = 32, ...props }, ref) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input
          ref={ref}
          id={id}
          value={value}
          onChange={(event) => onChange(tidyCode(event.target.value).slice(0, maxLength))}
          className={cn('h-16 min-w-0 px-4 text-center font-mono font-bold uppercase slashed-zero', value.length > 14 ? 'text-base' : value.length > 10 ? 'text-xl tracking-wider' : 'text-3xl tracking-[0.2em]', error && 'border-destructive')}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${id}-error` : hint && `${id}-hint`}
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          inputMode="text"
          enterKeyHint="next"
          required
          {...props}
        />
        {action}
      </div>
      {error
        ? <Alert id={`${id}-error`}>{error}</Alert>
        : hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
})

function tidyCode(raw: string): string {
  let text = raw
  if (/^\s*https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw.trim())
      text = url.searchParams.get('code') ?? url.pathname.split('/').filter(Boolean).pop() ?? ''
    } catch { /* half a link: keep what was typed */ }
  }
  return text.replace(/[^a-z0-9]/gi, '')
}
