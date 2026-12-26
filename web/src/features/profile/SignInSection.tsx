import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ExternalLink } from 'lucide-react'
import { useAccountSession } from '@/app/player/services'
import { PageRow, PageSection } from '@/components/layout/PageSection'
import { Button, buttonVariants } from '@/components/ui/button'
import { useSignInMode } from '@/lib/auth/oidc'
import { useAuthStore } from '@/lib/auth/store'
import { useSignOut } from '@/lib/auth/useSignOut'
import { openExternal } from '@/platform/navigation'

/** The sign-in lives at the login service: this says where, and connects an account from before it. */
export function SignInSection() {
  const { t } = useTranslation(undefined, { keyPrefix: 'auth.sso' })
  const { accountUrl } = useSignInMode()
  const user = useAuthStore((s) => s.user)
  const account = useAccountSession()
  const { signOutAccount } = useSignOut()
  if (!user && account.kind !== 'operator') return null
  return (
    <PageSection title={t('manageTitle')} hint={t('manageHint')}>
      {accountUrl && (
        <PageRow
          label={t('manageAt')}
          action={
            <Button variant="ghost" className="-mr-3 h-11 gap-2" onClick={() => void openExternal(accountUrl)} data-testid="profile-manage-sign-in">
              {t('manage')}
              <ExternalLink className="h-4 w-4" aria-hidden />
            </Button>
          }
        >
          {new URL(accountUrl).host}
        </PageRow>
      )}
      <PageRow
        label={t('olderAccount')}
        action={<Link to="/connect-account?next=/profile" className={buttonVariants({ variant: 'ghost', className: '-mr-3 h-11' })} data-testid="profile-connect-older">{t('olderConnect')}</Link>}
      >
        {t('olderHint')}
      </PageRow>
      {/* An organizer signs out from the menu; an account that only plays has no menu. */}
      {!user && (
        <PageRow label={account.kind === 'operator' ? account.email : ''} action={<Button variant="ghost" className="-mr-3 h-11" onClick={() => void signOutAccount()} data-testid="profile-sign-out">{t('signOut')}</Button>}>
          {t('signOutHint')}
        </PageRow>
      )}
    </PageSection>
  )
}
