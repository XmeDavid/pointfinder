const name = 'pointfinder.queue.changed'

export class QueueChanges {
  private channel?: BroadcastChannel
  private readonly listeners = new Set<() => void>()
  private readonly changed = () => { for (const listener of this.listeners) listener() }
  private readonly storage = (event: StorageEvent) => { if (event.key === name) this.changed() }

  subscribe = (listener: () => void) => {
    if (!this.listeners.size) {
      if (typeof BroadcastChannel === 'function') {
        this.channel = new BroadcastChannel(name)
        this.channel.onmessage = this.changed
      } else window.addEventListener('storage', this.storage)
    }
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
      if (!this.listeners.size) {
        this.channel?.close()
        this.channel = undefined
        window.removeEventListener('storage', this.storage)
      }
    }
  }

  notify() {
    try {
      if (this.channel) this.channel.postMessage(null)
      else if (typeof BroadcastChannel === 'function') {
        const channel = new BroadcastChannel(name)
        channel.postMessage(null)
        channel.close()
      } else localStorage.setItem(name, crypto.randomUUID())
    } catch { /* A notification failure does not undo the durable commit. */ }
  }
}
