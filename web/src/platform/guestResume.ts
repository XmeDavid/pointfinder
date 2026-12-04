import { HttpClient, type AuthState, type PlayerAuthResponse } from '@pointfinder/api'
import type { KeyValueStore } from './contracts'

const teamKey = (code: string) => `guest-resume.team.${code}`
const pendingTeamKey = (code: string) => `guest-resume.pending-team.${code}`
const pendingPlayerKey = (id: string) => `guest-resume.pending.${id}`

export class GuestResumeStore {
  private checked = new Set<string>()

  constructor(private readonly store: KeyValueStore, private readonly transport: typeof fetch, private readonly origin: string) {}

  async read(code: string) {
    return await this.store.get(pendingTeamKey(code)) ?? this.store.get(teamKey(code))
  }

  async forget(code: string) {
    await this.store.remove(teamKey(code))
    await this.store.remove(pendingTeamKey(code))
  }

  reset(playerId: string) { this.checked.delete(playerId) }

  async remember(response: PlayerAuthResponse) {
    if (!response.guestResume) return true
    const { joinCode, secret } = response.guestResume
    try {
      await this.store.set(teamKey(joinCode), secret)
    } catch {
      await this.store.set(pendingTeamKey(joinCode), secret)
      await this.store.set(pendingPlayerKey(response.player.id), secret)
      this.reset(response.player.id)
      return false
    }
    await this.store.remove(pendingTeamKey(joinCode))
    await this.store.remove(pendingPlayerKey(response.player.id))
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
    const key = pendingPlayerKey(auth.playerId)
    const enroll = async () => {
      const pending = await this.store.get(key)
      const secret = pending ?? Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('')
      if (!pending) await this.store.set(key, secret)
      const http = new HttpClient({ baseUrl: this.origin, fetch: this.transport, getToken: async () => auth.token })
      const { joinCode } = await http.post<{ joinCode: string | null }>('/api/player/guest-resume', { secret })
      if (!joinCode) {
        if (pending === null) await this.store.remove(key)
        return
      }
      const issued = await this.store.get(pendingTeamKey(joinCode))
      if (issued !== null && issued !== secret) return
      await this.store.set(teamKey(joinCode), secret)
      if (issued !== null) await this.store.remove(pendingTeamKey(joinCode))
      await this.store.remove(key)
    }
    if (navigator.locks) await navigator.locks.request(key, enroll)
    else await enroll()
  }
}
