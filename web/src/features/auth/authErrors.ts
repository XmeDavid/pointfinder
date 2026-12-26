import axios from '@/platform/axios'
import i18n from '@/i18n'
import { getApiErrorMessage } from '@/lib/api/errors'

/** What to say when an account request fails. No answer at all means the connection, not the person. */
export function authErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error) && !error.response) return i18n.t('auth.offline')
  return getApiErrorMessage(error, fallback)
}
