import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { User, LogOut, Check, Globe, GraduationCap, House, Shield } from 'lucide-react'
import { useAuthStore } from '@/lib/auth/store'
import { initialsOf } from '@/lib/utils/initials'
import { isNativeEntry } from '@/platform/runtime'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'

/** The person's initials. Smaller than its button, so the touch target can stay 44 px in a low bar. */
export function Initials({ children }: { children: ReactNode }) {
  return <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-tile font-display text-sm font-bold text-brand-tile-foreground transition-opacity group-hover:opacity-90">{children}</span>
}

export function UserAvatarMenu({ className, showDashboard = false }: { className?: string; showDashboard?: boolean }) {
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)

  const initials = initialsOf(user?.name ?? '') || '?'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn('group flex h-11 w-11 items-center justify-center rounded-full', className)}
        aria-label={t('profile.title', 'Profile')}
        data-testid="user-avatar-btn"
      >
        <Initials>{initials}</Initials>
      </DropdownMenuTrigger>
      <DropdownMenuContent portal>
        {showDashboard && (
          <DropdownMenuItem
            onClick={() => navigate('/dashboard')}
            className="min-h-11 gap-2"
            data-testid="menu-dashboard"
          >
            <House size={14} />
            {t('experience.nav.home')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={() => navigate('/profile')}
          className="min-h-11 gap-2"
          data-testid="menu-profile"
        >
          <User size={14} />
          {t('profile.title', 'Profile')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => navigate('/tutorials')}
          className="min-h-11 gap-2"
          data-testid="menu-tutorials"
        >
          <GraduationCap size={14} />
          {t('tutorials.menu', 'Tutorials')}
        </DropdownMenuItem>

        {user?.role === 'admin' && (
          <DropdownMenuItem
            onClick={() => navigate('/admin')}
            className="min-h-11 gap-2"
            data-testid="menu-admin"
          >
            <Shield size={14} />
            {t('admin.title')}
          </DropdownMenuItem>
        )}

        <div className="h-px bg-border my-1" />

        <div className="flex items-center gap-2 px-2 py-2 text-xs text-muted-foreground" data-testid="language-picker-btn">
          <Globe size={14} aria-hidden />{t('playerApp.settings.language')}
        </div>
        {([{ code: 'en', label: 'English' }, { code: 'pt', label: 'Português' }, { code: 'de', label: 'Deutsch' }] as const).map(({ code, label }) => (
          <DropdownMenuItem key={code} onClick={() => { void i18n.changeLanguage(code) }} className="min-h-11 justify-between gap-3">
            {label}{(i18n.resolvedLanguage ?? i18n.language).startsWith(code) && <Check size={14} aria-hidden />}
          </DropdownMenuItem>
        ))}

        <div className="h-px bg-border my-1" />

        <DropdownMenuItem
          onClick={() => {
            logout()
            navigate(isNativeEntry() ? '/' : '/login')
          }}
          className="min-h-11 gap-2 text-destructive"
          data-testid="menu-logout"
        >
          <LogOut size={14} />
          {t('common.logout', 'Logout')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
