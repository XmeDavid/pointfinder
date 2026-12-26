import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageSection } from '@/components/layout/PageSection'
import { useChangePassword } from '@/hooks/mutations/useProfileMutations'
import { useToast } from '@/hooks/useToast'

const empty = { current: '', next: '', confirm: '' }
type Field = keyof typeof empty

export function SecurityTab() {
  const { t } = useTranslation()
  const toast = useToast()
  const changePassword = useChangePassword()
  const [values, setValues] = useState(empty)
  const [wrong, setWrong] = useState<Field | null>(null)

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (values.next !== values.confirm) return setWrong('confirm')
    setWrong(null)
    changePassword.mutate(
      { currentPassword: values.current, newPassword: values.next },
      {
        onSuccess: () => {
          toast.success(t('profile.security.passwordChanged'))
          setValues(empty)
        },
        onError: (err: unknown) => {
          const code = (err as { response?: { data?: { code?: string } } })?.response?.data?.code
          if (code === 'INVALID_CURRENT_PASSWORD') setWrong('current')
          else toast.error(t('common.error'))
        },
      },
    )
  }

  const field = (name: Field, id: string, label: string, note?: string, error?: string) => (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="password"
        autoComplete={name === 'current' ? 'current-password' : 'new-password'}
        value={values[name]}
        onChange={(event) => {
          setValues({ ...values, [name]: event.target.value })
          if (wrong === name) setWrong(null)
        }}
        aria-invalid={wrong === name}
        aria-describedby={wrong === name || note ? `${id}-note` : undefined}
        className="h-11"
      />
      {wrong === name
        ? <p id={`${id}-note`} role="alert" className="text-sm text-destructive">{error}</p>
        : note && <p id={`${id}-note`} className="text-sm text-muted-foreground">{note}</p>}
    </div>
  )

  return (
    <PageSection title={t('profile.security.changePassword')} hint={t('profile.security.hint')}>
      <form onSubmit={handleSubmit} className="grid max-w-md gap-5 py-5">
        {field('current', 'current-password', t('profile.security.currentPassword'), undefined, t('profile.security.invalidCurrentPassword'))}
        {field('next', 'new-password', t('profile.security.newPassword'), t('profile.security.length'))}
        {field('confirm', 'confirm-password', t('profile.security.confirmPassword'), undefined, t('profile.security.passwordMismatch'))}
        <Button
          type="submit"
          className="h-11 justify-self-start"
          loading={changePassword.isPending}
          disabled={!values.current || values.next.length < 8 || !values.confirm}
        >
          {t('profile.security.changePassword')}
        </Button>
      </form>
    </PageSection>
  )
}
