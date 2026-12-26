import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ChevronRight, Flag, Map } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { BrandLockup } from '@/components/brand'
import { Scene } from '@/components/illustration/Scene'
import { LanguageSelect } from '@/features/public/landing/LandingHeader'
import { cn } from '@/lib/utils/cn'

/** The app's first screen for someone who is not in a game: join one, or sign in. */
export default function Welcome() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  return (
    <main className="welcome-forest dark flex min-h-dvh flex-col text-foreground">
      <div className="flex items-center justify-between gap-2 pl-[calc(var(--safe-left)+1.25rem)] pr-[calc(var(--safe-right)+0.75rem)] pt-[calc(var(--safe-top)+0.75rem)]">
        <BrandLockup size={26} />
        <LanguageSelect className="[&_select]:h-11 [&_select]:bg-transparent [&_option]:bg-card" />
      </div>
      <div className="relative min-h-40 flex-1">
        <Scene name="welcome" size={640} eager className="absolute inset-0 h-full w-full object-contain object-bottom" />
      </div>
      <div className="mx-auto flex w-full max-w-md flex-col gap-3 pb-[calc(var(--safe-bottom)+1.25rem)] pl-[calc(var(--safe-left)+1.25rem)] pr-[calc(var(--safe-right)+1.25rem)]">
        <h1 className="text-[2rem] font-bold leading-[1.1] text-balance">{t('welcome.title')}</h1>
        <p className="mb-2 text-pretty text-muted-foreground">{t('welcome.subtitle')}</p>
        <Choice to="/join" testId="welcome-join" icon={Flag} label={t('welcome.joinGame')} hint={t('welcome.joinHint')} primary />
        <Choice to="/login" testId="welcome-sign-in" icon={Map} label={t('welcome.operatorLogin')} hint={t('welcome.signInHint')} />
      </div>
    </main>
  )
}

function Choice({ to, testId, icon: Icon, label, hint, primary = false }: { to: string; testId: string; icon: LucideIcon; label: string; hint: string; primary?: boolean }) {
  return (
    <Link
      to={to}
      data-testid={testId}
      aria-labelledby={`${testId}-label`}
      aria-describedby={`${testId}-hint`}
      className={cn(
        'flex min-h-[4.5rem] items-center gap-4 rounded-xl px-4 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        primary ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border border-foreground/25 hover:bg-foreground/10',
      )}
    >
      <Icon className="h-6 w-6 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <span id={`${testId}-label`} className="block font-display text-xl font-bold leading-tight">{label}</span>
        <span id={`${testId}-hint`} className={cn('block text-sm', !primary && 'text-muted-foreground')}>{hint}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
    </Link>
  )
}
