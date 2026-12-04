import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { resolveLanguage } from '@pointfinder/i18n'
import { reloadAppShell } from '@/app/staleBundle'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

export function LanguageRecoveryNotice() {
  const { t, i18n } = useTranslation()
  const [retrying, setRetrying] = useState(false)
  if (resolveLanguage(i18n.language) === resolveLanguage(i18n.resolvedLanguage)) return null

  async function retry() {
    setRetrying(true)
    try { await reloadAppShell(window) } finally { setRetrying(false) }
  }

  return (
    <Alert variant="warning">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {t('common.languageUnavailable')}
        <Button type="button" variant="outline" loading={retrying} onClick={() => void retry()}>{t('errors.reload')}</Button>
      </div>
    </Alert>
  )
}
