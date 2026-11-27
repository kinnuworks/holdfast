import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { fetchIcs, upcomingMeetings, type Meeting } from './calendar.js'
import { RateLimit, Slots, tokenMatches } from './guard.js'
import { parseSpokenPlan } from './parse.js'
import { Session } from './session.js'
import { liquidationWarning } from './warn.js'

export type HoldfastDeps = {
  session: Session | null            // null when no exchange key is configured
  token: string | undefined          // the paired glasses send this as a Bearer token
  icsUrl?: string
  demo?: boolean                     // the public demo account: allows /demo-reset
  closes: (symbol: string) => Promise<number[]>
  transcribe?: (pcm: Uint8Array) => Promise<string>
  now?: () => Date
  /** Calls per minute per address on /api/hf (default 120). */
  rateLimit?: number
}

export const MAX_CAP = 10_000_000
const STT_MAX_BYTES = 1_000_000 // about 30 seconds of 16 kHz, 16-bit mono audio
const JSON_MAX_BYTES = 16_000
const HALF_COOLDOWN_MS = 30_000

export function holdfastRoutes(d: HoldfastDeps) {
  const r = new Hono()
  const limiter = new RateLimit(d.rateLimit ?? 120, 60_000)
  const speech = new Slots(2)
  const lastHalf = new Map<string, number>()
  const now = () => (d.now?.() ?? new Date()).getTime()

  r.use('*', async (c, next) => {
    if (!d.token) return c.json({ error: 'server has no pairing token set (HOLDFAST_TOKEN)' }, 503)
    const auth = c.req.header('Authorization') ?? ''
    if (!tokenMatches(auth.startsWith('Bearer ') ? auth.slice(7) : undefined, d.token)) return c.json({ error: 'not paired' }, 401)
    const ip = c.req.header('x-forwarded-for')?.split(',')[0].trim() ?? 'local'
    if (!limiter.allow(ip)) return c.json({ error: 'too many requests; try again in a minute' }, 429)
    if (!d.session && !c.req.path.endsWith('/stt')) return c.json({ error: 'no exchange key on the server (BINANCE_FUTURES_TESTNET_API_KEY)' }, 503)
    await next()
  })
  const smallBody = bodyLimit({ maxSize: JSON_MAX_BYTES, onError: c => c.json({ error: 'request too large' }, 413) })
  r.onError((err, c) => c.json({ error: err.message }, 502))

  r.get('/config', c => c.json({ demo: !!d.demo }))

  r.post('/demo-reset', async c => {
    if (!d.demo) return c.json({ error: 'only on the public demo account' }, 403)
    return c.json({ removed: await d.session!.resetDemo() })
  })

  r.get('/state', async c => {
    let meeting: Meeting | null = null
    if (d.icsUrl) meeting = upcomingMeetings(await fetchIcs(d.icsUrl), new Date(now()))[0] ?? null
    const positions = await d.session!.snapshot()
    return c.json({ now: new Date(now()).toISOString(), meeting, positions })
  })

  r.post('/plan', smallBody, async c => {
    const body = await c.req.json<{ transcript?: unknown; cap?: unknown }>()
    let cap: number
    if (body.cap !== undefined) {
      if (typeof body.cap !== 'number' || !Number.isFinite(body.cap) || body.cap <= 0 || body.cap > MAX_CAP) return c.json({ error: 'the cap must be a positive number of dollars' }, 422)
      cap = body.cap
    } else {
      const parsed = parseSpokenPlan(typeof body.transcript === 'string' ? body.transcript.slice(0, 500) : '')
      if ('error' in parsed) return c.json({ error: parsed.error }, 422)
      if (parsed.cap > MAX_CAP) return c.json({ error: 'that cap is larger than Holdfast handles' }, 422)
      cap = parsed.cap
    }
    return c.json(await d.session!.propose(cap))
  })

  r.post('/arm', smallBody, async c => {
    const { planId } = await c.req.json<{ planId?: unknown }>()
    if (typeof planId !== 'string' || !/^[a-f0-9]{12}$/.test(planId)) return c.json({ error: 'unknown plan' }, 422)
    return c.json(await d.session!.arm(planId))
  })

  r.get('/watch', async c => {
    const positions = await d.session!.snapshot()
    const warnings = []
    for (const p of positions) {
      const w = liquidationWarning(p.side, p.liq, await d.closes(p.symbol))
      if (w) warnings.push({ symbol: p.symbol, side: p.side, ...w })
    }
    return c.json({ warnings })
  })

  r.get('/recap', async c => {
    const since = Number(c.req.query('since'))
    const symbols = (c.req.query('symbols') ?? '').split(',').filter(x => /^[A-Z0-9]{2,20}$/.test(x)).slice(0, 10)
    if (!(since > 0) || !symbols.length) return c.json({ error: 'recap needs since (ms) and symbols' }, 422)
    return c.json(await d.session!.recap(since, symbols))
  })

  r.post('/close-half', smallBody, async c => {
    const { symbol } = await c.req.json<{ symbol?: unknown }>()
    if (typeof symbol !== 'string' || !/^[A-Z0-9]{2,20}$/.test(symbol)) return c.json({ error: 'unknown symbol' }, 422)
    // One half-close per symbol per 30 seconds, so a double tap or a retry can't close the whole position.
    const last = lastHalf.get(symbol) ?? 0
    if (now() - last < HALF_COOLDOWN_MS) return c.json({ error: `${symbol} was just halved; wait a moment` }, 429)
    lastHalf.set(symbol, now())
    return c.json(await d.session!.closeHalf(symbol))
  })

  r.post('/stt', bodyLimit({ maxSize: STT_MAX_BYTES, onError: c => c.json({ error: 'that recording is too long' }, 413) }), async c => {
    if (!d.transcribe) return c.json({ error: 'no speech-to-text configured on the server' }, 503)
    const pcm = new Uint8Array(await c.req.arrayBuffer())
    if (pcm.length < 3200) return c.json({ error: 'too short to hear anything' }, 422)
    const transcript = await speech.run(() => d.transcribe!(pcm))
    if (transcript === null) return c.json({ error: 'busy listening to someone else; try again' }, 429)
    return c.json({ transcript })
  })
  return r
}
