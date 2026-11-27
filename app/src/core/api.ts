// Talks to the Holdfast server. The server holds the exchange key; the app holds only a
// pairing token.

export type Position = { symbol: string; side: 1 | -1; qty: number; mark: number; liq: number; tickSize: number; existingStop?: number; pnl?: number }
export type Meeting = { title: string; start: string; end: string }
export type StopLine = { symbol: string; side: 1 | -1; action: 'place' | 'keep'; stop: number; lossAtStop: number; nearLiquidation?: boolean }
export type Plan = { ok: true; cap: number; lines: StopLine[]; totalLoss: number } | { ok: false; cap: number; reason: string }
export type Placed = { algoId: number; symbol: string; triggerPrice: string }
export type Fill = { symbol: string; side: string; qty: number; price: number; realizedPnl: number; time: number }
export type Recap = { since: number; fills: Fill[]; realized: number; positions: Position[] }
export type PriceAlert = { id: string; symbol: string; direction: 'below' | 'above'; price: number; createdAt: number }
export type FiredAlert = PriceAlert & { mark: number }
export type Warning = { symbol: string; side: 1 | -1; minutes: number | null; distance: number }

/** The server answered but refused: 4xx means the request was understood and turned down (not a lost connection). */
export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
  get refused() { return this.status >= 400 && this.status < 500 && this.status !== 401 }
}

export class Api {
  constructor(private base: string, private token: string) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.base}/api/hf${path}`, { ...init, headers: { Authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) } })
    const body = await res.json().catch(() => ({ error: `server returned ${res.status}` }))
    if (!res.ok) throw new ApiError(res.status, (body as { error?: string }).error ?? `server returned ${res.status}`)
    return body as T
  }

  config() { return this.call<{ demo: boolean }>('/config') }
  resetDemo() { return this.call<{ removed: number }>('/demo-reset', { method: 'POST' }) }

  state() { return this.call<{ now: string; meeting: Meeting | null; positions: Position[] }>('/state') }

  plan(input: { transcript?: string; cap?: number }) {
    return this.call<{ planId: string | null; plan: Plan } | { alert: PriceAlert; mark: number | null }>('/plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
  }

  arm(planId: string) {
    return this.call<{ placed: Placed[]; kept: string[] }>('/arm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planId }) })
  }

  recap(since: number, symbols: string[]) {
    return this.call<Recap>(`/recap?since=${since}&symbols=${symbols.map(encodeURIComponent).join(',')}`)
  }

  watch() { return this.call<{ warnings: Warning[]; alerts?: FiredAlert[] }>('/watch') }

  closeHalf(symbol: string) {
    return this.call<{ orderId: number; executedQty: string; avgPrice: string }>('/close-half', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol }) })
  }

  stt(pcm: Uint8Array) {
    return this.call<{ transcript: string }>('/stt', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: pcm as unknown as BodyInit })
  }
}
