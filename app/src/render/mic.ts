import type { EvenAppBridge } from '@evenrealities/even_hub_sdk'
import type { Mic, Store } from '../core/controller'

/** Glasses microphone: raw 16 kHz, 16-bit mono PCM while the ring is held. */
export class BridgeMic implements Mic {
  private chunks: Uint8Array[] = []
  private unsubscribe: (() => void) | null = null

  constructor(private bridge: EvenAppBridge) {}

  async start() {
    this.chunks = []
    this.unsubscribe = this.bridge.onEvenHubEvent(event => {
      const pcm = event.audioEvent?.audioPcm
      if (pcm && pcm.length) this.chunks.push(pcm)
    })
    const ok = await this.bridge.audioControl(true)
    if (!ok) throw new Error('The glasses microphone did not start.')
  }

  async stop(): Promise<Uint8Array> {
    await this.bridge.audioControl(false)
    this.unsubscribe?.()
    this.unsubscribe = null
    const total = this.chunks.reduce((n, c) => n + c.length, 0)
    const out = new Uint8Array(total)
    let at = 0
    for (const c of this.chunks) { out.set(c, at); at += c.length }
    return out
  }
}

/** The Even app gives each dev build a new origin, so settings live in the bridge's storage. */
export function bridgeStore(bridge: EvenAppBridge): Store {
  return {
    get: async key => (await bridge.getLocalStorage(key)) || null,
    set: async (key, value) => { await bridge.setLocalStorage(key, value) },
  }
}

export const webStore: Store = {
  get: async key => window.localStorage.getItem(key),
  set: async (key, value) => window.localStorage.setItem(key, value),
}
