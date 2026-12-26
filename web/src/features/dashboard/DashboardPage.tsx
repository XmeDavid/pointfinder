import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/feedback/EmptyState'
import { Button } from '@/components/ui/button'
import { PlayView } from '@/features/user-home/PlayView'
import { useLocalDesign } from '@/features/user-home/useLocalDesign'
import { SsoButton } from '@/features/auth/SsoButton'
import { useSignInMode } from '@/lib/auth/oidc'
import { usePerson } from '@/hooks/usePerson'
import { HomeView } from './HomeView'
import { OrganizePanel } from './OrganizePanel'
import { OrganizerSessionBridge } from './OrganizerSessionBridge'

/** The three places a signed-in person moves between: home, the games they play and the games they organize. */
export function DashboardPage() {
  useLocalDesign()
  const view = new URLSearchParams(useLocation().search).get('view')
  return <div data-testid="user-experience">{view === 'play' ? <PlayView /> : view === 'organize' ? <OrganizeView /> : <HomeView />}</div>
}

function OrganizeView() {
  const { t } = useTranslation(undefined, { keyPrefix: 'experience' })
  const navigate = useNavigate()
  const { t: tAuth } = useTranslation(undefined, { keyPrefix: 'auth.sso' })
  const { organizer, organizerByAccount, signedIn } = usePerson()
  const { mode } = useSignInMode()
  if (organizer) return <OrganizePanel />
  // OW-01: the organizer session is exchanged for the account session on entry.
  if (organizerByAccount) return <OrganizerSessionBridge />
  // One person, one account: whoever plays with it can also organize with it.
  if (mode === 'oidc') {
    return (
      <EmptyState
        scene="signin"
        title={t('organizerAccess')}
        description={tAuth('organizeHint')}
        action={<SsoButton className="mt-2" request={{ intent: 'register_operator', next: '/dashboard?view=organize' }} data-testid="start-organizing">{signedIn ? tAuth('organize') : t('organizerSignIn')}</SsoButton>}
      />
    )
  }
  return (
    <EmptyState
      scene="signin"
      title={t('organizerAccess')}
      description={t('organizerAccessHint')}
      action={<Button size="lg" className="mt-2" onClick={() => navigate('/login')}>{t('organizerSignIn')}</Button>}
    />
  )
}
