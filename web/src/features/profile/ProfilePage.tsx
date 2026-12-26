import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { useAccountSession } from '@/app/player/services'
import { PageHeader } from '@/components/layout/PageHeader'
import { PageRow, PageSection } from '@/components/layout/PageSection'
import { PageTabs } from '@/components/layout/PageTabs'
import { Select } from '@/components/ui/select'
import { ExplorerProfile } from '@/features/user-home/ExplorerProfile'
import { usePerson } from '@/hooks/usePerson'
import { useSignInMode } from '@/lib/auth/oidc'
import { useAuthStore } from '@/lib/auth/store'
import { BillingTab } from './BillingTab'
import { DangerZoneTab, DeletePlayerAccount } from './DangerZoneTab'
import { GeneralTab } from './GeneralTab'
import { SignInSection } from './SignInSection'
import { SecurityTab } from './SecurityTab'

const TABS = ['general', 'security', 'billing', 'danger-zone'] as const
type Tab = (typeof TABS)[number]
const tabLabels: Record<Tab, string> = {
  general: 'profile.tabs.general',
  security: 'profile.tabs.security',
  billing: 'profile.tabs.billing',
  'danger-zone': 'profile.tabs.dangerZone',
}

function LanguageSection() {
  const { t, i18n } = useTranslation()
  return (
    <PageSection title={t('playerApp.settings.language')}>
      <PageRow label={<label htmlFor="profile-language">{t('profile.appLanguage')}</label>}>
        <Select id="profile-language" className="h-11 max-w-xs" value={(i18n.resolvedLanguage ?? 'en').slice(0, 2)} onChange={(event) => void i18n.changeLanguage(event.target.value)}>
          <option value="en">English</option>
          <option value="pt">Português</option>
          <option value="de">Deutsch</option>
        </Select>
      </PageRow>
    </PageSection>
  )
}

export function ProfilePage() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const user = useAuthStore((s) => s.user)
  const account = useAccountSession()
  const { name } = usePerson()
  const playsOnly = account.kind === 'operator' && (!user || user.id !== account.userId)
  const managed = useSignInMode().mode === 'oidc'
  const tabs: readonly Tab[] = TABS.filter((tab) => (tab === 'security' ? !playsOnly && !managed : tab !== 'billing' || !playsOnly))
  const requested = searchParams.get('tab') as Tab
  const active = tabs.includes(requested) ? requested : 'general'
  const fromPlay = searchParams.get('from') === 'play'

  const setTab = (tab: Tab) =>
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      next.set('tab', tab)
      return next
    }, { replace: true })

  return (
    <>
      <PageHeader
        title={name || t('profile.title')}
        intro={account.kind === 'operator' ? account.email : user?.email}
        back={{ to: fromPlay ? '/dashboard?view=play' : '/dashboard', label: t(fromPlay ? 'experience.nav.play' : 'experience.nav.home') }}
      />
      <PageTabs
        tabs={tabs.map((tab) => ({ value: tab, label: t(tabLabels[tab]), testId: `profile-tab-${tab}` }))}
        value={active}
        onChange={setTab}
        contentTestId="profile-tab-content"
      >
        {active === 'general' && (
          <>
            <ExplorerProfile />
            {!playsOnly && <GeneralTab managed={managed} />}
            {managed && <SignInSection />}
            <LanguageSection />
          </>
        )}
        {active === 'security' && <SecurityTab />}
        {active === 'billing' && <BillingTab />}
        {active === 'danger-zone' && (playsOnly ? <DeletePlayerAccount /> : <DangerZoneTab />)}
      </PageTabs>
    </>
  )
}
