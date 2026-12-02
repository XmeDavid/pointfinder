import { HttpClient, type AuthState, type PlayerAuthResponse } from '@pointfinder/api'
import type { KeyValueStore } from './contracts'

export class GuestResumeStore {
  private checked = new Set<string>()

  constructor(private readonly store: KeyValueStore, private readonly transport: typeof fetch, private readonly origin: string) {}

  read(code: string) { return this.store.get(`guest-resume.team.${code}`) }

  forget(code: string) { return this.store.remove(`guest-resume.team.${code}`) }

  reset(playerId: string) { this.checked.delete(playerId) }

  async remember(response: PlayerAuthResponse) {
    if (!response.guestResume) return true
    const { joinCode, secret } = response.guestResume
    try {
      await this.store.set(`guest-resume.team.${joinCode}`, secret)
    } catch {
      await this.store.set(`guest-resume.pending.${response.player.id}`, secret)
      this.reset(response.player.id)
      return false
    }
    this.checked.add(response.player.id)
    return true
  }

  observe(session: () => AuthState): typeof fetch {
    return async (input, init) => {
      const response = await this.transport(input, init)
      const auth = session()
      if (response.ok && auth.kind === 'player' && !this.checked.has(auth.playerId)
        && new Headers(init?.headers).get('Authorization') === `Bearer ${auth.token}`) {
        this.checked.add(auth.playerId)
        void this.enroll(auth).catch(() => this.reset(auth.playerId))
      }
      return response
    }
  }

  private async enroll(auth: Extract<AuthState, { kind: 'player' }>) {
    const key = `guest-resume.pending.${auth.playerId}`
    const enroll = async () => {
      const pending = await this.store.get(key)
      const secret = pending ?? Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')
      if (!pending) await this.store.set(key, secret)
      const http = new HttpClient({ baseUrl: this.origin, fetch: this.transport, getToken: async () => auth.token })
      const { joinCode } = await http.post<{ joinCode: string | null }>('/api/player/guest-resume', { secret })
      if (joinCode) await this.store.set(`guest-resume.team.${joinCode}`, secret)
      await this.store.remove(key)
    }
    if (navigator.locks) await navigator.locks.request(key, enroll)
    else await enroll()
  }
}
