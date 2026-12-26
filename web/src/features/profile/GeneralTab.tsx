import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageRow, PageSection } from '@/components/layout/PageSection'
import { useAuthStore } from '@/lib/auth/store'
import { useToast } from '@/hooks/useToast'
import { useUpdateProfile } from '@/hooks/mutations/useProfileMutations'

interface EditableRowProps {
  field: 'name' | 'email'
  value: string
  note?: string
  saving: boolean
  /** Resolves true when saved, so the row can close. */
  onSave: (value: string) => Promise<boolean>
}

function EditableRow({ field, value, note, saving, onSave }: EditableRowProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  const label = t(`profile.${field}`)
  if (draft === null) {
    return (
      <PageRow
        label={label}
        action={
          <Button variant="ghost" className="-mr-3 h-11" aria-label={t('profile.editField', { field: label })} data-testid={`profile-${field}-edit`} onClick={() => setDraft(value)}>
            {t('profile.edit')}
          </Button>
        }
      >
        {value}
      </PageRow>
    )
  }
  return (
    <PageRow label={label}>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={async (event) => {
          event.preventDefault()
          if (await onSave(draft)) setDraft(null)
        }}
      >
        <Input
          type={field === 'email' ? 'email' : 'text'}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          aria-label={label}
          autoComplete={field}
          autoFocus
          required
          className="h-11 min-w-48 flex-1"
          data-testid={`profile-${field}-input`}
        />
        <Button type="submit" className="h-11" loading={saving} data-testid={`profile-${field}-save`}>{t('profile.save')}</Button>
        <Button type="button" variant="outline" className="h-11" onClick={() => setDraft(null)} data-testid={`profile-${field}-cancel`}>{t('profile.cancel')}</Button>
        {note && <p className="w-full text-xs font-normal text-muted-foreground">{note}</p>}
      </form>
    </PageRow>
  )
}

/** `managed`: the login service owns the name and the address, so they are only shown here. */
export function GeneralTab({ managed = false }: { managed?: boolean }) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const user = useAuthStore((s) => s.user)
  const updateProfile = useUpdateProfile()
  const [searchParams, setSearchParams] = useSearchParams()

  // Say so when the link in the confirmation email leads back here.
  useEffect(() => {
    if (searchParams.get('emailConfirmed') === 'true') {
      toast.success(t('profile.emailConfirmed'))
      searchParams.delete('emailConfirmed')
      setSearchParams(searchParams, { replace: true })
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const save = (field: 'name' | 'email', done: string) => async (value: string) => {
    try {
      await updateProfile.mutateAsync({ [field]: value })
      toast.success(t(done))
      return true
    } catch {
      toast.error(t('common.error'))
      return false
    }
  }

  if (!user) return null
  return (
    <PageSection title={t('profile.account')}>
      {managed ? (
        <>
          <PageRow label={t('profile.name')}>{user.name}</PageRow>
          <PageRow label={t('profile.email')}>{user.email}</PageRow>
        </>
      ) : (
        <>
          <EditableRow field="name" value={user.name} saving={updateProfile.isPending} onSave={save('name', 'profile.nameUpdated')} />
          <EditableRow field="email" value={user.email} note={t('profile.emailVerificationNote')} saving={updateProfile.isPending} onSave={save('email', 'profile.emailVerificationSent')} />
        </>
      )}
      <PageRow label={t('profile.role')}>{t(`profile.roles.${user.role}`)}</PageRow>
      <PageRow label={t('profile.memberSince')}>
        {user.createdAt ? new Date(user.createdAt).toLocaleDateString(i18n.language, { dateStyle: 'long' }) : '—'}
      </PageRow>
    </PageSection>
  )
}
