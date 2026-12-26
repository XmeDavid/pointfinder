import { useTranslation } from 'react-i18next'
import { Bell, Camera, MapPin } from 'lucide-react'
import { Button } from '@/components'
import { Screen } from '@/features/player/components/Screen'

/**
 * Shown once on phones before the first join, ahead of any system permission prompt,
 * so players know why location, notifications and the camera will be requested.
 */
export function PermissionDisclosure({ onContinue }: { onContinue: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp.disclosure' })
  const items = [
    { icon: MapPin, title: t('locationTitle'), detail: t('locationDetail') },
    { icon: Bell, title: t('notificationsTitle'), detail: t('notificationsDetail') },
    { icon: Camera, title: t('cameraTitle'), detail: t('cameraDetail') },
  ]
  return (
    <Screen bottomBar={<Button size="lg" className="h-12 w-full text-base font-semibold" onClick={onContinue} data-testid="disclosure-continue-btn">{t('continue')}</Button>} title={t('title')}>
      <p className="-mt-2 text-lg text-muted-foreground">{t('subtitle')}</p>
      <ul className="flex flex-col divide-y divide-border" aria-label={t('title')}>
        {items.map(({ icon: Icon, title, detail }) => (
          <li key={title} className="flex gap-4 py-5">
            <Icon className="mt-0.5 h-7 w-7 shrink-0 text-primary" aria-hidden />
            <div>
              <p className="font-display text-xl font-bold leading-tight">{title}</p>
              <p className="mt-1 text-base text-muted-foreground">{detail}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="text-base text-muted-foreground">{t('footer')}</p>
    </Screen>
  )
}
