import { describe, expect, it } from 'vitest'
import { ApiError, type Api } from './api'
import { Controller, type Store } from './controller'
import type { Screen } from './screen'

function memStore(): Store {
  const m = new Map<string, string>()
  return { get: async k => m.get(k) ?? null, set: async (k, v) => { m.set(k, v) } }
}

const positions = [{ symbol: 'ETHUSDT', side: 1 as const, qty: 2, mark: 3640, liq: 3412, tickSize: 0.01 }]

function fakeApi(over: Partial<Record<keyof Api, unknown>> = {}) {
  const calls: string[] = []
  const api = {
    state: async () => { calls.push('state'); return { now: '2026-11-30T08:25:00Z', meeting: { title: 'Dana Reyes', start: '2026-11-30T08:30:00Z', end: '2026-11-30T09:30:00Z' }, positions } },
    plan: async (i: { transcript?: string; cap?: number }) => { calls.push(`plan:${i.transcript ?? i.cap}`); return { planId: 'p1', plan: { ok: true, cap: 300, totalLoss: 300, lines: [{ symbol: 'ETHUSDT', side: 1, action: 'place', stop: 3490, lossAtStop: 300 }] } } },
    arm: async (id: string) => { calls.push(`arm:${id}`); return { placed: [{ algoId: 42, symbol: 'ETHUSDT', triggerPrice: '3490.00' }], kept: [] } },
    watch: async () => ({ warnings: [] }),
    closeHalf: async (s: string) => { calls.push(`half:${s}`); return { orderId: 9, executedQty: '1.000', avgPrice: '3500' } },
    stt: async () => ({ transcript: 'cap my loss at three hundred' }),
    recap: async () => { calls.push('recap'); return { since: 0, realized: -50, fills: [{ symbol: 'ETHUSDT', side: 'SELL', qty: 2, price: 3490, realizedPnl: -50, time: 1 }], positions: [] } },
    ...over,
  } as unknown as Api
  return { api, calls }
}

describe('controller', () => {
  it('goes from the meeting card to stops on the exchange in a hold and a tap', async () => {
    const { api, calls } = fakeApi()
    const shown: Screen[] = []
    const ctl = new Controller(api, s => shown.push(s), { typed: async () => 'cap my loss at three hundred', store: memStore(), now: () => new Date('2026-11-30T08:25:00Z') })
    await ctl.start()
    expect(ctl.view.kind).toBe('idle')
    expect(shown.at(-1)!.boxes[0].text).toBe('IN 5 MIN  Dana Reyes')
    await ctl.onInput({ kind: 'long', source: 'ring' })
    expect(ctl.view.kind).toBe('readback')
    await ctl.onInput({ kind: 'tap', source: 'ring' })
    expect(ctl.view.kind).toBe('armed')
    expect(shown.at(-1)!.boxes[1].text).toContain('#42')
    expect(calls).toEqual(['state', 'plan:cap my loss at three hundred', 'arm:p1'])
  })

  it('offers last time\'s cap on a single tap', async () => {
    const { api, calls } = fakeApi()
    const store = memStore()
    await store.set('hf-last-cap', '250')
    const ctl = new Controller(api, () => {}, { store })
    await ctl.start()
    await ctl.onInput({ kind: 'tap', source: 'temple-right' })
    expect(calls).toContain('plan:250')
  })

  it('cancels a read-back with a swipe and places nothing', async () => {
    const { api, calls } = fakeApi()
    const ctl = new Controller(api, () => {}, { typed: async () => 'cap my loss at 300', store: memStore() })
    await ctl.start()
    await ctl.onInput({ kind: 'long', source: 'ring' })
    await ctl.onInput({ kind: 'down', source: 'ring' })
    expect(ctl.view.kind).toBe('idle')
    expect(calls.some(c => c.startsWith('arm'))).toBe(false)
  })

  it('interrupts only for a liquidation warning, and closes half on a tap', async () => {
    const { api, calls } = fakeApi({ watch: async () => ({ warnings: [{ symbol: 'ETHUSDT', side: 1, minutes: 7, distance: 0.03 }] }) })
    const ctl = new Controller(api, () => {}, { store: memStore() })
    await ctl.start()
    await ctl.tick()
    expect(ctl.view.kind).toBe('warning')
    await ctl.onInput({ kind: 'tap', source: 'ring' })
    expect(ctl.view.kind).toBe('closed')
    expect(calls).toContain('half:ETHUSDT')
  })

  it('shows the server\'s error instead of stale data', async () => {
    const { api } = fakeApi({ state: async () => { throw new Error('no exchange key on the server') } })
    const ctl = new Controller(api, () => {}, { store: memStore() })
    await ctl.start()
    expect(ctl.view).toEqual({ kind: 'error', message: 'no exchange key on the server' })
  })
})

describe('after the meeting', () => {
  it('shows what happened while away once the meeting has ended', async () => {
    const { api, calls } = fakeApi()
    let t = new Date('2026-11-30T08:25:00Z')
    const ctl = new Controller(api, () => {}, { typed: async () => 'cap my loss at 300', store: memStore(), now: () => t })
    await ctl.start()
    await ctl.onInput({ kind: 'long', source: 'ring' })
    await ctl.onInput({ kind: 'tap', source: 'ring' })
    expect(ctl.view.kind).toBe('armed')
    t = new Date('2026-11-30T09:31:00Z')
    await ctl.tick()
    expect(ctl.view.kind).toBe('recap')
    expect(calls).toContain('recap')
  })
})

describe('microphone', () => {
  it('falls back to typing when the microphone is refused', async () => {
    const { api, calls } = fakeApi()
    const mic = { start: async () => { throw new Error('Permission denied') }, stop: async () => new Uint8Array() }
    const ctl = new Controller(api, () => {}, { mic, typed: async () => 'cap my loss at 300', store: memStore() })
    await ctl.start()
    await ctl.onInput({ kind: 'long', source: 'keyboard' })
    expect(ctl.view.kind).toBe('readback')
    expect(calls).toContain('plan:cap my loss at 300')
  })
  it('finishes listening when the release came while the microphone was still starting', async () => {
    const { api } = fakeApi()
    let open!: () => void
    const mic = { start: () => new Promise<void>(r => { open = r }), stop: async () => new Uint8Array(6400) }
    const ctl = new Controller(api, () => {}, { mic, store: memStore() })
    await ctl.start()
    const pressing = ctl.onInput({ kind: 'long', source: 'keyboard' })
    await ctl.onInput({ kind: 'long-release', source: 'keyboard' }) // arrives while busy
    open()
    await pressing
    expect(ctl.view.kind).toBe('readback')
  })
})

describe('a cap the server could not read', () => {
  it('shows the not-placed card with the reason, not a connection error', async () => {
    const { api } = fakeApi({ plan: async () => { throw new ApiError(422, 'Didn\'t catch a loss cap in "cap my LASA 300".') } })
    const ctl = new Controller(api, () => {}, { typed: async () => 'cap my LASA 300', store: memStore() })
    await ctl.start()
    await ctl.onInput({ kind: 'long', source: 'keyboard' })
    expect(ctl.view).toEqual({ kind: 'rejected', reason: 'Didn\'t catch a loss cap in "cap my LASA 300".' })
  })
  it('still says so when the server is really unreachable', async () => {
    const { api } = fakeApi({ plan: async () => { throw new ApiError(502, 'Binance /fapi/v3/positionRisk: timeout') } })
    const ctl = new Controller(api, () => {}, { typed: async () => 'cap my loss at 300', store: memStore() })
    await ctl.start()
    await ctl.onInput({ kind: 'long', source: 'keyboard' })
    expect(ctl.view.kind).toBe('error')
  })
})

describe('spoken price alerts', () => {
  it('shows the alert it set, then the alert card once when it fires, with close half for a held coin', async () => {
    let fired: unknown[] = []
    const { api, calls } = fakeApi({
      plan: async () => ({ alert: { id: 'al1', symbol: 'ETHUSDT', direction: 'below', price: 3600, createdAt: 0 }, mark: 3640 }),
      watch: async () => ({ warnings: [], alerts: fired }),
    })
    const ctl = new Controller(api, () => {}, { typed: async () => 'tell me if eth drops below 3600', store: memStore() })
    await ctl.start()
    await ctl.onInput({ kind: 'long', source: 'keyboard' })
    expect(ctl.view.kind).toBe('alertSet')
    await ctl.onInput({ kind: 'tap', source: 'keyboard' })
    fired = [{ id: 'al1', symbol: 'ETHUSDT', direction: 'below', price: 3600, createdAt: 0, mark: 3598 }]
    await ctl.tick()
    expect(ctl.view).toMatchObject({ kind: 'alertFired', holding: true })
    await ctl.onInput({ kind: 'tap', source: 'ring' })
    expect(calls).toContain('half:ETHUSDT')
    await ctl.onInput({ kind: 'tap', source: 'ring' })
    await ctl.tick()
    expect(ctl.view.kind).not.toBe('alertFired') // shown once
  })
})

describe('a fired alert while the ALERT SET card is up', () => {
  it('still interrupts', async () => {
    let fired: unknown[] = []
    const { api } = fakeApi({
      plan: async () => ({ alert: { id: 'al9', symbol: 'ETHUSDT', direction: 'below', price: 3600, createdAt: 0 }, mark: 3640 }),
      watch: async () => ({ warnings: [], alerts: fired }),
    })
    const ctl = new Controller(api, () => {}, { typed: async () => 'tell me if eth drops below 3600', store: memStore() })
    await ctl.start()
    await ctl.onInput({ kind: 'long', source: 'keyboard' })
    expect(ctl.view.kind).toBe('alertSet')
    fired = [{ id: 'al9', symbol: 'ETHUSDT', direction: 'below', price: 3600, createdAt: 0, mark: 3590 }]
    await ctl.tick()
    expect(ctl.view.kind).toBe('alertFired')
  })
})

describe('quiet in the meeting, even when the network blips', () => {
  it('a failed background poll leaves the card as it is', async () => {
    const { api } = fakeApi({ watch: async () => { throw new Error('fetch failed') } })
    const ctl = new Controller(api, () => {}, { typed: async () => '', store: memStore(), now: () => new Date('2026-11-30T08:25:00Z') })
    await ctl.start()
    expect(ctl.view.kind).toBe('idle')
    await ctl.tick()
    expect(ctl.view.kind).toBe('idle')
  })
  it('a recap that fails to load is tried again on the next tick', async () => {
    let fail = true
    const { api } = fakeApi()
    const recap = api.recap.bind(api)
    api.recap = (async (...a: Parameters<Api['recap']>) => { if (fail) throw new Error('fetch failed'); return recap(...a) }) as Api['recap']
    let t = new Date('2026-11-30T08:25:00Z')
    const ctl = new Controller(api, () => {}, { typed: async () => 'cap my loss at 300', store: memStore(), now: () => t })
    await ctl.start()
    await ctl.onInput({ kind: 'long', source: 'ring' })
    await ctl.onInput({ kind: 'tap', source: 'ring' })
    t = new Date('2026-11-30T09:31:00Z')
    await ctl.tick()
    expect(ctl.view.kind).toBe('armed')
    fail = false
    await ctl.tick()
    expect(ctl.view.kind).toBe('recap')
  })
})
