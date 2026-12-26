import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAccountSession, useServices } from '@/app/player/services'
import { Button } from '@/components/ui/button'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageSection } from '@/components/layout/PageSection'
import { useAuthStore } from '@/lib/auth/store'
import { useDeleteAccount } from '@/hooks/mutations/useProfileMutations'
import { useToast } from '@/hooks/useToast'

/** Deleting an organizer's account: asks for the email, because their games go with it. */
export function DangerZoneTab() {
  const { t } = useTranslation()
  const toast = useToast()
  const user = useAuthStore((s) => s.user)
  const deleteAccount = useDeleteAccount()
  const [asking, setAsking] = useState(false)
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const matches = email.trim().toLowerCase() === (user?.email ?? '').toLowerCase()

  function close() {
    setAsking(false)
    setEmail('')
    setError(null)
  }

  function handleConfirm() {
    setError(null)
    deleteAccount.mutate(undefined, {
      onSuccess: () => toast.success(t('profile.dangerZone.deleted')),
      onError: (err: unknown) => {
        const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? ''
        setError(!message || message.toLowerCase().includes('active games') ? t('profile.dangerZone.activeGamesBlock') : message)
      },
    })
  }

  return (
    <PageSection title={t('profile.dangerZone.title')} hint={t('profile.dangerZone.warning')} sheet={false}>
      {!asking ? (
        <Button variant="outline" className="h-11 border-destructive text-destructive" data-testid="delete-account-btn" onClick={() => setAsking(true)}>
          {t('profile.dangerZone.deleteButton')}
        </Button>
      ) : (
        <form className="grid max-w-md gap-3" onSubmit={(event) => { event.preventDefault(); if (matches) handleConfirm() }}>
          <Label htmlFor="confirm-delete-email">{t('profile.dangerZone.confirmEmail')}</Label>
          <Input
            id="confirm-delete-email"
            type="email"
            data-testid="confirm-delete-email"
            value={email}
            onChange={(event) => { setEmail(event.target.value); setError(null) }}
            autoComplete="off"
            autoFocus
            className="h-11"
          />
          {error && <p role="alert" data-testid="delete-error" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" className="h-11" data-testid="confirm-delete-btn" disabled={!matches} loading={deleteAccount.isPending}>
              {t('profile.dangerZone.deleteButton')}
            </Button>
            <Button variant="outline" className="h-11" onClick={close}>{t('profile.cancel')}</Button>
          </div>
        </form>
      )}
    </PageSection>
  )
}

/** Deleting an account that only plays. */
export function DeletePlayerAccount() {
  const { t } = useTranslation()
  const services = useServices()
  const account = useAccountSession()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function remove() {
    setAsking(false)
    setBusy(true)
    setFailed(false)
    try {
      await services.account.api.account.delete()
      await services.account.signOut()
      window.location.assign('/dashboard')
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  if (account.kind !== 'operator') return null
  return (
    <PageSection title={t('playerApp.account.deleteAccount')} hint={t('playerApp.account.deleteAccountConfirm')} sheet={false}>
      <Button variant="outline" className="h-11 border-destructive text-destructive" loading={busy} onClick={() => setAsking(true)}>
        {t('playerApp.account.deleteAccount')}
      </Button>
      {failed && <p role="alert" className="mt-3 text-sm text-destructive">{t('experience.connectionError')}</p>}
      <ConfirmDeleteDialog
        open={asking}
        title={t('playerApp.account.deleteAccountTitle')}
        description={t('playerApp.account.deleteAccountConfirm')}
        confirmLabel={t('playerApp.account.deleteAccount')}
        onCancel={() => setAsking(false)}
        onConfirm={() => void remove()}
      />
    </PageSection>
  )
}
