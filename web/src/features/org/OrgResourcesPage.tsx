import { useTranslation } from 'react-i18next'
import { ClubPage } from './ClubPage'
import { ResourceBrowser } from './ResourceBrowser'

export function OrgResourcesPage() {
  const { t } = useTranslation()
  return (
    <ClubPage title={t('resources.title')} intro={() => t('org.resourcesIntro')}>
      {({ orgId }) => <ResourceBrowser key={orgId} orgId={orgId} />}
    </ClubPage>
  )
}
