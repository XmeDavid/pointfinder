import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Footprints, House, Map, Moon, Sun, type LucideIcon } from 'lucide-react'
import { BrandLockup } from '@/components/brand'
import { BillingWarningBanner } from '@/components/feedback/BillingWarningBanner'
import { Button } from '@/components/ui/button'
import { useIsDark } from '@/hooks/useIsDark'
import { usePerson } from '@/hooks/usePerson'
import { setThemePreference } from '@/lib/theme'
import { initialsOf } from '@/lib/utils/initials'
import { cn } from '@/lib/utils/cn'
import { Initials, UserAvatarMenu } from './UserAvatarMenu'

type Section = 'home' | 'play' | 'organize'

const places: { section: Section; to: string; icon: LucideIcon }[] = [
  { section: 'home', to: '/dashboard', icon: House },
  { section: 'play', to: '/dashboard?view=play', icon: Footprints },
  { section: 'organize', to: '/dashboard?view=organize', icon: Map },
]

function sectionOf(pathname: string, search: string): Section | null {
  if (pathname.startsWith('/org/')) return 'organize'
  if (pathname !== '/dashboard') return null
  const view = new URLSearchParams(search).get('view')
  return view === 'play' || view === 'organize' ? view : 'home'
}

/** Everything outside a game stands in this frame: one header, one width, one phone navigation. */
export function AppFrame({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { pathname, search } = useLocation()
  const { user, name, signedIn, canOrganize } = usePerson()
  const dark = useIsDark()
  const current = sectionOf(pathname, search)
  const shown = places.filter(({ section }) => section !== 'organize' || canOrganize)
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="safe-gutter sticky top-0 z-40 border-b border-border bg-card pt-[var(--safe-top)]">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 md:h-16 md:px-3 lg:gap-6">
          <Link to="/dashboard" aria-label="PointFinder" className="-ml-1 flex min-h-11 items-center rounded-md px-1">
            <BrandLockup size={28} textClassName="text-lg" />
          </Link>
          <nav data-testid="main-nav" aria-label={t('experience.navigation')} className="hidden self-stretch md:flex">
            {shown.map(({ section, to, icon: Icon }) => (
              <Link
                key={section}
                to={to}
                aria-current={current === section ? 'page' : undefined}
                className={cn(
                  'flex items-center gap-2 border-b-2 border-transparent px-4 pt-0.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
                  current === section && 'border-primary font-semibold text-foreground',
                )}
              >
                <Icon size={17} aria-hidden />
                {t(`experience.nav.${section}`)}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <Button
              size="icon"
              variant="ghost"
              className="h-11 w-11"
              aria-label={t(dark ? 'workspace.themeLight' : 'workspace.themeDark')}
              onClick={() => setThemePreference(dark ? 'light' : 'dark')}
            >
              {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
            </Button>
            {user ? (
              <UserAvatarMenu />
            ) : (
              <Link
                to={signedIn ? '/profile' : '/account'}
                aria-label={t('experience.yourProfile')}
                className="group grid h-11 w-11 place-items-center rounded-full"
              >
                <Initials>{initialsOf(name) || 'PF'}</Initials>
              </Link>
            )}
          </div>
        </div>
      </header>
      <BillingWarningBanner />
      <main className="safe-gutter flex-1 pb-[calc(5.5rem+var(--safe-bottom))] pt-6 md:pb-16 md:pt-10">
        <div className="mx-auto max-w-6xl md:px-3">{children}</div>
      </main>
      <nav
        data-testid="phone-nav"
        aria-label={t('experience.navigation')}
        className="safe-bottom-nav fixed inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col border-t border-border bg-card md:hidden"
      >
        {shown.map(({ section, to, icon: Icon }) => (
          <Link
            key={section}
            to={to}
            aria-current={current === section ? 'page' : undefined}
            className={cn(
              'flex min-w-0 flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground',
              current === section && 'font-semibold text-primary',
            )}
          >
            <Icon size={20} aria-hidden />
            {t(`experience.nav.${section}`)}
          </Link>
        ))}
      </nav>
    </div>
  )
}
