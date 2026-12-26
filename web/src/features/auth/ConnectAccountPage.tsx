import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '@pointfinder/api'
import { useAccountSession, useServices } from '@/app/player/services'
import { EntryField, EntryFrame } from '@/components/entry/EntryFrame'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import axios from '@/platform/axios'
import api from '@/lib/api/client'
import { ownPath } from '@/lib/auth/oidc'
import { useAuthStore } from '@/lib/auth/store'
import { useToast } from '@/hooks/useToast'
import type { User } from '@/types'

const REASONS: Record<string, string> = {
  INVALID_CREDENTIALS: 'auth.invalidCredentials',
  OLDER_ACCOUNT_ALREADY_CONNECTED: 'errors.OLDER_ACCOUNT_ALREADY_CONNECTED',
  ACCOUNT_NOT_EMPTY: 'errors.ACCOUNT_NOT_EMPTY',
  ACCOUNT_BLOCKED: 'errors.ACCOUNT_BLOCKED',
}

function explain(error: unknown): string {
  const response = axios.isAxiosError(error) ? error.response : undefined
  const status = error instanceof ApiError ? error.status : (response?.status ?? 0)
  const code = error instanceof ApiError ? error.code : (response?.data as { code?: string } | undefined)?.code
  if (code && Object.hasOwn(REASONS, code)) return REASONS[code]
  if (status === 0) return 'auth.offline'
  return status === 429 ? 'auth.tooManyAttempts' : 'auth.serverError'
}

/**
 * An account from before the login service still has its games behind a password. Typed once, it
 * joins the sign-in. The address alone is never enough to hand over somebody's account.
 */
export function ConnectAccountPage() {
  const { t } = useTranslation()
  const { account } = useServices()
  const signedIn = useAccountSession()
  const organizer = useAuthStore((s) => s.user)
  const navigate = useNavigate()
  const toast = useToast()
  const { state } = useLocation()
  const [params] = useSearchParams()
  const next = ownPath(params.get('next'))
  const [email, setEmail] = useState(organizer?.email ?? (signedIn.kind === 'operator' ? signedIn.email : ''))
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!organizer && signedIn.kind !== 'operator') return <Navigate to="/login" replace state={{ next: `/connect-account?next=${encodeURIComponent(next)}` }} />

  async function connect(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const body = { email: email.trim(), password, organizer: !!organizer }
      if (organizer) {
        const { data } = await api.post<{ user: User; accessToken: string; refreshToken: string }>('/account/link-legacy', body)
        await useAuthStore.getState().adoptSession(data)
        // The other store may hold the account that just went into the older one.
        if (signedIn.kind === 'operator' && signedIn.userId === organizer.id) await account.session.logout()
      } else {
        await account.session.setOperator(await account.api.account.connectOlder(body))
      }
      toast.success(t('auth.sso.connected'))
      navigate(next, { replace: true, state })
    } catch (err) {
      setError(explain(err))
      setBusy(false)
    }
  }

  return (
    <EntryFrame scene="signin" title={t('auth.sso.connectTitle')} intro={t('auth.sso.connectIntro')} back={{ to: next, state }}>
      <form onSubmit={(event) => void connect(event)} className="flex flex-col gap-4">
        <EntryField id="older-email" type="email" label={t('auth.email')} value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" data-testid="connect-email" />
        <EntryField id="older-password" type="password" label={t('auth.sso.olderPassword')} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" data-testid="connect-password" />
        {error && <Alert>{t(error)}</Alert>}
        <Button type="submit" size="lg" className="h-12 text-base" loading={busy} disabled={!email.trim() || !password} data-testid="connect-submit">{t('auth.sso.connect')}</Button>
        <Button type="button" size="lg" variant="ghost" className="h-12 text-base" disabled={busy} onClick={() => navigate(next, { replace: true, state })} data-testid="connect-skip">{t('auth.sso.notNow')}</Button>
      </form>
    </EntryFrame>
  )
}
