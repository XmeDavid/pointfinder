import { useId, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils/cn'

/** The way into a game for anyone with a code. It carries the code to the join page, which asks for the rest. */
export function TeamCodeField({ prominent = false, className }: { prominent?: boolean; className?: string }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'experience' })
  const navigate = useNavigate()
  const id = useId()
  const [code, setCode] = useState('')
  function submit(e: FormEvent) {
    e.preventDefault()
    const value = code.trim()
    navigate(value ? `/join?code=${encodeURIComponent(value)}` : '/join')
  }
  return (
    <form onSubmit={submit} className={className} data-testid="team-code-form">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{t('joinCode')}</label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={t('teamCodePlaceholder')}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          className="h-12 min-w-0 flex-1 font-display text-lg font-semibold uppercase tracking-wide placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:normal-case placeholder:tracking-normal"
        />
        <Button type="submit" variant={prominent ? 'default' : 'outline'} className={cn('h-12 shrink-0', prominent && 'px-6')}>{t('joinAction')}</Button>
      </div>
    </form>
  )
}
