// Small protections for a server whose demo token is public on purpose.
import { createHash, timingSafeEqual } from 'node:crypto'

const digest = (s: string) => createHash('sha256').update(s).digest()

/** Constant-time comparison of a presented bearer token with the expected one. */
export function tokenMatches(presented: string | undefined, expected: string): boolean {
  if (!presented) return false
  return timingSafeEqual(digest(presented), digest(expected))
}

/** A fixed-window limit per key (an IP address): `limit` calls per `windowMs`. */
export class RateLimit {
  private hits = new Map<string, { start: number; n: number }>()
  constructor(private limit: number, private windowMs: number, private now = () => Date.now()) {}
  allow(key: string): boolean {
    const t = this.now()
    const h = this.hits.get(key)
    if (!h || t - h.start >= this.windowMs) {
      this.hits.set(key, { start: t, n: 1 })
      if (this.hits.size > 10_000) this.hits.clear() // bound memory under a flood of addresses
      return true
    }
    h.n += 1
    return h.n <= this.limit
  }
}

/** Caps how many slow jobs (speech recognition) run at once; extra callers are refused, not queued. */
export class Slots {
  private busy = 0
  constructor(private max: number) {}
  async run<T>(job: () => Promise<T>): Promise<T | null> {
    if (this.busy >= this.max) return null
    this.busy += 1
    try { return await job() } finally { this.busy -= 1 }
  }
}

export const DEMO_HOST = 'https://demo-fapi.binance.com'

/** The server only trades on Binance's demo host unless ALLOW_LIVE=1, and the public demo never trades live. */
export function checkExchangeBase(base: string | undefined, env: Record<string, string | undefined>): string {
  const b = base ?? DEMO_HOST
  if (b !== DEMO_HOST && env.ALLOW_LIVE !== '1') throw new Error(`refusing to trade on ${b}: only the Binance demo host is allowed (set ALLOW_LIVE=1 to override)`)
  if (b !== DEMO_HOST && env.HOLDFAST_DEMO === '1') throw new Error('the public demo (HOLDFAST_DEMO=1) can only run on the Binance demo host')
  return b
}

/**
 * The caller's address as our proxy saw it. Railway's proxy replaces X-Real-IP and X-Forwarded-For with the
 * connection's address ([client, edge hop]; the hop changes per request), so X-Real-IP comes first, then the first
 * forwarded-for value. Without a proxy in front, both headers are whatever the caller sent.
 */
export function clientAddress(realIp: string | undefined, xff: string | undefined): string {
  return realIp?.trim() || (xff ?? '').split(',').map(v => v.trim()).find(Boolean) || 'local'
}
