import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { BrandLockup } from '@/components/brand'
import { Scene } from '@/components/illustration/Scene'
import type { SceneName } from '@/components/illustration/scenes'
import { BasePin } from '@/components/map/BasePin'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LanguageSelect } from '@/features/public/landing/LandingHeader'
import { cn } from '@/lib/utils/cn'

export interface EntryFrameProps {
  scene: SceneName
  title: string
  /** One sentence: who the page is for, or what happens next. */
  intro?: ReactNode
  /** Where the arrow goes. The logo always leads home. */
  back?: { to: string; state?: unknown }
  children?: ReactNode
  /** The neighbouring pages, as `EntryWay`s. */
  ways?: ReactNode
}

/** Every page between the home page and the product: the guide in the forest, and one sheet with one thing to do. */
export function EntryFrame({ scene, title, intro, back, children, ways }: EntryFrameProps) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-dvh flex-col bg-card text-foreground lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(30rem,44%)]">
      <header className="entry-forest dark text-foreground">
        <svg className="entry-trail" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d="M4 101C10 86 32 92 30 76S6 62 12 46 60 34 101 40" fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" />
        </svg>
        <BasePin state="completed" size="lg" className="entry-pin left-[12.6%] top-[92%]" />
        <BasePin state="completed" size="lg" className="entry-pin left-[12%] top-[46%]" />
        <Scene key={scene} name={scene} size={560} eager className="entry-guide" />
        <div className="relative flex items-center justify-between gap-2 pb-1 pl-[calc(var(--safe-left)+0.25rem)] pr-[calc(var(--safe-right)+0.75rem)] pt-[calc(var(--safe-top)+0.375rem)] lg:px-6 lg:pt-5">
          <div className="flex min-w-0 items-center">
            <Link to={back?.to ?? '/'} state={back?.state} aria-label={t('common.back')} className="grid h-11 w-11 shrink-0 place-items-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <ArrowLeft className="h-5 w-5" aria-hidden />
            </Link>
            <Link to="/" className="flex min-h-11 items-center rounded-md px-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <BrandLockup size={24} />
            </Link>
          </div>
          <LanguageSelect className="[&_select]:h-11 [&_select]:bg-transparent [&_option]:bg-card" />
        </div>
      </header>
      <main className="entry-sheet relative flex-1 bg-card pb-[calc(var(--safe-bottom)+1.5rem)] pl-[calc(var(--safe-left)+1.25rem)] pr-[calc(var(--safe-right)+1.25rem)] lg:px-12">
        <div className="mx-auto w-full max-w-md">
          <h1 className="text-[1.75rem] font-bold leading-tight text-balance lg:text-4xl">{title}</h1>
          {intro && <p className="mt-1.5 text-pretty text-muted-foreground lg:mt-3 lg:text-lg">{intro}</p>}
          <div className="mt-4 flex flex-col gap-4 lg:mt-8">{children}</div>
          {ways && <div className="mt-6 divide-y divide-border border-y border-border lg:mt-8">{ways}</div>}
        </div>
      </main>
    </div>
  )
}

/** One neighbour: who it is for on the left, where to go on the right. */
export function EntryWay({ ask, children }: { ask: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 text-sm">
      <span className="text-muted-foreground">{ask}</span>
      <span className="flex flex-wrap gap-x-4">{children}</span>
    </div>
  )
}

export function EntryLink({ className, ...props }: ComponentPropsWithoutRef<typeof Link>) {
  return <Link className={cn('inline-flex min-h-11 items-center rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)} {...props} />
}

interface EntryFieldProps extends ComponentPropsWithoutRef<typeof Input> {
  id: string
  label: string
  /** A small link beside the label, such as "Forgot password?". */
  aside?: ReactNode
  hint?: string
}

export function EntryField({ id, label, aside, hint, className, ...props }: EntryFieldProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        {aside}
      </div>
      <Input id={id} className={cn('h-12 text-base', className)} aria-describedby={hint && `${id}-hint`} {...props} />
      {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
